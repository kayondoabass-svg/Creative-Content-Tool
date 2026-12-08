import {createHash, randomUUID} from "node:crypto";
import {constants, lstatSync, mkdirSync, openSync, closeSync, writeFileSync, linkSync, unlinkSync, readFileSync, renameSync, readdirSync, statSync, chmodSync} from "node:fs";
import path from "node:path";
import type {OwnerAlert} from "./owner-alerts";

export type CreditReason = "insufficient_credit" | "billing_disabled";
export type AccessReason = "api_key_invalid" | "api_key_restricted" | "service_disabled" | "permission_denied";
export type MemoryReason = "pressure" | "heap_failure" | "pm2_memory_restart" | "kernel_oom";
export type ServiceAlert =
  | {kind: "api-credit"; at: string; provider: "Gemini"; reason: CreditReason; contentType?: string; jobId?: string}
  | {kind: "api-access"; at: string; provider: "Gemini"; reason: AccessReason; contentType?: string; jobId?: string}
  | {kind: "memory"; at: string; reason: MemoryReason; memoryMB?: number; limitMB: number; serviceStatus: "online" | "unavailable"};
export type AlertRecord = {id: string; event: ServiceAlert; attempts: number; retryAt?: number; lastError?: string};
export const ALERT_WINDOW_MS = 30 * 60 * 1000;
const tools = new Set(["image", "presentation", "storyboard", "mindmap", "worksheet", "text", "activity", "logo", "reference", "audio", "chat"]);
const creditReasons = new Set<CreditReason>(["insufficient_credit", "billing_disabled"]);
const accessReasons = new Set<AccessReason>(["api_key_invalid", "api_key_restricted", "service_disabled", "permission_denied"]);
const memoryReasons = new Set<MemoryReason>(["pressure", "heap_failure", "pm2_memory_restart", "kernel_oom"]);

// Rebuild from an allowlist: no prompts, user identity, raw provider errors,
// model URLs, credentials or caller-supplied recipient can reach the outbox.
export function sanitizeServiceAlert(input: ServiceAlert): ServiceAlert {
  const at = new Date(input.at);
  if (!Number.isFinite(at.getTime())) throw new Error("Invalid alert time");
  if (input.kind === "api-credit") {
    if (input.provider !== "Gemini" || !creditReasons.has(input.reason)) throw new Error("Invalid credit alert");
    return {kind: input.kind, at: at.toISOString(), provider: "Gemini", reason: input.reason,
      ...(input.contentType && tools.has(input.contentType) ? {contentType: input.contentType} : {}),
      ...(input.jobId && /^[a-f0-9-]{36}$/i.test(input.jobId) ? {jobId: input.jobId} : {})};
  }
  if (input.kind === "api-access") {
    if (input.provider !== "Gemini" || !accessReasons.has(input.reason)) throw new Error("Invalid access alert");
    return {kind: input.kind, at: at.toISOString(), provider: "Gemini", reason: input.reason,
      ...(input.contentType && tools.has(input.contentType) ? {contentType: input.contentType} : {}),
      ...(input.jobId && /^[a-f0-9-]{36}$/i.test(input.jobId) ? {jobId: input.jobId} : {})};
  }
  if (input.kind !== "memory" || !memoryReasons.has(input.reason) ||
      !Number.isFinite(input.limitMB) || input.limitMB <= 0 ||
      !["online", "unavailable"].includes(input.serviceStatus)) throw new Error("Invalid memory alert");
  return {kind: "memory", at: at.toISOString(), reason: input.reason,
    limitMB: Math.round(input.limitMB), serviceStatus: input.serviceStatus,
    ...(Number.isFinite(input.memoryMB) && input.memoryMB! >= 0 ? {memoryMB: Math.round(input.memoryMB!)} : {})};
}

export function classifyCreditFailure(status: number, body: unknown): CreditReason | undefined {
  if (![400, 402, 403, 429].includes(status) || !body || typeof body !== "object") return;
  const error = (body as any).error;
  if (!error || typeof error !== "object") return;
  const reasons = [error.code, error.type, ...(Array.isArray(error.details) ? error.details.map((d: any) => d?.reason) : [])]
    .filter(v => typeof v === "string").map(v => v.toLowerCase());
  if (reasons.some(v => ["billing_disabled", "billing_not_active", "billing_account_disabled", "billing_account_closed", "billing_hard_limit_reached"].includes(v))) return "billing_disabled";
  if (reasons.some(v => ["insufficient_quota", "insufficient_credit", "insufficient_credits", "credit_balance_exhausted", "credits_exhausted"].includes(v))) return "insufficient_credit";
  const message = typeof error.message === "string" ? error.message.slice(0, 8000).toLowerCase() : "";
  if (/\b(?:credit balance|credits?) (?:is |are |has been )?(?:exhausted|depleted|insufficient)\b|\binsufficient (?:funds|credits?|credit balance)\b|\brun out of (?:api )?credits?\b/.test(message)) return "insufficient_credit";
  if (/\bbilling (?:is |has been )?(?:disabled|inactive|suspended)\b|\bbilling account (?:is |has been )?(?:closed|disabled|suspended)\b/.test(message)) return "billing_disabled";
  // RESOURCE_EXHAUSTED and "check your plan and billing details" also appear
  // on ordinary per-minute limits. They are NOT evidence of exhausted credit.
}

function escape(value: string) {
  return value.replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]!));
}
export function serviceAlertEmail(raw: ServiceAlert): OwnerAlert {
  const e = sanitizeServiceAlert(raw);
  let subject: string, intro: string, action: string, fields: [string, string][];
  if (e.kind === "api-credit") {
    subject = "[BrightBoard] Action required: API credit or billing unavailable";
    intro = "A user attempted generation, but the AI provider explicitly rejected a request because credit was exhausted or billing was disabled.";
    fields = [["Time (UTC)", e.at], ["AI provider", e.provider],
      ["Confirmed reason", e.reason === "insufficient_credit" ? "Insufficient or exhausted API credit" : "Provider billing is disabled or inactive"],
      ["Content type", e.contentType || "Not available"], ["Generation reference", e.jobId || "Not available"],
      ["Remaining balance", "Not supplied by the provider; no balance has been inferred"]];
    action = "Check the provider's billing account and restore credit or billing access. Generation may remain unavailable until access is restored.";
  } else if (e.kind === "api-access") {
    const reasons: Record<AccessReason, string> = {
      api_key_invalid: "API key is missing, invalid, expired, or revoked",
      api_key_restricted: "API key is blocked by referrer, IP, or service restrictions",
      service_disabled: "Generative Language API is disabled or not enabled for this project",
      permission_denied: "Provider denied service permission (HTTP 403) without indicating exhausted credit",
    };
    subject = "[BrightBoard] Action required: Gemini API access or configuration blocked";
    intro = "A user attempted generation, but the AI provider rejected the request due to an API key, permission, or service configuration issue. This is separate from credit exhaustion and ordinary rate limits.";
    fields = [["Time (UTC)", e.at], ["AI provider", e.provider],
      ["Confirmed reason", reasons[e.reason]],
      ["Content type", e.contentType || "Not available"], ["Generation reference", e.jobId || "Not available"]];
    action = "Inspect the Gemini API key, project permissions, API restrictions, and enabled API status in Google Cloud or AI Studio. Generation may remain unavailable until access is restored.";
  } else {
    const warning = e.reason === "pressure";
    subject = warning ? "[BrightBoard] Warning: memory approaching restart limit" : "[BrightBoard] Urgent: memory failure interrupted generation";
    intro = warning ? "BrightBoard's memory is approaching its configured restart limit. A restart has not been assumed."
      : "A confirmed memory failure or memory-triggered restart was detected. Active generations may have been interrupted.";
    const reasons = {pressure:"Memory reached at least 80% of its configured limit", heap_failure:"New Node.js heap-failure indicator",
      pm2_memory_restart:"PM2 reported a memory-limit restart", kernel_oom:"The system reported an out-of-memory kill of the monitored process"};
    fields = [["Time (UTC)", e.at], ["Detected event", reasons[e.reason]], ["Memory used", e.memoryMB === undefined ? "Not available" : `${e.memoryMB} MB`],
      ["Configured restart limit", `${e.limitMB} MB`], ["Current service status", e.serviceStatus]];
    action = "Review server memory and interrupted generations. Check Recent Creations for saved results before retrying affected work. This alert has not changed the server memory limit.";
  }
  const footer = "No prompts, attachments, generated documents or API keys are included.\nBrightBoard monitoring";
  return {subject, text: `${subject}\n\nHello Founder,\n\n${intro}\n\n${fields.map(([a,b]) => `${a}: ${b}`).join("\n")}\n\nAction needed: ${action}\n\n${footer}`,
    html: `<h1>${escape(subject)}</h1><p>Hello Founder,</p><p>${escape(intro)}</p><table>${fields.map(([a,b]) => `<tr><th style="text-align:left;padding:8px">${escape(a)}</th><td style="padding:8px">${escape(b)}</td></tr>`).join("")}</table><p><strong>Action needed:</strong> ${escape(action)}</p><p>${escape(footer).replace(/\n/g,"<br>")}</p>`};
}

export function alertDirectory() {
  return path.resolve(process.cwd(), ".private/operational-alerts");
}
export function prepareAlertDirectory(directory = alertDirectory()) {
  mkdirSync(path.dirname(directory), {recursive: true, mode: 0o700});
  mkdirSync(directory, {recursive: true, mode: 0o700});
  if (lstatSync(directory).isSymbolicLink() || !lstatSync(directory).isDirectory()) throw new Error("Unsafe alert directory");
  chmodSync(directory, 0o700);
  return directory;
}
export function enqueueServiceAlert(input: ServiceAlert, directory = alertDirectory(), now = Date.now()): boolean {
  const event = sanitizeServiceAlert(input);
  prepareAlertDirectory(directory);
  const category = event.kind === "api-credit"
    ? `credit:${event.provider}`
    : event.kind === "api-access"
      ? `access:${event.provider}`
      : event.reason === "pressure" ? "memory-warning" : "memory-failure";
  const id = createHash("sha256").update(`${category}:${Math.floor(now / ALERT_WINDOW_MS)}`).digest("hex");
  // The permanent marker prevents re-enqueue after the pending file is renamed.
  const marker = path.join(directory, `${id}.seen`);
  try {
    const fd = openSync(marker, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW, 0o600);
    closeSync(fd);
  } catch (error: any) {if (error.code === "EEXIST") return false; throw error;}
  const temp = path.join(directory, `.event-${randomUUID()}.tmp`);
  try {
    writeFileSync(temp, JSON.stringify({id, event, attempts: 0} satisfies AlertRecord), {mode: 0o600, flag: "wx"});
    linkSync(temp, path.join(directory, `${id}.pending`));
    return true;
  } catch (error) {
    try {unlinkSync(marker);} catch {}
    throw error;
  } finally {try {unlinkSync(temp);} catch {}}
}
export function readAlertRecord(filename: string): AlertRecord {
  if (lstatSync(filename).isSymbolicLink() || statSync(filename).size > 16 * 1024) throw new Error("Unsafe alert record");
  const raw = JSON.parse(readFileSync(filename, "utf8"));
  if (!/^[a-f0-9]{64}$/.test(raw.id) || !Number.isInteger(raw.attempts) || raw.attempts < 0 || raw.attempts > 5) throw new Error("Invalid alert record");
  return {id: raw.id, event: sanitizeServiceAlert(raw.event), attempts: raw.attempts,
    ...(Number.isFinite(raw.retryAt) ? {retryAt: raw.retryAt} : {})};
}
export function writeAlertRecord(filename: string, record: AlertRecord) {
  const temp = `${filename}.${randomUUID()}.tmp`;
  writeFileSync(temp, JSON.stringify(record), {mode: 0o600, flag: "wx"});
  renameSync(temp, filename);
}
export function alertStatus(directory = alertDirectory()) {
  prepareAlertDirectory(directory);
  const counts: Record<string, number> = {pending:0, sending:0, sent:0, failed:0, unknown:0};
  for (const name of readdirSync(directory)) {
    const state = name.match(/^[a-f0-9]{64}\.(pending|sending|sent|failed|unknown)$/)?.[1];
    if (state) counts[state]++;
  }
  return counts;
}
