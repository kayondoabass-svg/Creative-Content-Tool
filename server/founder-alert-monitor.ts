import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {openSync, closeSync, readSync, statSync, readFileSync, writeFileSync, renameSync, existsSync, lstatSync} from "node:fs";
import path from "node:path";
import os from "node:os";
import {randomUUID} from "node:crypto";
import {alertDirectory, alertStatus, enqueueServiceAlert, prepareAlertDirectory, type ServiceAlert} from "./service-alerts";
import {flushServiceAlerts} from "./service-alert-delivery";

const exec = promisify(execFile);
type Cursor = {inode: number; offset: number};
export type MemorySnapshot = {
  pid: number; restarts: number; startedAt: number; memoryMB: number; limitMB: number;
  status: "online" | "unavailable"; heapFailure: boolean; pm2MemoryRestart: boolean; kernelOOM: boolean;
  errorCursor?: Cursor; daemonCursor?: Cursor;
};
export type MonitorState = {version:1; snapshot: MemorySnapshot; checkedAt: number};

export function memoryEvents(current: MemorySnapshot, previous: MonitorState | undefined, now = Date.now()): ServiceAlert[] {
  const common = {kind:"memory" as const, at:new Date(now).toISOString(), memoryMB:current.memoryMB,
    limitMB:current.limitMB, serviceStatus:current.status};
  // First start establishes log baselines. Never report old errors as a new
  // outage just because the monitor has been installed or the app deployed.
  if (previous && current.heapFailure) return [{...common, reason:"heap_failure"}];
  if (previous && current.pm2MemoryRestart) return [{...common, reason:"pm2_memory_restart"}];
  if (previous && current.kernelOOM) return [{...common, reason:"kernel_oom"}];
  if (current.status === "online" && current.memoryMB >= current.limitMB * 0.8) return [{...common, reason:"pressure"}];
  return [];
}

export function incrementalLog(filename: string | undefined, previous: Cursor | undefined) {
  if (!filename || !existsSync(filename)) return {text:"", cursor:undefined};
  const info = lstatSync(filename);
  if (!info.isFile() || info.isSymbolicLink()) return {text:"", cursor:undefined};
  const cursor = {inode:info.ino, offset:info.size};
  if (!previous) return {text:"", cursor};
  // On rotation, inspect the new log. Otherwise read only appended bytes,
  // bounded to 1 MB so old base64-heavy logs cannot overload the monitor.
  const start = previous.inode === info.ino && info.size >= previous.offset ? previous.offset : 0;
  const length = Math.min(info.size - start, 1024 * 1024);
  if (length <= 0) return {text:"", cursor};
  const fd = openSync(filename,"r");
  try {
    const buffer = Buffer.alloc(length);
    readSync(fd,buffer,0,length,Math.max(start,info.size-length));
    return {text:buffer.toString("utf8"), cursor};
  } finally {closeSync(fd);}
}

export function memoryLogIndicators(error: string, daemon: string, appId: number) {
  return {
    heapFailure:/(?:^|\n)(?:\d{4}-[^\n]{0,40}:\s*)?FATAL ERROR:[^\n]*(?:heap|allocation)|(?:^|\n)terminate called after throwing an instance of 'std::bad_alloc'/im.test(error),
    pm2MemoryRestart:Number.isInteger(appId) && new RegExp(`Process ${appId} restarted because it exceeds (?:--)?max.memory.restart`, "i").test(daemon),
  };
}

export async function inspectBrightBoard(previous?: MonitorState): Promise<MemorySnapshot> {
  const home = process.env.PM2_HOME || path.join(os.homedir(),".pm2");
  // Do not use PM2 commands to create a new daemon if it is not running.
  const daemonPid = Number(readFileSync(path.join(home,"pm2.pid"),"utf8").trim());
  if (!Number.isInteger(daemonPid) || daemonPid <= 0 || !existsSync(path.join(home,"rpc.sock"))) throw new Error("PM2 daemon is unavailable");
  process.kill(daemonPid,0);
  const {stdout} = await exec(process.env.BRIGHTBOARD_PM2_BIN || "pm2",["jlist"],{timeout:8000,maxBuffer:4*1024*1024});
  // PM2 output contains environment values. Never log or persist that JSON.
  const app = JSON.parse(stdout).find((p: any) => p.name === "brightboard");
  if (!app) throw new Error("BrightBoard process is unavailable");
  const env = app.pm2_env || {};
  const limit = Number(env.max_memory_restart);
  if (!Number.isFinite(limit) || limit <= 0) throw new Error("BrightBoard memory limit was not supplied by PM2");
  const error = incrementalLog(env.pm_err_log_path, previous?.snapshot.errorCursor);
  const daemon = incrementalLog(path.join(home,"pm2.log"),previous?.snapshot.daemonCursor);
  const appId = Number(app.pm_id);
  const changed = previous && (Number(env.restart_time) > previous.snapshot.restarts || Number(env.pm_uptime) !== previous.snapshot.startedAt);
  let kernelOOM = false;
  if (changed && previous.snapshot.pid > 0) {
    try {
      const since = new Date(previous.checkedAt).toISOString();
      const result = await exec("journalctl",["-k","--since",since,"--no-pager","-o","cat"],{timeout:3000,maxBuffer:1024*1024});
      kernelOOM = new RegExp(`(?:Killed process\\s+${previous.snapshot.pid}\\b|oom-kill:[^\\n]*\\bpid=${previous.snapshot.pid}\\b)`, "i").test(result.stdout);
    } catch {/* Lack of kernel-log access must not invent an OOM event. */}
  }
  return {pid:Number(app.pid)||0, restarts:Number(env.restart_time)||0, startedAt:Number(env.pm_uptime)||0,
    memoryMB:Math.round((Number(app.monit?.memory)||0)/1048576), limitMB:Math.round(limit/1048576),
    status:env.status === "online" ? "online" : "unavailable",
    ...memoryLogIndicators(error.text,daemon.text,appId), kernelOOM,
    errorCursor:error.cursor, daemonCursor:daemon.cursor};
}

export function readMonitorState(directory: string): MonitorState | undefined {
  try {
    const file = path.join(directory,"monitor-state.json");
    if (lstatSync(file).isSymbolicLink() || statSync(file).size > 8192) return;
    const state = JSON.parse(readFileSync(file,"utf8"));
    if (state.version === 1 && Number.isFinite(state.checkedAt) && Number.isFinite(state.snapshot?.startedAt)) return state;
  } catch {}
}

export async function runFounderAlertMonitor(options: {
  directory?: string; now?: number;
  inspect?: (state?: MonitorState) => Promise<MemorySnapshot>;
  send?: (event: ServiceAlert) => Promise<void>;
} = {}) {
  const directory = prepareAlertDirectory(options.directory || alertDirectory());
  const now = options.now || Date.now();
  const previous = readMonitorState(directory);
  let memoryCheck = "unavailable";
  try {
    const snapshot = await (options.inspect || inspectBrightBoard)(previous);
    for (const event of memoryEvents(snapshot,previous,now)) enqueueServiceAlert(event,directory,now);
    const state: MonitorState = {version:1,snapshot,checkedAt:now};
    const temp = path.join(directory,`.monitor-${randomUUID()}.tmp`);
    writeFileSync(temp,JSON.stringify(state),{mode:0o600,flag:"wx"});
    renameSync(temp,path.join(directory,"monitor-state.json"));
    memoryCheck = "checked";
  } catch {
    // Credit-alert delivery remains independent of PM2/log availability.
    console.error("[FounderAlerts] Memory check unavailable; no private diagnostics printed.");
  }
  const delivery = await flushServiceAlerts(directory,options.send,now);
  return {memoryCheck, delivery, outbox:alertStatus(directory)};
}
