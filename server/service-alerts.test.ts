import test from "node:test";
import assert from "node:assert/strict";
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync, appendFileSync} from "node:fs";
import path from "node:path";
import {classifyCreditFailure, enqueueServiceAlert, alertStatus, serviceAlertEmail, ALERT_WINDOW_MS, type ServiceAlert} from "./service-alerts";
import {flushServiceAlerts} from "./service-alert-delivery";
import {AlertDeliveryError, sendServiceAlert} from "./service-alert-mail";
import {memoryEvents, runFounderAlertMonitor, incrementalLog, memoryLogIndicators, type MemorySnapshot} from "./founder-alert-monitor";
import {generationFetch} from "./generation-fetch";
import {runGeneration} from "./generation-budget";

const at = "2026-11-30T12:00:00.000Z", now = Date.parse(at);
const credit: ServiceAlert = {kind:"api-credit",at,provider:"Gemini",reason:"insufficient_credit"};
const snapshot: MemorySnapshot = {pid:123,restarts:1,startedAt:now,memoryMB:100,limitMB:300,status:"online",heapFailure:false,pm2MemoryRestart:false,kernelOOM:false};
function temp(t: any) {
  mkdirSync("generated-artifacts",{recursive:true});
  const dir = mkdtempSync(path.resolve("generated-artifacts/founder-alert-test-"));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test("only explicit credit/billing exhaustion is classified, not generic limits or daily quota", () => {
  for (const body of [
    {error:{code:429,status:"RESOURCE_EXHAUSTED",message:"You exceeded your current quota, please check your plan and billing details."}},
    {error:{code:429,message:"Quota exceeded",details:[{violations:[{quotaId:"GenerateRequestsPerMinute"}]}]}},
    {error:{code:429,message:"Quota exceeded",details:[{violations:[{quotaId:"GenerateRequestsPerDayPerProject"}]}]}},
    {error:{message:"A picture about billing"}}, {},
  ]) assert.equal(classifyCreditFailure(429,body),undefined);
  assert.equal(classifyCreditFailure(429,{error:{type:"insufficient_quota"}}),"insufficient_credit");
  assert.equal(classifyCreditFailure(403,{error:{details:[{reason:"BILLING_DISABLED"}]}}),"billing_disabled");
  assert.equal(classifyCreditFailure(402,{error:{message:"Your credit balance is exhausted"}}),"insufficient_credit");
  assert.equal(classifyCreditFailure(503,{error:{type:"insufficient_quota"}}),undefined);
});

test("the provider wrapper preserves the response and includes only safe generation context", async () => {
  const events: ServiceAlert[] = [];
  const payload = {error:{type:"insufficient_quota",message:"private prompt and api-secret must not be stored"}};
  const request = async () => Response.json(payload,{status:429});
  const result = await runGeneration(() => generationFetch(
    "https://generativelanguage.googleapis.com/v1beta/models/test:generateContent?key=api-secret",
    undefined,request, e => events.push(e)),{jobId:"12345678-1234-1234-1234-123456789abc",contentType:"presentation"});
  assert.deepEqual(await result.json(),payload);
  assert.equal(events.length,1);
  assert.equal(events[0].kind,"api-credit");
  assert.equal((events[0] as any).contentType,"presentation");
  assert.equal(JSON.stringify(events).includes("api-secret"),false);
  assert.equal(JSON.stringify(events).includes("private prompt"),false);
  await generationFetch("https://unrelated.example/generate",undefined,request,e => events.push(e));
  assert.equal(events.length,1);
});

test("oversized error bodies do not consume the original response or record raw diagnostics", async () => {
  const events: ServiceAlert[] = [];
  const payload = {padding:"x".repeat(40000),error:{type:"insufficient_quota"}};
  const result = await generationFetch("https://generativelanguage.googleapis.com/v1beta/models/x:generateContent",
    undefined,async () => Response.json(payload,{status:429}),e => events.push(e));
  assert.deepEqual(await result.json(),payload);
  assert.equal(events.length,0);
});

test("disk outbox deduplicates retries and survives a new monitor instance", async t => {
  const dir=temp(t);
  const event = {...credit, prompt:"private", apiKey:"secret", recipient:"attacker@example.com"} as any;
  assert.equal(enqueueServiceAlert(event,dir,now),true);
  assert.equal(enqueueServiceAlert(credit,dir,now+1000),false);
  const body = readdirSync(dir).filter(n=>n.endsWith(".pending")).map(n=>readFileSync(path.join(dir,n),"utf8")).join("");
  assert.ok(!body.includes("private")&&!body.includes("secret")&&!body.includes("attacker"));
  let sent=0;
  await flushServiceAlerts(dir,async()=>{sent++;},now);
  await flushServiceAlerts(dir,async()=>{sent++;},now+1000);
  assert.equal(sent,1);
  assert.equal(enqueueServiceAlert(credit,dir,now+2000),false);
  assert.equal(enqueueServiceAlert(credit,dir,now+ALERT_WINDOW_MS),true);
});

test("known rejections retry at most three times; ambiguous delivery does not auto-resend", async t => {
  const dir=temp(t);enqueueServiceAlert(credit,dir,now);
  let calls=0;
  const reject=async()=>{calls++;throw new AlertDeliveryError("retry","Email provider HTTP 429");};
  await flushServiceAlerts(dir,reject,now);
  await flushServiceAlerts(dir,reject,now+1000);assert.equal(calls,1);
  await flushServiceAlerts(dir,reject,now+5*60000);
  await flushServiceAlerts(dir,reject,now+10*60000);
  await flushServiceAlerts(dir,reject,now+15*60000);
  assert.equal(calls,3);assert.equal(alertStatus(dir).failed,1);
  enqueueServiceAlert(credit,dir,now+ALERT_WINDOW_MS);
  const ambiguous=async()=>{calls++;throw new Error("private timeout details");};
  await flushServiceAlerts(dir,ambiguous,now+ALERT_WINDOW_MS);
  await flushServiceAlerts(dir,ambiguous,now+2*ALERT_WINDOW_MS);
  assert.equal(calls,4);assert.equal(alertStatus(dir).unknown,1);
  assert.ok(!readdirSync(dir).filter(n=>n.endsWith(".unknown")).some(n=>readFileSync(path.join(dir,n),"utf8").includes("private timeout")));
});

test("an abandoned send claim becomes unknown, never automatically delivered twice", async t => {
  const dir=temp(t);enqueueServiceAlert(credit,dir,now);
  const name=readdirSync(dir).find(n=>n.endsWith(".pending"))!;
  const claimed=path.join(dir,name.replace(".pending",".sending"));
  renameSync(path.join(dir,name),claimed);utimesSync(claimed,new Date(now),new Date(now));
  let calls=0;await flushServiceAlerts(dir,async()=>{calls++;},now+180000);
  assert.equal(calls,0);assert.equal(alertStatus(dir).unknown,1);
});

test("the first memory check establishes a baseline; only new confirmed faults imply failure", () => {
  assert.deepEqual(memoryEvents({...snapshot,heapFailure:true},undefined,now),[]);
  const previous={version:1 as const,snapshot,checkedAt:now};
  assert.deepEqual(memoryEvents({...snapshot,restarts:2,startedAt:now+1},previous,now+1),[]);
  for (const field of ["heapFailure","pm2MemoryRestart","kernelOOM"]) {
    const events=memoryEvents({...snapshot,[field]:true},previous,now+1);
    assert.equal(events.length,1);
    assert.notEqual((events[0] as any).reason,"pressure");
  }
  const pressure=memoryEvents({...snapshot,memoryMB:240},previous,now+1)[0];
  assert.equal((pressure as any).reason,"pressure");
  assert.match(serviceAlertEmail(pressure).text,/restart has not been assumed/);
});

test("real Node and PM2 memory log signatures are scoped to new data and BrightBoard's process", t => {
  const dir=temp(t), logfile=path.join(dir,"app-error.log");
  const fatal="FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory\n";
  writeFileSync(logfile,fatal);
  const baseline=incrementalLog(logfile,undefined);
  assert.equal(baseline.text,"");
  assert.equal(incrementalLog(logfile,baseline.cursor).text,"");
  appendFileSync(logfile,fatal);
  const next=incrementalLog(logfile,baseline.cursor);
  assert.equal(memoryLogIndicators(next.text,"Process 0 restarted because it exceeds --max-memory-restart value",0).heapFailure,true);
  assert.equal(memoryLogIndicators("", "Process 1 restarted because it exceeds --max-memory-restart value",0).pm2MemoryRestart,false);
  assert.equal(memoryLogIndicators("", "Process 0 restarted because it exceeds --max-memory-restart value",0).pm2MemoryRestart,true);
  assert.equal(memoryLogIndicators("user message: JavaScript heap out of memory","",0).heapFailure,false);
  assert.equal(incrementalLog(logfile,next.cursor).text,"");
});

test("the independent monitor delivers credit alerts even when the app/PM2 check is unavailable", async t => {
  const dir=temp(t);enqueueServiceAlert(credit,dir,now);
  let sent=0;
  const result=await runFounderAlertMonitor({directory:dir,now,inspect:async()=>{throw new Error("PM2 unavailable");},send:async()=>{sent++;}});
  assert.equal(result.memoryCheck,"unavailable");assert.equal(sent,1);
});

test("monitor restarts preserve new-event detection and do not resend settled alerts", async t => {
  const dir=temp(t);let sent=0;
  const send=async()=>{sent++;};
  await runFounderAlertMonitor({directory:dir,now,inspect:async()=>snapshot,send});
  await runFounderAlertMonitor({directory:dir,now:now+60000,inspect:async()=>({...snapshot,heapFailure:true,restarts:2}),send});
  await runFounderAlertMonitor({directory:dir,now:now+120000,inspect:async()=>({...snapshot,restarts:2}),send});
  assert.equal(sent,1);
  const state=JSON.parse(readFileSync(path.join(dir,"monitor-state.json"),"utf8"));
  assert.equal(state.snapshot.limitMB,300);
});

test("both alert emails are private-safe, factual, and do not invent remaining balances", () => {
  const api=serviceAlertEmail(credit);
  assert.match(api.text,/no balance has been inferred/);
  const memory=serviceAlertEmail({kind:"memory",at,reason:"heap_failure",limitMB:300,serviceStatus:"online"});
  assert.match(memory.text,/300 MB/);assert.match(memory.text,/may have been interrupted/);
  assert.ok(!memory.text.includes("user@example.com"));
});

test("mail uses the existing server-controlled founder destination and classifies ambiguous acceptance safely", async () => {
  // Supply transport only. Never call a real provider or print its credential.
  let calls=0;
  await sendServiceAlert(credit,async (_input,init)=>{
    calls++;const body=JSON.parse(String(init?.body));
    assert.equal(body.to,process.env.OWNER_NOTIFICATION_EMAIL || "kayondoabass@gmail.com");
    assert.match(body.html,/data-brightboard-email-brand/);
    assert.match(body.text,/Not supplied by the provider/);
    return Response.json({success:true});
  }, () => "test-mail-key");
  assert.equal(calls,1);
  await assert.rejects(()=>sendServiceAlert(credit,async()=>Response.json({},{status:502}),() => "test-mail-key"),
    (e: any)=>e.disposition==="unknown");
});
