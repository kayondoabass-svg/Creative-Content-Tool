import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { registerFounderReview, ReviewStore, sanitizeReview, expenseReference } from "./founder-review";
import { FOUNDER_REVIEW_NOTICE, REVIEW_TYPES } from "../shared/founder-review";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9N0AAAAASUVORK5CYII=";
class MemoryStore extends ReviewStore {
  expenseRow: any = { id: 7, category: "gemini", isAutomatic: true, metadata: JSON.stringify({ contentId: 8, userId: "teacher", contentType: "image" }) };
  headerRow: any = { id: 8, userId: "teacher", type: "image", createdAt: new Date(), bytes: 1000 };
  row = { title: "Saved output", prompt: "FULL ORIGINAL REQUEST", content: JSON.stringify({ imageUrl: png, exactLogoSources: { logo: "PRIVATE ORIGINAL" }, apiKey: "private-key", referenceWarnings: ["Recorded reference warning"] }) };
  allowed = false;
  readCount = 0;
  audits: any[] = [];
  constructor() { super({ query: async () => ({}) }); }
  async prepare() {}
  async expense(id: number) { return id === 7 ? this.expenseRow : undefined; }
  async header(id: number) { return id === 8 ? this.headerRow : undefined; }
  async permission(_id: number, _user: string) { return this.allowed; }
  async setPermission(_id: number, _user: string, allowed: boolean) { this.allowed = allowed; }
  async read(ref: any) {
    this.readCount++;
    return this.allowed && ref.userId === this.headerRow?.userId && this.headerRow.type === ref.contentType &&
      new Date(this.headerRow.createdAt).getTime() > Date.now() - 86_400_000 ? this.row : undefined;
  }
  async audit(actor: string, expenseId: number, action: string, outcome: string) { this.audits.push({ actor, expenseId, action, outcome }); }
}
async function fixture(t: any) {
  const store = new MemoryStore(), users: Record<string, any> = {
    founder: { isOwner: true }, staff: { isOwner: false, canUpload: true, canPublish: true },
    teacher: { isOwner: false }, stranger: { isOwner: false },
  };
  let enabled = true;
  const app = express();
  app.use(express.json(), (req: any, _res, next) => { req.session = { userId: req.get("x-test-user") }; next(); });
  registerFounderReview(app, { store, user: async id => users[id], policy: async () => ({ enabled }) });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const call = (path: string, user = "founder", body?: unknown, method = body === undefined ? "GET" : "POST") => fetch(base + path, {
    method, headers: { ...(user ? { "x-test-user": user } : {}), "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { store, users, call, disable: () => { enabled = false; } };
}
const route = "/api/owner/expenses/7/generation", permission = "/api/founder-review-permissions/8";
test("all privileged entry points reject anonymous, teacher and every staff claim", async t => {
  const { call } = await fixture(t);
  for (const who of ["", "teacher", "staff", "stranger"]) {
    for (const [url, body] of [[route, undefined], [route + "/diagnostic", { isOwner: true }], [route + "/authorize-download", { isOwner: true }], [route + "/worksheet", { isOwner: true }], ["/api/owner/expense-generation-availability", { expenseIds: [7], isOwner: true }]] as const) {
      const response = await call(url, who, body);
      assert.equal(response.status, who ? 403 : 401);
      assert.match(response.headers.get("cache-control")!, /no-store/);
      assert.doesNotMatch(await response.text(), /FULL ORIGINAL|PRIVATE ORIGINAL/);
    }
  }
});
test("policy and explicit creator consent fail closed without reading output", async t => {
  const { call, store, disable } = await fixture(t);
  assert.equal((await call(route)).status, 409);
  assert.equal(store.readCount, 0);
  assert.equal((await call(permission, "stranger")).status, 404);
  assert.equal((await call(permission, "founder", { allowed: true, noticeVersion: FOUNDER_REVIEW_NOTICE, acknowledgeAuthority: true }, "PUT")).status, 404);
  for (const body of [{ allowed: true }, { allowed: true, noticeVersion: "obsolete", acknowledgeAuthority: true }])
    assert.equal((await call(permission, "teacher", body, "PUT")).status, 400);
  disable();
  assert.equal((await call(permission, "teacher", { allowed: true, noticeVersion: FOUNDER_REVIEW_NOTICE, acknowledgeAuthority: true }, "PUT")).status, 409);
  assert.equal((await call(route)).status, 409);
  assert.equal(store.readCount, 0);
});
test("creator can grant and revoke only its own unexpired result; founder reads saved request and sanitized output", async t => {
  const { call, store } = await fixture(t);
  const consent = await call(permission, "teacher", { allowed: true, noticeVersion: FOUNDER_REVIEW_NOTICE, acknowledgeAuthority: true }, "PUT");
  assert.equal(consent.status, 200);
  assert.equal((await consent.json()).allowed, true);
  const response = await call(route), data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.prompt, "FULL ORIGINAL REQUEST");
  assert.equal(JSON.parse(data.content).imageUrl, png);
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE ORIGINAL|private-key|"userId"/);
  assert.match(data.contentHash, /^[a-f0-9]{64}$/);
  assert.ok(store.audits.some(a => a.action === "view"));
  assert.doesNotMatch(JSON.stringify(store.audits), /FULL ORIGINAL|imageUrl|PRIVATE ORIGINAL/);
  assert.equal((await call(permission, "teacher", { allowed: false }, "PUT")).status, 200);
  assert.equal((await call(route + "/authorize-download", "founder", { contentHash: data.contentHash, format: "png" })).status, 409);
});
test("native authorizations and diagnostics recheck founder, consent, expiry and snapshot hash", async t => {
  const { call, store, users } = await fixture(t);
  store.allowed = true;
  const data = await (await call(route)).json();
  const body = { contentHash: data.contentHash, format: "png" };
  assert.equal((await call(route + "/authorize-download", "founder", body)).status, 200);
  assert.equal((await call(route + "/authorize-download", "founder", { ...body, contentHash: "0".repeat(64) })).status, 409);
  const diagnostic = await call(route + "/diagnostic", "founder", body);
  assert.equal(diagnostic.status, 200);
  assert.match(diagnostic.headers.get("content-disposition")!, /attachment/);
  const exported = await diagnostic.text();
  assert.doesNotMatch(exported, /expenseId|contentHash|userId|PRIVATE ORIGINAL|private-key/);
  assert.match(exported, /FULL ORIGINAL REQUEST|Inspect and redact/);
  users.founder.isOwner = false;
  assert.equal((await call(route + "/diagnostic", "founder", body)).status, 403);
  users.founder.isOwner = true;
  store.headerRow.createdAt = new Date(Date.now() - 86_400_001);
  assert.equal((await call(route + "/authorize-download", "founder", body)).status, 410);
});
test("missing/deleted, malformed, cross-account, wrong-type, expired and oversized references never return another output", async t => {
  const { call, store } = await fixture(t);
  store.allowed = true;
  for (const metadata of ["{", JSON.stringify({ contentId: "8", userId: "teacher", contentType: "image" }), JSON.stringify({ contentId: 8, userId: "stranger", contentType: "image" }), JSON.stringify({ contentId: 8, userId: "teacher", contentType: "presentation" })]) {
    store.expenseRow.metadata = metadata;
    assert.equal((await call(route)).status, 409);
  }
  store.expenseRow.metadata = JSON.stringify({ contentId: 8, userId: "teacher", contentType: "image" });
  store.headerRow.bytes = 25 * 1024 * 1024;
  assert.equal((await call(route)).status, 409);
  store.headerRow = undefined;
  assert.equal((await call(route)).status, 410);
  store.expenseRow.category = "resend";
  const states = await (await call("/api/owner/expense-generation-availability", "founder", { expenseIds: [7] })).json();
  assert.equal(states.items[0].status, "unsupported");
  assert.equal(store.readCount, 0);
});
test("all seven existing formats use their actual saved output without regeneration", async t => {
  const { call, store } = await fixture(t);
  store.allowed = true;
  for (const type of REVIEW_TYPES) {
    store.expenseRow.metadata = JSON.stringify({ contentId: 8, userId: "teacher", contentType: type });
    store.headerRow.type = type;
    store.row.content = JSON.stringify({ title: `ACTUAL ${type}`, text: "Saved, not regenerated", imageUrl: png });
    const data = await (await call(route)).json();
    assert.equal(data.type, type);
    assert.equal(JSON.parse(data.content).title, `ACTUAL ${type}`);
  }
});
test("worksheet native PDF/JPEG exports use saved data and reject stale/foreign formats", async t => {
  const { call, store } = await fixture(t);
  store.allowed = true; store.headerRow.type = "worksheet";
  store.expenseRow.metadata = JSON.stringify({ contentId: 8, userId: "teacher", contentType: "worksheet" });
  store.row.content = JSON.stringify({ title: "Actual worksheet", layout: "trueOrFalse", statements: [{ text: "2 + 2 = 4", answer: true }] });
  const data = await (await call(route)).json();
  for (const format of ["pdf", "jpeg"]) {
    const response = await call(route + "/worksheet", "founder", { contentHash: data.contentHash, format });
    assert.equal(response.status, 200);
    const exported = await response.json();
    if (format === "pdf") assert.equal(Buffer.from(exported.file.split(",")[1], "base64").subarray(0, 5).toString(), "%PDF-");
    else assert.match(exported.files[0].file, /^data:image\/jpeg;base64,/);
  }
  assert.equal((await call(route + "/worksheet", "founder", { contentHash: data.contentHash, format: "svg" })).status, 400);
});
test("sanitization blocks executable/remote/relative media, exact source originals and credentials without mutating final raster output", () => {
  const safe = sanitizeReview({
    images: [png, "https://example.invalid/private", "/api/private"],
    b64_json: png.split(",")[1], sourceLogo: png, logoSource: png, backgrounds: [png],
    image: "data:image/png;base64," + Buffer.from("<svg><script>bad()</script></svg>").toString("base64"),
    token: "PRIVATE", headers: { authorization: "PRIVATE" },
    prompt: "Bearer abcdefghijklmnopqrstuvwxyz",
    accountId: "OTHER", slides: [{ title: "Lesson", image: png }],
  });
  assert.equal(safe.value.images[0], png);
  assert.deepEqual(safe.value.images.slice(1), ["", ""]);
  assert.equal(safe.value.image, "");
  assert.equal(safe.value.slides[0].image, png);
  assert.doesNotMatch(JSON.stringify(safe), /PRIVATE|https:|\/api\/private|OTHER|abcdefghijklmnopqrstuvwxyz/);
  assert.ok(safe.warnings.length);
  assert.equal(expenseReference({ isAutomatic: false, category: "gemini", metadata: '{"contentId":8,"userId":"teacher","contentType":"image"}' }), null);
});
