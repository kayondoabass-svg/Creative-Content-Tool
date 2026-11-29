import { setSchema, setImages, type FlashcardSet } from "../../shared/managed-flashcards";

type Statement = { bind(...args: any[]): Statement; first<T = any>(): Promise<T | null>; all<T = any>(): Promise<{ results: T[] }>; run(): Promise<any> };
export type CatalogEnv = {
  DB: { prepare(sql: string): Statement; batch(statements: Statement[]): Promise<any[]> };
  FILES: { put(key: string, value: Uint8Array, options?: any): Promise<any>; get(key: string): Promise<any>; delete(key: string | string[]): Promise<void> };
  TRUSTED_KEYS: string;
};
type Actor = { id: string; edit: boolean; publish: boolean; delete: boolean; owner: boolean };
export class CatalogError extends Error { constructor(public status: number, message: string) { super(message); } }
const b64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const to64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 16384) s += String.fromCharCode(...b.subarray(i, i + 16384)); return btoa(s); };
const now = () => new Date().toISOString();
const hexHash = async (data: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource)), b => b.toString(16).padStart(2, "0")).join("");
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

export async function authenticateCatalog(request: Request, env: CatalogEnv) {
  const timestamp = request.headers.get("x-bb-time") || "", nonce = request.headers.get("x-bb-nonce") || "";
  if (!/^\d{13}$/.test(timestamp) || Math.abs(Date.now() - Number(timestamp)) > 60000 || !/^[a-f0-9-]{36}$/i.test(nonce)) throw new CatalogError(401, "Storage authentication required.");
  const limit = 15 * 1024 * 1024;
  if (Number(request.headers.get("content-length") || 0) > limit) throw new CatalogError(413, "Catalog request too large.");
  const chunks: Uint8Array[] = [];
  let length = 0;
  const reader = request.body?.getReader();
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) { await reader.cancel(); throw new CatalogError(413, "Catalog request too large."); }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) { bytes.set(chunk, position); position += chunk.length; }
  const raw = new TextDecoder().decode(bytes);
  let valid = false;
  for (const encoded of JSON.parse(env.TRUSTED_KEYS || "[]")) {
    try {
      const key = await crypto.subtle.importKey("spki", b64(encoded) as BufferSource, { name: "Ed25519" }, false, ["verify"]);
      if (await crypto.subtle.verify("Ed25519", key, b64(request.headers.get("x-bb-signature") || "") as BufferSource, new TextEncoder().encode(`POST\n/rpc\n${timestamp}\n${nonce}\n${raw}`))) { valid = true; break; }
    } catch {}
  }
  if (!valid) throw new CatalogError(401, "Storage authentication failed.");
  const payload = JSON.parse(raw);
  if (!["list", "get", "asset", "health"].includes(payload.op)) {
    await env.DB.prepare("DELETE FROM catalog_nonces WHERE expires_at < ?").bind(Date.now()).run();
    try { await env.DB.prepare("INSERT INTO catalog_nonces VALUES(?,?)").bind(nonce, Date.now() + 120000).run(); }
    catch { throw new CatalogError(409, "Storage request already received."); }
  }
  return payload;
}

export class CatalogService {
  constructor(private env: CatalogEnv) {}
  q(sql: string, ...args: any[]) { return this.env.DB.prepare(sql).bind(...args); }
  require(actor: Actor | null, permission: keyof Actor) {
    if (!actor?.id || actor[permission] !== true) throw new CatalogError(403, "This library permission is required.");
  }
  view(row: any) { return { ...JSON.parse(row.draft), revision: row.revision, published: !!row.published, archived: !!row.archived, updatedBy: row.updated_by, updatedAt: row.updated_at }; }
  audit(actor: Actor, action: string, id?: string) { return this.q("INSERT INTO catalog_audit(actor_id,action,set_id,created_at) VALUES(?,?,?,?)", actor.id, action, id || null, now()); }
  async row(id: string) {
    const row = await this.q("SELECT * FROM catalog_sets WHERE id=?", id).first();
    if (!row) throw new CatalogError(404, "Flashcard set not found.");
    return row;
  }
  async validateAssets(set: FlashcardSet) {
    for (const url of setImages(set)) {
      const match = /^\/api\/catalog\/assets\/([a-f0-9]{64})\//.exec(url);
      if (match && !await this.q("SELECT id FROM catalog_assets WHERE id=?", match[1]).first()) throw new CatalogError(400, "A library upload is missing. Upload it again before saving.");
    }
  }
  async run(payload: any): Promise<any> {
    const { op, actor } = payload as { op: string; actor: Actor | null };
    if (op === "health") {
      await this.q("SELECT count(*) AS n FROM catalog_sets").first();
      return { ok: true, storage: "D1/R2" };
    }
    if (op === "list") {
      if (payload.manage) this.require(actor, "edit");
      const { results } = await this.q("SELECT * FROM catalog_sets ORDER BY id").all();
      const sets = payload.manage ? results.map(row => this.view(row)) : results.filter(row => row.published && !row.archived).map(row => JSON.parse(row.published));
      return { sets: sets.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.id.localeCompare(b.id)) };
    }
    if (op === "get") {
      const row = await this.row(payload.id);
      if (payload.manage) { this.require(actor, "edit"); return this.view(row); }
      if (!row.published || row.archived) throw new CatalogError(404, "Flashcard set is not published.");
      return JSON.parse(row.published);
    }
    if (op === "asset") {
      const asset = await this.q("SELECT * FROM catalog_assets WHERE id=?", payload.id).first();
      if (!asset) throw new CatalogError(404, "Image not found.");
      if (!actor?.edit) {
        // Never serve an unpublished upload simply because its content hash is known.
        const { results } = await this.q("SELECT published FROM catalog_sets WHERE published IS NOT NULL AND archived=0").all();
        const permitted = results.some(row => setImages(JSON.parse(row.published)).some(url => url === `/api/catalog/assets/${payload.id}/${payload.part}`));
        if (!permitted) throw new CatalogError(404, "Image is not published.");
      }
      const object = await this.env.FILES.get(`media/${payload.id}/${payload.part}`);
      if (!object) throw new CatalogError(404, "Image unavailable.");
      const data = new Uint8Array(await object.arrayBuffer());
      return { data: to64(data), mime: payload.part === "poster" ? "image/png" : asset.mime };
    }
    if (op === "activity") {
      this.require(actor, "owner");
      const { results } = await this.q("SELECT id,actor_id AS actorId,action,set_id AS setId,created_at AS createdAt FROM catalog_audit ORDER BY id DESC LIMIT 100").all();
      return { activity: results };
    }
    this.require(actor, "edit");
    if (op === "probe") {
      this.require(actor, "owner");
      const key = `health/${crypto.randomUUID()}`, data = new TextEncoder().encode("BrightBoard catalog round trip");
      try {
        await this.env.FILES.put(key, data);
        const stored = await this.env.FILES.get(key);
        if (!stored || await hexHash(new Uint8Array(await stored.arrayBuffer())) !== await hexHash(data)) throw new Error("Round trip failed");
      } finally { await this.env.FILES.delete(key); }
      return { ok: true, uploadedReadDeleted: true };
    }
    if (op === "upload") {
      const image = b64(payload.image), poster = b64(payload.poster);
      if (image.length > 8 * 1024 * 1024 || poster.length > 8 * 1024 * 1024 || !["image/png", "image/webp"].includes(payload.mime) || !/^[a-f0-9]{64}$/.test(payload.id)) throw new CatalogError(400, "Invalid normalized image.");
      if (await hexHash(image) !== payload.id) throw new CatalogError(400, "Image integrity check failed.");
      const previous = await this.q("SELECT * FROM catalog_assets WHERE id=?", payload.id).first();
      if (!previous) {
        await this.env.FILES.put(`media/${payload.id}/image`, image, { httpMetadata: { contentType: payload.mime } });
        try {
          await this.env.FILES.put(`media/${payload.id}/poster`, poster, { httpMetadata: { contentType: "image/png" } });
          await this.env.DB.batch([
            this.q("INSERT OR IGNORE INTO catalog_assets VALUES(?,?,?,?,?,?)", payload.id, payload.mime, payload.animated ? 1 : 0, image.length, actor!.id, now()),
            this.audit(actor!, "upload", payload.id),
          ]);
        } catch (e) {
          // Content-addressed keys may also be used by a concurrent successful upload.
          // Do not delete them on an ambiguous metadata failure.
          throw e;
        }
      }
      return { id: payload.id, imageUrl: `/api/catalog/assets/${payload.id}/image`, posterUrl: `/api/catalog/assets/${payload.id}/poster`, animated: previous ? !!previous.animated : !!payload.animated, bytes: image.length, duplicate: !!previous };
    }
    if (op === "seed") {
      this.require(actor, "owner");
      const sets = payload.sets.map((set: unknown) => setSchema.parse(set)) as FlashcardSet[];
      for (const set of sets) await this.validateAssets(set);
      for (const set of sets) await this.env.DB.batch([
        this.q("INSERT OR IGNORE INTO catalog_sets SELECT ?,?,?,1,0,?,? WHERE NOT EXISTS(SELECT 1 FROM catalog_deleted WHERE id=?)", set.id, JSON.stringify(set), JSON.stringify(set), actor!.id, now(), set.id),
        this.q("INSERT OR IGNORE INTO catalog_revisions SELECT ?,1,?,?,?,? WHERE EXISTS(SELECT 1 FROM catalog_sets WHERE id=?)", set.id, JSON.stringify(set), actor!.id, "seed", now(), set.id),
      ]);
      return { ok: true };
    }
    if (op === "save") {
      const set = setSchema.parse(payload.set);
      await this.validateAssets(set);
      const previous = await this.q("SELECT * FROM catalog_sets WHERE id=?", set.id).first();
      if (!previous) {
        if (await this.q("SELECT id FROM catalog_deleted WHERE id=?", set.id).first()) throw new CatalogError(409, "This ID was permanently removed. Create a new set instead.");
        if (payload.expectedRevision !== 0) throw new CatalogError(409, "This set changed. Reload before saving.");
        try { await this.env.DB.batch([this.q("INSERT INTO catalog_sets VALUES(?,?,NULL,1,0,?,?)", set.id, JSON.stringify(set), actor!.id, now()),
          this.q("INSERT INTO catalog_revisions VALUES(?,1,?,?,?,?)", set.id, JSON.stringify(set), actor!.id, "create", now()), this.audit(actor!, "create", set.id)]); }
        catch { throw new CatalogError(409, "This set already exists. Reload the library."); }
      } else {
        if (previous.archived) throw new CatalogError(409, "Restore this set before editing.");
        await this.mutate(set.id, payload.expectedRevision, actor!, "save", "draft=?", [JSON.stringify(set)]);
      }
      return this.view(await this.row(set.id));
    }
    if (["publish", "unpublish", "archive", "restore", "remove"].includes(op)) {
      this.require(actor, ["archive", "restore", "remove"].includes(op) ? "delete" : "publish");
      const row = await this.row(payload.id);
      if (op === "publish") {
        const set = setSchema.parse(JSON.parse(row.draft));
        if (!set.cards.length || set.cards.some(c => !c.variants.cartoon && !c.variants.photo)) throw new CatalogError(400, "Each card needs an image before publication.");
        if (row.archived) throw new CatalogError(409, "Restore this set before publishing.");
      }
      if (op === "remove") {
        if (payload.confirmation !== payload.id || !row.archived) throw new CatalogError(400, "Archive first, then confirm the set ID to permanently remove it.");
        try {
          await this.env.DB.batch([this.guard(payload.id, payload.expectedRevision), this.q("DELETE FROM catalog_sets WHERE id=?", payload.id), this.q("DELETE FROM catalog_revisions WHERE set_id=?", payload.id),
            this.q("INSERT INTO catalog_deleted VALUES(?,?)", payload.id, now()), this.audit(actor!, "remove", payload.id)]);
        } catch { throw new CatalogError(409, "This set changed. Reload before removing it."); }
        return { ok: true };
      }
      await this.mutate(payload.id, payload.expectedRevision, actor!, op,
        op === "publish" ? "published=draft" : op === "unpublish" ? "published=NULL" : op === "archive" ? "archived=1" : "archived=0,published=NULL", []);
      return this.view(await this.row(payload.id));
    }
    throw new CatalogError(400, "Unknown catalog operation.");
  }
  guard(id: string, revision: number) {
    if (!Number.isSafeInteger(revision) || revision < 1) throw new CatalogError(400, "A saved revision is required.");
    return this.q("INSERT OR REPLACE INTO catalog_guard(id,flag) SELECT 1,CASE WHEN EXISTS(SELECT 1 FROM catalog_sets WHERE id=? AND revision=?) THEN 1 ELSE NULL END", id, revision);
  }
  async mutate(id: string, revision: number, actor: Actor, action: string, update: string, params: any[]) {
    try {
      await this.env.DB.batch([this.guard(id, revision), this.q(`UPDATE catalog_sets SET ${update},revision=revision+1,updated_by=?,updated_at=? WHERE id=?`, ...params, actor.id, now(), id),
        this.q("INSERT INTO catalog_revisions SELECT id,revision,draft,?,?,? FROM catalog_sets WHERE id=?", actor.id, action, now(), id), this.audit(actor, action, id)]);
    } catch { throw new CatalogError(409, "This set changed in another tab. Reload and compare; nothing was overwritten."); }
  }
}
export default {
  async fetch(request: Request, env: CatalogEnv) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/rpc") return json({ error: "Not found." }, 404);
    try { return json(await new CatalogService(env).run(await authenticateCatalog(request, env))); }
    catch (e: any) { return json({ error: e instanceof CatalogError ? e.message : e?.name === "ZodError" ? "Invalid flashcard data." : "Catalog storage unavailable." }, e instanceof CatalogError ? e.status : e?.name === "ZodError" ? 400 : 503); }
  },
};
