import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import express from "express";
import sharp from "sharp";
import {JobQueue, type Job, type JobPersistence} from "./jobQueue";
import {GenerationJobStore} from "./generation-job-store";
import {registerPrivateAccessRoutes} from "./private-access";
import {withImageSlot, withIllustrationSlot} from "./image-jobs";
import {verifyImageResult} from "./reference-input";
import {openRecentCreation} from "../client/src/lib/recent-creation";

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const record = (userId = "owner", id = 1) => ({id, userId, type: "presentation", title: "Lesson", prompt: "Letters", content: '{"slides":[{"title":"A","content":["apple"]}]}', createdAt: new Date()});
function journal() {
  const rows = new Map<string, {job: Job; owner: string; instanceId: string}>();
  const contents = new Map<number, any>();
  const store: JobPersistence = {
    async save(job, owner, instanceId) { rows.set(job.id, {job: structuredClone(job), owner, instanceId}); },
    async read(id, owner) { const row = rows.get(id); return row?.owner === owner ? structuredClone(row) : undefined; },
    async result(id, owner) { const saved = contents.get(id); return saved?.userId === owner ? saved : undefined; },
  };
  return {store, rows, contents};
}

test("completed jobs retain only a result pointer and recover after a process restart", async () => {
  const j = journal(), first = new JobQueue();
  first.usePersistence(j.store);
  const saved = record(); j.contents.set(saved.id, saved);
  const id = first.createJob("owner");
  await first.persistJob(id);
  await first.enqueue(id, async () => ({data: saved}));
  await pause(20);
  assert.equal(first.getOwnedJob(id, "owner")?.result, undefined);
  assert.equal(first.getOwnedJob(id, "owner")?.resultId, 1);
  assert.equal((await first.getOwnedJobForRequest(id, "owner"))?.result.content, saved.content);
  const restarted = new JobQueue(); restarted.usePersistence(j.store);
  assert.equal((await restarted.getOwnedJobForRequest(id, "owner"))?.result.content, saved.content);
  assert.equal(await restarted.getOwnedJobForRequest(id, "stranger"), undefined);
  assert.equal(await restarted.getOwnedJobForRequest(id, ""), undefined);
  j.contents.delete(1);
  assert.match((await restarted.getOwnedJobForRequest(id, "owner"))?.error || "", /expired or was deleted/);
});

test("an unfinished job from a previous process returns an explicit interruption, not an unexplained 404", async () => {
  const j = journal(), old = new JobQueue();
  old.usePersistence(j.store);
  const id = old.createJob("owner"); await old.persistJob(id);
  const restarted = new JobQueue(); restarted.usePersistence(j.store);
  const result = await restarted.getOwnedJobForRequest(id, "owner");
  assert.equal(result?.status, "error");
  assert.match(result?.error || "", /server restarted/);
  assert.equal(j.rows.get(id)?.job.status, "error");
});

test("durable job HTTP recovery keeps ownership and no-store and fails clearly when persistence is unavailable", async () => {
  const j = journal(), first = new JobQueue();
  first.usePersistence(j.store);
  const id = first.createJob("owner"); await first.persistJob(id);
  const jobs = new JobQueue(); jobs.usePersistence(j.store);
  const app = express();
  app.use((req: any, _res, next) => {req.session = {userId: req.get("X-Test-User")}; next();});
  registerPrivateAccessRoutes(app, jobs);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const url = `http://127.0.0.1:${(server.address() as any).port}/api/generate/job/${id}`;
  try {
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, {headers: {"X-Test-User": "stranger"}})).status, 404);
    const owner = await fetch(url, {headers: {"X-Test-User": "owner"}});
    assert.equal(owner.status, 200);
    assert.match(owner.headers.get("Cache-Control") || "", /private, no-store/);
    assert.match((await owner.json()).error, /server restarted/);
    j.store.read = async () => {throw new Error("Database unavailable");};
    assert.equal((await fetch(url, {headers: {"X-Test-User": "owner"}})).status, 503);
  } finally {await new Promise<void>(resolve => server.close(() => resolve()));}
});

test("job journal writes no complete document and SQL recovery is owner- and expiry-scoped", async () => {
  const queries: Array<{sql: string; values?: any[]}> = [];
  const store = new GenerationJobStore(async (sql, values) => {queries.push({sql, values}); return {rows: []};}, async () => record("other"));
  const job: Job = {id: "test", status: "complete", step: "Done", percent: 100, queuePosition: 0, createdAt: Date.now(), updatedAt: Date.now(), result: {...record(), content: "PRIVATE_IMAGE_BODY"}};
  await store.save(job, "owner", "instance");
  assert.ok(!JSON.stringify(queries).includes("PRIVATE_IMAGE_BODY"));
  assert.equal(JSON.parse(queries[1].values![3]).resultId, 1);
  await store.read("test", "owner");
  assert.match(queries.at(-1)!.sql, /user_id=\$2 AND expires_at>now\(\)/);
  assert.deepEqual(queries.at(-1)!.values, ["test", "owner"]);
  assert.equal(await store.result(1, "owner"), undefined);
});

test("high-resolution provider work is exclusive and separate processing slots release after failure", async () => {
  let active = 0, largest = 0, overlapped = false;
  await Promise.all([1, 3, 1, 3, 1].map(weight => withImageSlot(async () => {
    active += weight; largest = Math.max(largest, active);
    if (weight === 3 && active !== 3) overlapped = true;
    await pause(5); active -= weight;
  }, weight as 1 | 3)));
  assert.equal(largest, 3); assert.equal(overlapped, false);
  let processing = 0, maxProcessing = 0;
  const work = (fail = false) => withIllustrationSlot(async () => {
    processing++; maxProcessing = Math.max(maxProcessing, processing);
    try {await pause(5); if (fail) throw new Error("test");}
    finally {processing--;}
  });
  await Promise.allSettled([work(true), work(), work()]);
  assert.equal(maxProcessing, 1); assert.equal(processing, 0);
});

test("ordinary native 4K validation does not allocate a full RGBA buffer", () => {
  const output = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import sharp from 'sharp';
    import {verifyImageResult} from './server/reference-input.ts';
    const data = (await sharp({create:{width:5632,height:3072,channels:3,background:'#a45c39'}}).png().toBuffer()).toString('base64');
    const before = process.memoryUsage().external;
    await verifyImageResult(data);
    console.log(JSON.stringify({extra:process.memoryUsage().external-before}));
  `], {encoding: "utf8", timeout: 30000});
  const result = JSON.parse(output.trim());
  assert.ok(result.extra < 8 * 1024 * 1024, `Extra raw-buffer allocation was ${result.extra}`);
});

test("native validation still rejects invalid files and duplicate reference/grid images", async () => {
  await assert.rejects(verifyImageResult(Buffer.from("invalid").toString("base64")));
  const png = await sharp({create:{width:32,height:32,channels:3,background:"#f00"}}).png().toBuffer();
  const webp = await sharp(png).webp({lossless:true}).toBuffer();
  await assert.rejects(verifyImageResult(webp.toString("base64"), `data:image/png;base64,${png.toString("base64")}`), /unchanged/);
  await assert.rejects(verifyImageResult(png.toString("base64"), undefined, [png.toString("base64")]), /variation/);
});

test("recent navigation loads only the selected full creation and rejects wrong owner/id/type", async () => {
  const item = record();
  let called = 0;
  const request: typeof fetch = async (url, init) => {
    called++; assert.equal(url, "/api/content/1"); assert.equal(init?.credentials, "include");
    return Response.json(item);
  };
  assert.equal((await openRecentCreation(item, "owner", undefined, request)).content, item.content);
  await assert.rejects(openRecentCreation(item, "stranger", undefined, request), /account/);
  assert.equal(called, 1);
  for (const bad of [record("stranger"), record("owner", 2), {...record(), type:"image"}]) {
    await assert.rejects(openRecentCreation(item, "owner", undefined, async () => Response.json(bad)));
  }
  await assert.rejects(openRecentCreation(item, "owner", undefined, async () => new Response("", {status:401})), /session expired/);
});

test("summary history selects no image bodies and the existing full-content path remains available", () => {
  const source = readFileSync("server/content-retention.ts", "utf8");
  assert.match(source, /summary \? columns\.replace/);
  assert.match(source, /return summary \? result\.rows/);
  assert.match(source, /WHERE user_id=\$1 AND created_at/);
  assert.match(source, /async getContent\(id: number\)/);
  const home = readFileSync("client/src/pages/home.tsx", "utf8");
  assert.match(home, /\/api\/content\?summary=1/);
  assert.match(home, /openRecentCreation\(item, user!\.id, controller\.signal\)/);
});
