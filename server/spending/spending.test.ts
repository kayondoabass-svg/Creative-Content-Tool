import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {createServer} from "node:http";
import {extractUsage, priceUsage, decimalToNano, nanoToDecimal} from "./pricing";
import {BILLING_HEADER, parseBillingCsv} from "./billing";
import {configureUsageStore} from "./observer";
import {generationFetch} from "../generation-fetch";
import {runGeneration} from "../generation-budget";
import {expenseBounds} from "./expense-filter";
import {localMonthRange, monthRange, expensePeriod, formatExpenseDate} from "../../shared/expense-period";
import {SpendingStore} from "./store";
import {registerSpending} from "./routes";

const body = {
  modelVersion:"gemini-2.5-flash",responseId:"fixture-response",
  usageMetadata:{promptTokenCount:1000,candidatesTokenCount:200,thoughtsTokenCount:100,cachedContentTokenCount:100},
};
const csv = `${BILLING_HEADER}\nbrightboard-test,Generative Language API,text,2026-12-01,2027-01-01,USD,1.123456789,-0.1,preliminary\n`;

test("exact decimal arithmetic preserves nano-USD including negative credits",()=>{
  assert.equal(decimalToNano("0.000000001"),1n);
  assert.equal(nanoToDecimal(decimalToNano("-1.000000001")),"-1.000000001");
  assert.throws(()=>decimalToNano("0.1234567891"));
  assert.throws(()=>decimalToNano("Infinity"));
});
test("thinking is charged once and cache is removed from ordinary input",()=>{
  const p=priceUsage("gemini-2.5-flash",extractUsage(body));
  assert.equal(p.nanoUsd,"1023000"); // 900*.3 + 100*.03 + (200+100)*2.5 micro-USD
});
test("image output uses image tokens, not the text rate or a fixed four cents",()=>{
  const u=extractUsage({usageMetadata:{promptTokenCount:100,candidatesTokenCount:2530,thoughtsTokenCount:50,
    candidatesTokensDetails:[{modality:"IMAGE",tokenCount:2520},{modality:"TEXT",tokenCount:10}]}});
  assert.equal(priceUsage("gemini-3.1-flash-image",u).nanoUsd,"151430000");
});
test("six 1K illustrations are priced by their measured token counts",()=>{
  const u=extractUsage({usageMetadata:{promptTokenCount:100,candidatesTokenCount:1290,candidatesTokensDetails:[{modality:"IMAGE",tokenCount:1290}]}});
  assert.equal(BigInt(priceUsage("gemini-2.5-flash-image",u).nanoUsd!)*6n,232380000n);
});
test("missing usage and unknown models are unpriced, never zero",()=>{
  assert.equal(priceUsage("unknown",extractUsage(body)).nanoUsd,null);
  assert.equal(priceUsage("gemini-2.5-flash",null).nanoUsd,null);
  assert.equal(priceUsage("gemini-2.5-flash-image",extractUsage(body)).nanoUsd,null);
});
test("actual model is not matched by an unsafe prefix",()=>{
  assert.equal(priceUsage("gemini-2.5-flash-experimental",extractUsage(body)).nanoUsd,null);
  assert.notEqual(priceUsage("gemini-2.5-flash-001",extractUsage(body)).nanoUsd,null);
});
test("invalid token counts do not generate fictitious prices",()=>{
  assert.equal(extractUsage({usageMetadata:{promptTokenCount:-1,candidatesTokenCount:1}}),null);
  assert.equal(extractUsage({usageMetadata:{promptTokenCount:1,candidatesTokenCount:1,cachedContentTokenCount:2}}),null);
});
test("billing import supports signed credits without floating point loss",()=>{
  const b=parseBillingCsv(csv);assert.equal(b.net,"1.023456789");assert.equal(b.currency,"USD");
});
test("CSV quoting and line endings produce the same import identity",()=>{
  const a=parseBillingCsv(csv),b=parseBillingCsv(csv.replaceAll("\n","\r\n").replace("text,","\"text\","));
  assert.equal(a.digest,b.digest);
});
test("reject mixed currencies, duplicate SKUs and malformed reports",()=>{
  const row=csv.split("\n")[1];
  assert.throws(()=>parseBillingCsv(`${csv}${row.replace(",USD,",",EUR,").replace(",text,",",image,")}\n`));
  assert.throws(()=>parseBillingCsv(csv+row+"\n"));
  assert.throws(()=>parseBillingCsv(csv.replace("2027-01-01","2026-12-01")));
  assert.throws(()=>parseBillingCsv(csv.replace("2026-12-01","2026-02-30")));
  assert.throws(()=>parseBillingCsv(csv.replace("Generative Language API","Unrelated service")));
});
test("CSV size and row limits are bounded",()=>{
  assert.throws(()=>parseBillingCsv("x".repeat(256001)));
  assert.throws(()=>parseBillingCsv(BILLING_HEADER+"\n"));
});
test("Google export headers can be mapped explicitly without guessing financial values",()=>{
  const raw="Project ID,Service description,SKU description,Cost,Credits\nbrightboard-test,Generative Language API,text,0.000000005,-0.000000001\n";
  const b=parseBillingCsv(raw,{mapping:{project_id:"Project ID",service:"Service description",sku:"SKU description",gross_cost:"Cost",credits:"Credits"},
    constants:{period_start:"2026-12-01",period_end:"2027-01-01",currency:"USD",report_status:"preliminary"}});
  assert.equal(b.net,"0.000000004");
  assert.throws(()=>parseBillingCsv(raw));
});
test("calendar-month defaults use actual month length and leap years",()=>{
  assert.deepEqual(monthRange("2028-02"),{from:"2028-02-01",to:"2028-02-29"});
  assert.deepEqual(monthRange("2027-02"),{from:"2027-02-01",to:"2027-02-28"});
  assert.equal(localMonthRange(new Date(2027,0,5,12)).to,"2027-01-31");
});
test("custom To day is inclusive via the next midnight, not 00:00 on To",()=>{
  const r=expensePeriod("2026-12-01","2026-12-31");
  assert.equal(new Date(r.end).getMonth(),0);assert.equal(new Date(r.end).getDate(),1);
  assert.throws(()=>expensePeriod("2026-12-31","2026-12-01"));
  assert.throws(()=>expensePeriod("2026-02-30","2026-03-01"));
});
test("API expense defaults roll from December to January and honor timestamps",()=>{
  const b=expenseBounds({},new Date("2027-01-01T00:01:00Z"));
  assert.equal(b.start.toISOString(),"2027-01-01T00:00:00.000Z");
  assert.equal(b.end.toISOString(),"2027-02-01T00:00:00.000Z");
  const e=expenseBounds({startDate:"2026-12-01",endDate:"2026-12-31"});
  assert.equal(e.end.toISOString(),"2027-01-01T00:00:00.000Z");
  assert.equal(expenseBounds({startDate:"2026-12-31",endDate:"2026-12-31"}).end.toISOString(),"2027-01-01T00:00:00.000Z");
  assert.throws(()=>expenseBounds({startDate:"junk"}));
});
test("manual calendar dates stay in month across UTC-minus and UTC-plus offsets",()=>{
  const west=expenseBounds({startDate:"2026-12-01T08:00:00Z",endDate:"2027-01-01T08:00:00Z",calendarFrom:"2026-12-01",calendarTo:"2026-12-31"});
  const east=expenseBounds({startDate:"2026-11-30T17:00:00Z",endDate:"2026-12-31T17:00:00Z",calendarFrom:"2026-12-01",calendarTo:"2026-12-31"});
  for(const b of [west,east]){
    assert.equal(b.manualStart.toISOString(),"2026-12-01T00:00:00.000Z");
    assert.equal(b.manualEnd.toISOString(),"2027-01-01T00:00:00.000Z");
  }
  assert.equal(formatExpenseDate("2026-12-01",true),new Date("2026-12-01T00:00:00Z").toLocaleDateString(undefined,{timeZone:"UTC"}));
  assert.equal(formatExpenseDate("2026-12-01T00:00:00Z",false),new Date("2026-12-01T00:00:00Z").toLocaleDateString(undefined,{timeZone:"UTC"}));
});
test("transport observes the caller's JSON once without clone or prompts in records",async()=>{
  const snapshots:any[]=[];configureUsageStore({save:async a=>{snapshots.push(JSON.parse(JSON.stringify(a)));}});
  const response=new Response(JSON.stringify({...body,candidates:[{content:{parts:[{text:"private-output"}]}}]}),{status:200});
  response.clone=()=>{throw new Error("must not clone a successful response");};
  await runGeneration(async()=>{
    const r=await generationFetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=secret-fixture",
      {body:"private-prompt"},async()=>response,()=>{}, {stage:"review"});
    const b=await r.json();assert.equal(b.responseId,"fixture-response");
  },{jobId:"12345678-1234-1234-1234-123456789012",contentType:"presentation"});
  assert.equal(snapshots.at(-1).pricing.nanoUsd,"1023000");
  assert.equal(snapshots.at(-1).stage,"review");
  assert.doesNotMatch(JSON.stringify(snapshots),/private-output|private-prompt|secret-fixture/);
  assert.equal(snapshots[0].status,"pending");
});
test("network failures are retained and rethrow the original failure without retry",async()=>{
  const snapshots:any[]=[];configureUsageStore({save:async a=>{snapshots.push({...a});}});
  let calls=0;
  await assert.rejects(()=>generationFetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    undefined,async()=>{calls++;throw new Error("fixture network error");}),/fixture network/);
  assert.equal(calls,1);assert.equal(snapshots.at(-1).status,"network_error_outcome_unknown");
});
test("reporting failure does not resend or reject a successful provider response",async()=>{
  configureUsageStore({save:async()=>{throw new Error("fixture write failure");}});
  let calls=0;const r=await generationFetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    undefined,async()=>{calls++;return new Response(JSON.stringify(body));});
  assert.equal((await r.json()).responseId,"fixture-response");assert.equal(calls,1);
});
test("billing replacement keeps history and uses a transaction lock",async()=>{
  const commands:string[]=[];
  const client={query:async(text:string)=>{commands.push(text);if(text.includes("WHERE digest"))return {rowCount:0,rows:[]};
    if(text.includes("WHERE NOT superseded"))return {rowCount:1,rows:[{id:1,record:{start:"2026-12-01",end:"2027-01-01",reportStatus:"preliminary"}}]};
    return {rows:[],rowCount:0};},release:()=>{}};
  const s=new SpendingStore({connect:async()=>client} as any);
  await assert.rejects(()=>s.importBill(parseBillingCsv(csv),false),/Overlapping/);
  assert.ok(commands.includes("ROLLBACK"));commands.length=0;
  await s.importBill(parseBillingCsv(csv),true);
  assert.ok(commands.some(q=>q.includes("pg_advisory_xact_lock")));
  assert.ok(commands.some(q=>q.includes("superseded=true")));
  assert.ok(commands.includes("COMMIT"));assert.ok(!commands.some(q=>/DELETE FROM/.test(q)));
});
test("duplicate billing evidence cannot be imported twice",async()=>{
  const client={query:async(text:string)=>text.includes("WHERE digest")?{rowCount:1,rows:[{id:1}]}:{rows:[],rowCount:0},release:()=>{}};
  await assert.rejects(()=>new SpendingStore({connect:async()=>client} as any).importBill(parseBillingCsv(csv),true),/already/);
});
test("owner-only routes reject access before reading financial data; imports require preview confirmation",async()=>{
  const app=express();app.use(express.json({limit:"300kb"}));
  const pool={query:async()=>({rows:[],rowCount:0})} as any;
  await registerSpending(app,(req,res,next)=>req.headers["x-test-owner"]==="yes"?next():void res.status(403).end(),pool);
  const server=createServer(app);await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  try{
    const url=`http://127.0.0.1:${(server.address() as any).port}/api/owner/spending`;
    assert.equal((await fetch(url)).status,403);
    assert.equal((await fetch(url+"/billing-template")).status,403);
    assert.equal((await fetch(url+"/billing/preview",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({csv})})).status,403);
    const r=await fetch(url+"/billing/preview",{method:"POST",headers:{"Content-Type":"application/json","x-test-owner":"yes"},body:JSON.stringify({csv})});
    assert.equal(r.status,200);assert.equal((await r.json()).net,"1.023456789");
    const noConfirm=await fetch(url+"/billing/confirm",{method:"POST",headers:{"Content-Type":"application/json","x-test-owner":"yes"},body:JSON.stringify({csv})});
    assert.equal(noConfirm.status,400);
  }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
