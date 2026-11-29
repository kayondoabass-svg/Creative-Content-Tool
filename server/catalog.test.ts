import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import sharp from "sharp";
import express from "express";
import { CatalogService, authenticateCatalog, type CatalogEnv } from "../cloudflare/catalog/worker";
import { catalogPublicKey, catalogSignature } from "./catalog-signature";
import { sharingPublicKey, sharingSignature } from "./sharing-signature";
import { builtinSets, setSchema, flashcardSnapshot } from "../shared/managed-flashcards";
import { normalizeCatalogImage } from "./catalog-media";
import { registerManagedCatalog } from "./catalog-routes";
import { catalogPdf } from "./catalog-pdf";
import { CatalogAccountStore } from "./catalog-account-store";

const owner = { id: "founder-test", owner: true, edit: true, publish: true, delete: true };
const editor = { id: "staff-test", owner: false, edit: true, publish: false, delete: false };
const secret = "catalog-isolated-fixture-secret-not-application";
async function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(await readFile("cloudflare/catalog/schema.sql", "utf8"));
  const files = new Map<string, Uint8Array>();
  const prepared = (sql: string, params: any[] = []): any => ({
    sql, params, bind(...args: any[]) { return prepared(sql, args); },
    first: async () => db.prepare(sql).get(...params) || null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
    run: async () => db.prepare(sql).run(...params),
  });
  const env: CatalogEnv = {
    DB: {
      prepare: sql => prepared(sql),
      batch: async (statements: any[]) => {
        db.exec("BEGIN");
        try { const result = statements.map(s => db.prepare(s.sql).run(...s.params)); db.exec("COMMIT"); return result; }
        catch (e) { db.exec("ROLLBACK"); throw e; }
      },
    },
    FILES: {
      put: async (key, value) => { files.set(key, value.slice()); },
      get: async key => files.has(key) ? { arrayBuffer: async () => files.get(key)!.slice().buffer } : null,
      delete: async key => { (Array.isArray(key) ? key : [key]).forEach(k => files.delete(k)); },
    },
    TRUSTED_KEYS: JSON.stringify([catalogPublicKey(secret)]),
  };
  return { db, files, env, service: new CatalogService(env) };
}
const failure = (status: number) => (e: any) => e.status === status;
test("catalog signing is purpose-separated, rejects tampering/expiry and mutation replay", async () => {
  const { env } = await fixture();
  assert.notEqual(catalogPublicKey(secret), sharingPublicKey(secret));
  const body = JSON.stringify({ op: "seed", actor: owner, sets: [] });
  const headers = catalogSignature(body, secret);
  const request = () => new Request("https://catalog.invalid/rpc", { method: "POST", headers, body });
  assert.equal((await authenticateCatalog(request(), env)).op, "seed");
  await assert.rejects(authenticateCatalog(request(), env), failure(409));
  await assert.rejects(authenticateCatalog(new Request("https://catalog.invalid/rpc", { method: "POST", body, headers: sharingSignature(body, secret) }), env), failure(401));
  await assert.rejects(authenticateCatalog(new Request("https://catalog.invalid/rpc", { method: "POST", body: body + " ", headers }), env), failure(401));
  await assert.rejects(authenticateCatalog(new Request("https://catalog.invalid/rpc", { method: "POST", body, headers: { ...headers, "x-bb-time": String(Date.now() - 120000) } }), env), failure(401));
});
test("existing 14 sets seed idempotently without duplicate cards or overwriting edits", async () => {
  const { service } = await fixture();
  await service.run({ op: "seed", actor: owner, sets: builtinSets() });
  const initial = await service.run({ op: "list", actor: owner, manage: true });
  assert.equal(initial.sets.length, 14);
  const animals = initial.sets.find((s: any) => s.id === "animals");
  await service.run({ op: "save", actor: editor, expectedRevision: animals.revision, set: { ...builtinSets()[0], label: "Teacher's draft" } });
  await service.run({ op: "seed", actor: owner, sets: builtinSets() });
  const after = await service.run({ op: "list", actor: owner, manage: true });
  assert.equal(after.sets.length, 14);
  assert.equal(after.sets.find((s: any) => s.id === "animals").label, "Teacher's draft");
  assert.equal(after.sets.find((s: any) => s.id === "animals").cards.length, 10);
  assert.equal((await service.run({ op: "get", id: "animals" })).label, "Animals");
});
test("staff drafts never leak to public; publishing, deletion and escalation need explicit grants", async () => {
  const { service } = await fixture();
  const draft = { ...builtinSets()[0], id: "new-draft", label: "Private staff draft" };
  const saved = await service.run({ op: "save", actor: editor, expectedRevision: 0, set: draft });
  assert.equal(saved.published, false);
  assert.deepEqual((await service.run({ op: "list" })).sets, []);
  await assert.rejects(service.run({ op: "get", id: draft.id }), failure(404));
  for (const op of ["publish", "unpublish", "archive", "remove", "seed", "activity"]) await assert.rejects(service.run({ op, actor: editor, id: draft.id, expectedRevision: 1 }), failure(403));
  await service.run({ op: "publish", actor: owner, id: draft.id, expectedRevision: 1 });
  assert.equal((await service.run({ op: "get", id: draft.id })).label, draft.label);
  await service.run({ op: "save", actor: editor, set: { ...draft, label: "Unpublished correction" }, expectedRevision: 2 });
  assert.equal((await service.run({ op: "get", id: draft.id })).label, draft.label);
});
test("concurrent saves and publication reject stale revisions without overwriting", async () => {
  const { service, db } = await fixture(), set = { ...builtinSets()[0], id: "revision-test" };
  await service.run({ op: "save", actor: owner, set, expectedRevision: 0 });
  await service.run({ op: "save", actor: editor, set: { ...set, label: "First saved" }, expectedRevision: 1 });
  await assert.rejects(service.run({ op: "save", actor: owner, set: { ...set, label: "Stale saved" }, expectedRevision: 1 }), failure(409));
  await assert.rejects(service.run({ op: "publish", actor: owner, id: set.id, expectedRevision: 1 }), failure(409));
  assert.equal((await service.run({ op: "get", actor: owner, id: set.id, manage: true })).label, "First saved");
  assert.equal((db.prepare("SELECT count(*) AS n FROM catalog_revisions").get() as any).n, 2);
});
test("archive hides sets, restore stays unpublished, confirmed removal cannot be resurrected by deployment", async () => {
  const { service } = await fixture(), set = builtinSets()[0];
  await service.run({ op: "seed", actor: owner, sets: [set] });
  await service.run({ op: "archive", actor: owner, id: set.id, expectedRevision: 1 });
  assert.equal((await service.run({ op: "list" })).sets.length, 0);
  await service.run({ op: "restore", actor: owner, id: set.id, expectedRevision: 2 });
  assert.equal((await service.run({ op: "list" })).sets.length, 0);
  await assert.rejects(service.run({ op: "remove", actor: owner, id: set.id, expectedRevision: 3, confirmation: set.id }), failure(400));
  await service.run({ op: "archive", actor: owner, id: set.id, expectedRevision: 3 });
  await assert.rejects(service.run({ op: "remove", actor: owner, id: set.id, expectedRevision: 4, confirmation: "wrong" }), failure(400));
  await service.run({ op: "remove", actor: owner, id: set.id, expectedRevision: 4, confirmation: set.id });
  await service.run({ op: "seed", actor: owner, sets: [set] });
  assert.equal((await service.run({ op: "list", actor: owner, manage: true })).sets.length, 0);
});
test("uploads are content-addressed and private until publication; posters and variants remain independent", async () => {
  const { service, files } = await fixture();
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#076bce" } }).png().toBuffer();
  const id = createHash("sha256").update(image).digest("hex");
  const payload = { op: "upload", actor: editor, id, image: image.toString("base64"), poster: image.toString("base64"), animated: false, mime: "image/png" };
  const uploaded = await service.run(payload);
  assert.equal(uploaded.duplicate, false);
  assert.equal((await service.run(payload)).duplicate, true);
  assert.equal(files.size, 2);
  await assert.rejects(service.run({ op: "asset", id, part: "image" }), failure(404));
  assert.equal((await service.run({ op: "asset", actor: editor, id, part: "poster" })).mime, "image/png");
  const set = { ...builtinSets()[0], id: "photo-upload", cards: [{ id: "card-1", label: "A photo", variants: { photo: { imageUrl: uploaded.imageUrl, posterUrl: uploaded.posterUrl, animated: false } } }] };
  await service.run({ op: "save", actor: editor, set, expectedRevision: 0 });
  await service.run({ op: "publish", actor: owner, id: set.id, expectedRevision: 1 });
  assert.equal((await service.run({ op: "asset", id, part: "image" })).data, payload.image);
  assert.equal(flashcardSnapshot(set, 2, "portrait", "photo").words[0].imageUrl, uploaded.imageUrl);
  assert.equal(flashcardSnapshot(set, 2, "portrait", "cartoon").words[0].imageUrl, undefined);
  await service.run({ op: "unpublish", actor: owner, id: set.id, expectedRevision: 2 });
  await assert.rejects(service.run({ op: "asset", id, part: "image" }), failure(404));
});
test("unsafe URLs, duplicate IDs, missing assets and empty publication are rejected", async () => {
  const { service } = await fixture(), set = builtinSets()[0];
  assert.equal(setSchema.safeParse({ ...set, cards: [set.cards[0], set.cards[0]] }).success, false);
  assert.equal(setSchema.safeParse({ ...set, iconImage: "https://evil.invalid/tracker.png" }).success, false);
  assert.equal(setSchema.safeParse({ ...set, iconImage: "/flashcard-images/private/stolen.png" }).success, false);
  await assert.rejects(service.run({ op: "save", actor: owner, expectedRevision: 0, set: { ...set, id: "missing", iconImage: `/api/catalog/assets/${"a".repeat(64)}/image` } }), failure(400));
  await service.run({ op: "save", actor: owner, expectedRevision: 0, set: { ...set, id: "empty", cards: [] } });
  await assert.rejects(service.run({ op: "publish", actor: owner, id: "empty", expectedRevision: 1 }), failure(400));
});
test("media normalization strips metadata, rejects disguised input and oversized files", async () => {
  const jpeg = await sharp({ create: { width: 32, height: 24, channels: 3, background: "#155ee5" } }).withMetadata({ exif: { IFD0: { Artist: "REMOVE THIS PRIVATE FIELD" } } }).jpeg().toBuffer();
  const result = await normalizeCatalogImage(jpeg, "image/jpeg");
  const meta = await sharp(result.image).metadata();
  assert.equal(meta.exif, undefined); assert.equal(meta.icc, undefined);
  assert.equal(result.animated, false);
  assert.equal((await sharp(result.poster).metadata()).format, "png");
  assert.equal((await normalizeCatalogImage(result.poster, "image/png")).mime, "image/png");
  await assert.rejects(normalizeCatalogImage(jpeg, "image/png"), failure(400));
  await assert.rejects(normalizeCatalogImage(Buffer.from("<svg/>"), "image/svg+xml"), failure(400));
  await assert.rejects(normalizeCatalogImage(Buffer.alloc(8 * 1024 * 1024 + 1), "image/png"), failure(413));
});
test("GIFs retain bounded online motion and get a single-frame PNG poster", async () => {
  const header = "47494638396101000100800000000000ffffff";
  const frame = "21f904000a0000002c0000000001000100000202440100";
  // Distinct black/white frames: libvips correctly collapses identical frames.
  const input = Buffer.from(header + frame + frame.replace("024401", "024c01") + "3b", "hex");
  const result = await normalizeCatalogImage(input, "image/gif");
  assert.equal(result.animated, true); assert.equal(result.mime, "image/webp");
  assert.equal((await sharp(result.image, { animated: true }).metadata()).pages, 2);
  assert.equal((await sharp(result.poster).metadata()).format, "png");
  assert.equal((await sharp(result.poster).metadata()).pages || 1, 1);
  await assert.rejects(normalizeCatalogImage(Buffer.from(header + frame.repeat(61) + "3b", "hex"), "image/gif"), failure(400));
});
test("bounded PDF uses chosen layout/orientation and static posters without a model", async () => {
  const set = builtinSets()[0], requests: string[] = [];
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).png().toBuffer();
  const output = await catalogPdf({ ...set, cards: set.cards.slice(0, 5) }, { layout: 4, orientation: "landscape", style: "cartoon" }, async url => { requests.push(url); return png; });
  const { PDFDocument } = await import("pdf-lib"), pdf = await PDFDocument.load(output);
  assert.equal(pdf.getPageCount(), 2); assert.ok(pdf.getPage(0).getWidth() > pdf.getPage(0).getHeight());
  assert.equal(requests.length, 5); assert.equal(requests[0], set.cards[0].variants.cartoon!.posterUrl);
  await assert.rejects(catalogPdf(set, { layout: 4, orientation: "portrait", style: "photo" }, async () => png), failure(400));
});
test("verified staff acceptance binds current account; revoked/changed email loses rights", async () => {
  let record: any = { email: "staff@example.invalid", user_id: null, permissions: { edit: true, publish: false, delete: false }, revoked: false };
  const pool: any = { query: async (sql: string, args: any[]) => {
    if (sql.trimStart().startsWith("CREATE")) return {};
    if (sql.startsWith("SELECT * FROM library_staff")) return { rows: record && !record.revoked && record.email === args[0] ? [record] : [] };
    if (sql.startsWith("UPDATE library_staff SET user_id")) {
      if (!record || record.revoked || record.email !== args[1] || (record.user_id && record.user_id !== args[0])) return { rowCount: 0 };
      record.user_id = args[0]; return { rowCount: 1 };
    }
    throw new Error("Unexpected fixture SQL");
  } };
  const accounts = new CatalogAccountStore(pool), user = { id: "account-1", email: record.email, emailVerified: true };
  assert.equal((await accounts.access(user)).pendingInvite, true);
  assert.equal((await accounts.access({ ...user, emailVerified: false })).permissions.edit, false);
  await accounts.accept(user);
  assert.equal((await accounts.access(user)).permissions.edit, true);
  assert.equal((await accounts.access({ ...user, id: "account-2" })).permissions.edit, false);
  record.revoked = true;
  assert.equal((await accounts.access(user)).permissions.edit, false);
  await assert.rejects(accounts.accept(user), failure(403));
  assert.equal((await accounts.access({ ...user, isOwner: true })).isOwner, true);
});
test("HTTP permissions protect staff grants, drafts, raw uploads and unsafe origins", async () => {
  const { service } = await fixture();
  let staffEnabled = true;
  const app = express(); app.set("trust proxy", 1);
  app.use((req: any, _res, next) => { req.session = req.get("x-test-user") ? { userId: req.get("x-test-user") } : {}; next(); });
  const accounts: any = {
    access: async (user: any) => ({ isOwner: user?.id === owner.id, pendingInvite: false, permissions: user?.id === owner.id ? owner : user?.id === editor.id && staffEnabled ? editor : { edit: false, publish: false, delete: false } }),
    staff: async () => [], jobs: async () => [], accept: async () => ({}),
  };
  registerManagedCatalog(app, { accounts, store: { rpc: (op, actor, args) => service.run({ ...args, op, actor }) }, user: async id => ({ id }), configured: () => true });
  const server = app.listen(0), address: any = server.address(), url = `http://127.0.0.1:${address.port}`;
  try {
    assert.equal((await fetch(`${url}/api/catalog/manage/sets`)).status, 401);
    assert.equal((await fetch(`${url}/api/owner/library/staff`, { headers: { "x-test-user": editor.id } })).status, 403);
    assert.equal((await fetch(`${url}/api/catalog/manage/sets`, { headers: { "x-test-user": editor.id } })).status, 200);
    assert.equal((await fetch(`${url}/api/catalog/manage/assets`, { method: "POST", headers: { "x-test-user": "stranger", "content-type": "image/png" }, body: "private" })).status, 403);
    assert.equal((await fetch(`${url}/api/catalog/manage/sets`, { method: "POST", headers: { "x-test-user": owner.id, origin: "https://evil.invalid", "content-type": "application/json" }, body: "{}" })).status, 403);
    staffEnabled = false;
    assert.equal((await fetch(`${url}/api/catalog/manage/sets`, { headers: { "x-test-user": editor.id } })).status, 403);
    // Registering these routes must not intercept other owner features.
    app.get("/api/owner/other-feature", (_req, res) => res.json({ ok: true }));
    assert.equal((await fetch(`${url}/api/owner/other-feature`)).status, 200);
  } finally { await new Promise<void>(r => server.close(() => r())); }
});
