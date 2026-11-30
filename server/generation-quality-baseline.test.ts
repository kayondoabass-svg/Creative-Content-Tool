import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {GenerationJobStore} from "./generation-job-store";

test("the founder's existing job baseline stays aggregate, scoped and honest about unavailable measurements", async () => {
  const sql: string[] = [];
  const store = new GenerationJobStore(async text => {
    sql.push(text);
    return {rows: text.startsWith("WITH") ? [{attempts: "12", saved: "6", failed: "2", queued: "1", processing: "2", creators: "7", repeat_creators: "2"}] : []};
  }, async () => {throw new Error("Baseline must not read a private document.");});
  const report = await store.qualityBaseline();
  assert.equal(report.windowHours, 24);
  assert.equal(report.savedCompletionRate, 0.75);
  assert.equal(report.repeatCreators, 2);
  assert.equal(report.unconfirmed, 1);
  assert.deepEqual(report.unavailableMeasurements, ["educational usefulness", "export completion", "repair success", "visitor-to-paid attribution"]);
  assert.match(sql[1], /expires_at>now\(\)/);
  assert.match(sql[1], /has_saved_result/);
  assert.doesNotMatch(JSON.stringify(report), /user_id|userId|prompt|document body|synthetic@example/);
  const source = readFileSync("server/routes.ts", "utf8");
  assert.match(source, /app\.get\("\/api\/owner\/funnel", isOwnerMiddleware/);
  assert.match(source, /generationJobStore\.qualityBaseline\(\)\.catch/);
  assert.match(readFileSync("client/src/pages/owner-dashboard.tsx", "utf8"), /generation-quality-baseline/);
});

test("zero jobs do not become a 100 percent success claim and missing aggregates never become zero failures", async () => {
  for (const row of [
    {attempts: "0", saved: "0", failed: "0", queued: "0", processing: "0", creators: "0", repeat_creators: "0"},
    undefined,
  ]) {
    const store = new GenerationJobStore(async text => ({rows: text.startsWith("WITH") && row ? [row] : []}), async () => undefined);
    if (!row) {await assert.rejects(store.qualityBaseline(), /unavailable/); continue;}
    const report = await store.qualityBaseline();
    assert.equal(report.savedCompletionRate, null);
    assert.equal(report.repeatCreatorRate, null);
  }
});
