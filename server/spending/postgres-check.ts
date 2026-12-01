/**
 * Optional development-only integration check. All test data lives in temporary
 * tables on one connection; never run against production.
 */
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {pool} from "../db";
import {SpendingStore} from "./store";
import {BILLING_HEADER,parseBillingCsv} from "./billing";
import {priceUsage,extractUsage} from "./pricing";

if(process.env.NODE_ENV!=="development")throw new Error("Development-only check.");
const c=await pool.connect();
try {
  await c.query(`
    CREATE TEMP TABLE api_usage_ledger(id uuid PRIMARY KEY,job_id text,started_at timestamptz NOT NULL,project_id text,content_id integer,record jsonb NOT NULL);
    CREATE TEMP TABLE api_billing_imports(id bigserial PRIMARY KEY,digest text UNIQUE NOT NULL,imported_at timestamptz DEFAULT now(),superseded boolean DEFAULT false,record jsonb NOT NULL);
    CREATE TEMP TABLE api_spending_settings(id integer PRIMARY KEY,project_id text NOT NULL,configured_at timestamptz DEFAULT now());
  `);
  const connectionPool={query:c.query.bind(c),connect:async()=>({query:c.query.bind(c),release:()=>{}})} as any;
  const s=new SpendingStore(connectionPool);
  await s.setProject("brightboard-fixture");
  const usage=extractUsage({usageMetadata:{promptTokenCount:1000,candidatesTokenCount:100}});
  const attempt={id:randomUUID(),jobId:randomUUID(),startedAt:"2026-12-15T12:00:00Z",model:"gemini-2.5-flash",stage:"text",status:"response_received",usage,pricing:priceUsage("gemini-2.5-flash",usage)};
  await s.save(attempt);await s.save(attempt);await s.link(attempt.jobId,123);
  const failed={...attempt,id:randomUUID(),usage:null,pricing:undefined,status:"network_error_outcome_unknown"};
  await s.save(failed);
  const csv=`${BILLING_HEADER}\nbrightboard-fixture,Generative Language API,text,2026-12-01,2027-01-01,USD,1,-0.25,preliminary\n`;
  const bill=parseBillingCsv(csv);await s.importBill(bill,false);
  await assert.rejects(()=>s.importBill(bill,false),/already/);
  const corrected=parseBillingCsv(csv.replace(",1,-0.25,",",1,-0.50,"));
  await assert.rejects(()=>s.importBill(corrected,false),/Overlapping/);
  await s.importBill(corrected,true);
  const report=await s.report("2026-12-01T00:00:00Z","2027-01-01T00:00:00Z");
  assert.equal(report.requests,2);assert.equal(report.unpriced,1);
  assert.equal(report.calculatedUsd,"0.000550000");
  assert.equal(report.jobs[attempt.jobId].requests,2);
  assert.equal(report.attempts.find(a=>a.id===attempt.id).contentId,123);
  assert.equal(report.imports.filter(b=>!b.superseded).length,1);
  assert.equal(report.imports.find(b=>!b.superseded).record.net,"0.500000000");
  assert.equal(report.imports.find(b=>!b.superseded).comparison.differenceUsd,"0.499450000");
  console.log("PASS: PostgreSQL upserts, sub-cent sums, saved-result linking, unpriced failures, duplicate imports and correction history. Temporary fixture tables only.");
} finally {
  await c.query("DROP TABLE IF EXISTS pg_temp.api_usage_ledger,pg_temp.api_billing_imports,pg_temp.api_spending_settings");
  c.release();await pool.end();
}
