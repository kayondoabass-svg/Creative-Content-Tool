import type { Express, RequestHandler } from "express";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import rateLimit from "express-rate-limit";
import { FOUNDER_REVIEW_NOTICE, REVIEW_TYPES, type FounderReview, type ReviewAvailability, type ReviewType } from "../shared/founder-review";
import { worksheetPages } from "./worksheet-export";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";

const DAY = 86_400_000, MAX_BYTES = 24 * 1024 * 1024;
type Queryable = { query: (sql: string, args?: any[]) => Promise<any> };
type Ref = { contentId: number; userId: string; contentType: ReviewType };
type Header = { id: number; userId: string; type: string; createdAt: Date | string; bytes: number };
export interface ReviewPolicy {
  enabled: boolean;
  environment?: string;
  noticeVersion?: string;
  approvedAt?: string;
  assessmentReference?: string;
  testUserIds?: string[];
}
// This is an operational/legal gate, not an isOwner flag or an implied permission.
// No enabled configuration is shipped. Development approvals cannot enable production.
export async function readReviewPolicy(): Promise<ReviewPolicy> {
  try {
    const raw = await readFile("founder-review-policy.config.json", "utf8");
    if (raw.length > 8192) return { enabled: false };
    const p = JSON.parse(raw);
    const production = process.env.NODE_ENV === "production";
    if (p.enabled !== true || p.noticeVersion !== FOUNDER_REVIEW_NOTICE ||
      p.environment !== (production ? "production" : "development") ||
      typeof p.assessmentReference !== "string" || !p.assessmentReference.trim() ||
      !Number.isFinite(Date.parse(p.approvedAt)) || Date.parse(p.approvedAt) > Date.now() ||
      (!production && (!Array.isArray(p.testUserIds) || !p.testUserIds.length))) return { enabled: false };
    return p;
  } catch { return { enabled: false }; }
}
const policyAllows = (p: ReviewPolicy, userId: string) => p.enabled &&
  (!p.testUserIds || p.testUserIds.includes(userId));
const validId = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;
function routeId(raw: unknown): number {
  if (typeof raw !== "string" || !/^[1-9]\d{0,9}$/.test(raw) || !validId(Number(raw))) throw new ReviewError(400, "invalid_reference", "Invalid reference.");
  return Number(raw);
}
export function expenseReference(expense: any): Ref | null {
  if (!expense?.isAutomatic || !["gemini", "openai"].includes(expense.category) ||
    typeof expense.metadata !== "string" || expense.metadata.length > 100_000) return null;
  try {
    const m = JSON.parse(expense.metadata);
    if (!validId(m.contentId) || typeof m.userId !== "string" || !m.userId.trim() || m.userId.length > 200 ||
      !REVIEW_TYPES.includes(m.contentType)) return null;
    return { contentId: m.contentId, userId: m.userId, contentType: m.contentType };
  } catch { return null; }
}
export class ReviewStore {
  private ready?: Promise<void>;
  private cleanup?: ReturnType<typeof setInterval>;
  constructor(private readonly db: Queryable) {}
  prepare() {
    return this.ready ??= this.db.query(`
      CREATE TABLE IF NOT EXISTS founder_review_permissions (
        content_id integer PRIMARY KEY REFERENCES generated_content(id) ON DELETE CASCADE,
        user_id text NOT NULL, notice_version text NOT NULL,
        granted_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz
      );
      CREATE TABLE IF NOT EXISTS founder_review_audit (
        id bigserial PRIMARY KEY, actor_id text NOT NULL, expense_id integer NOT NULL,
        action text NOT NULL, outcome text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS founder_review_audit_created ON founder_review_audit(created_at);
    `).then(async () => {
      const prune = () => this.db.query("DELETE FROM founder_review_audit WHERE created_at < now()-interval '30 days'");
      await prune();
      this.cleanup ??= setInterval(() => { void prune().catch(() => console.error("Founder review audit cleanup failed.")); }, 3_600_000);
      this.cleanup.unref();
    }).catch(error => { this.ready = undefined; throw error; });
  }
  async expense(id: number) {
    return (await this.db.query('SELECT id,category,is_automatic AS "isAutomatic",metadata FROM expenses WHERE id=$1', [id])).rows[0];
  }
  async header(id: number): Promise<Header | undefined> {
    return (await this.db.query(`SELECT id,user_id AS "userId",type,created_at AT TIME ZONE 'UTC' AS "createdAt",
      octet_length(content) AS bytes FROM generated_content WHERE id=$1`, [id])).rows[0];
  }
  async permission(id: number, userId: string) {
    await this.prepare();
    return !!(await this.db.query(`SELECT 1 FROM founder_review_permissions WHERE content_id=$1 AND user_id=$2
      AND notice_version=$3 AND revoked_at IS NULL`, [id, userId, FOUNDER_REVIEW_NOTICE])).rowCount;
  }
  async setPermission(id: number, userId: string, allowed: boolean) {
    await this.prepare();
    // The SQL repeats ownership/retention; a concurrent deletion/expiry cannot grant access.
    if (allowed) {
      await this.db.query(`INSERT INTO founder_review_permissions(content_id,user_id,notice_version)
        SELECT id,user_id,$3 FROM generated_content WHERE id=$1 AND user_id=$2
          AND created_at > (now() AT TIME ZONE 'UTC') - interval '24 hours'
        ON CONFLICT(content_id) DO UPDATE SET user_id=EXCLUDED.user_id,notice_version=EXCLUDED.notice_version,
          granted_at=now(),revoked_at=NULL`, [id, userId, FOUNDER_REVIEW_NOTICE]);
    } else {
      await this.db.query("UPDATE founder_review_permissions SET revoked_at=now() WHERE content_id=$1 AND user_id=$2", [id, userId]);
    }
  }
  async read(ref: Ref) {
    await this.prepare();
    return (await this.db.query(`SELECT c.title,c.prompt,c.content FROM generated_content c
      JOIN founder_review_permissions p ON p.content_id=c.id AND p.user_id=c.user_id
      WHERE c.id=$1 AND c.user_id=$2 AND c.type=$3 AND p.notice_version=$4 AND p.revoked_at IS NULL
        AND c.created_at > (now() AT TIME ZONE 'UTC') - interval '24 hours'
        AND octet_length(c.content)<=$5`,
    [ref.contentId, ref.userId, ref.contentType, FOUNDER_REVIEW_NOTICE, MAX_BYTES])).rows[0];
  }
  async audit(actor: string, expenseId: number, action: string, outcome: string) {
    await this.prepare();
    await this.db.query("DELETE FROM founder_review_audit WHERE created_at < now()-interval '30 days'");
    await this.db.query("INSERT INTO founder_review_audit(actor_id,expense_id,action,outcome) VALUES($1,$2,$3,$4)",
      [actor, expenseId, action, outcome]);
  }
}
class ReviewError extends Error {
  constructor(readonly code: number, readonly status: string, message: string) { super(message); }
}
const messages: Record<ReviewAvailability["status"], string> = {
  available: "Available for authorised founder troubleshooting.",
  unsupported: "This expense is not a linked saved generation (for example an email or auxiliary charge).",
  invalid_reference: "The saved reference is missing or inconsistent. No content has been guessed.",
  expired_or_deleted: "The saved generation has expired after 24 hours or was deleted. The expense remains; no copy will be restored.",
  policy_blocked: "Human review is paused until the required notices and lawful-basis checks are recorded.",
  permission_required: "The creator has not permitted founder troubleshooting review of this result.",
  too_large: "This result exceeds the 24 MB private review limit. It has not been copied or regenerated.",
};
// Only explicit final-result data is exposed. Source originals are in a different
// table which this module never reads. This also defends against legacy embedded
// sources and executable/remote media. Recognizable credentials are redacted;
// arbitrary names/personal details in educational content still need human review.
const blockedKey = /^(?:__proto__|prototype|constructor|.*(?:password|secret|cookie|authorization|credential|privatekey|signature|jwt|accesstoken|refreshtoken|apikey|sessionid|exactlogosources|logobase64|logooriginal|logosource|logodata|sourcelogo|referenceimage|referencepdf|extractedtext|originalimage|attachment|sourcereference|sourceimages).*)$/i;
const normalized = (s: string) => s.replace(/[^a-z0-9]/gi, "").toLowerCase();
export function sanitizeReview(value: unknown): { value: any; warnings: string[] } {
  const warnings = new Set<string>();
  let nodes = 0;
  const cleanString = (s: string) => {
    const out = s.replace(/\b(?:sk-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{30,}|gh[pousr]_[A-Za-z0-9_]{25,})\b/g, "[credential redacted]")
      .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi, "Bearer [redacted]")
      .replace(/((?:api[_-]?key|access[_-]?token|password|secret|signature)=)[^&\s"<>]+/gi, "$1[redacted]");
    if (out !== s) warnings.add("Recognizable credentials were redacted. Inspect the downloaded diagnostic for other private material.");
    return out;
  };
  const visit = (v: any, key = "", depth = 0): any => {
    if (++nodes > 100_000 || depth > 30) throw new ReviewError(413, "too_large", "The saved structure exceeds safe review limits.");
    if (v === null || typeof v === "number" || typeof v === "boolean") return v;
    if (typeof v === "string") {
      const mediaKey = /^(?:image|images|imageurl|imagedata|imagepath|illustration|thumbnail|thumbnailurl|url|src|poster|posterurl|background|backgroundimage|backgroundurl|b64json|imagebase64|base64)$/i.test(normalized(key));
      // A relative path can look like base64. Verify raster magic bytes rather
      // than letting strings such as /api/private be loaded by an <img>.
      if (mediaKey && v && !(normalized(key) === "background" && /^(?:#[a-f0-9]{3,8}|[a-z]{3,20})$/i.test(v))) {
        const match = v.match(/^(?:data:image\/(?:png|jpeg|webp|gif);base64,)?([A-Za-z0-9+/=\r\n]+)$/i);
        const bytes = match ? Buffer.from(match[1].slice(0, 64).replace(/\s/g, ""), "base64") : Buffer.alloc(0);
        const mime = bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) ? "png"
          : bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) ? "jpeg"
          : /^GIF8[79]a/.test(bytes.toString("ascii", 0, 6)) ? "gif"
          : bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" ? "webp" : null;
        if (!mime) {
          warnings.add("An external or unsupported media reference was omitted; it was not fetched.");
          return "";
        }
        return /^(?:b64json|imagebase64|base64)$/i.test(normalized(key)) ? match![1] : `data:image/${mime};base64,${match![1]}`;
      }
      if (/^(?:javascript|vbscript):/i.test(v.trim()) || /^data:(?!image\/(?:png|jpeg|webp|gif);base64,)/i.test(v)) {
        warnings.add("Executable or unsupported embedded content was omitted."); return "";
      }
      return mediaKey ? v : cleanString(v);
    }
    if (Array.isArray(v)) return v.map(x => visit(x, key, depth + 1));
    if (typeof v === "object") {
      const result: Record<string, unknown> = Object.create(null);
      for (const [k, x] of Object.entries(v)) {
        const n = normalized(k);
        if (blockedKey.test(n) || ["logo", "logosource", "logodata", "original", "originals", "source", "sources", "backgrounds", "userid", "ownerid", "creatorid", "founderid", "accountid", "email", "headers", "session", "token"].includes(n)) {
          warnings.add("Private source material, account identifiers or credential fields were omitted."); continue;
        }
        result[k] = visit(x, k, depth + 1);
      }
      return result;
    }
    return undefined;
  };
  return { value: visit(value), warnings: [...warnings] };
}
export function registerFounderReview(app: Express, deps: {
  store: ReviewStore;
  user: (id: string) => Promise<any>;
  policy?: () => Promise<ReviewPolicy>;
  originalWorksheet?: { pdf: RequestHandler; jpeg: RequestHandler };
}) {
  const { store } = deps, policy = deps.policy || readReviewPolicy;
  const privateHeaders: RequestHandler = (_req, res, next) => {
    res.set({ "Cache-Control": "private, no-store, max-age=0", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" }); next();
  };
  const limit = rateLimit({ windowMs: 60_000, limit: 100, standardHeaders: true, legacyHeaders: false });
  const founder: RequestHandler = async (req: any, res, next) => {
    try {
      const id = req.session?.userId;
      if (!id) return void res.status(401).json({ error: "Sign in required." });
      const user = await deps.user(id);
      if (!user?.isOwner) return void res.status(403).json({ error: "Founder access required." });
      next();
    } catch { res.status(503).json({ error: "Private review is temporarily unavailable." }); }
  };
  const handle = (fn: (req: any, res: any) => Promise<unknown>): RequestHandler => async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
      if (res.headersSent) return;
      if (e instanceof ReviewError) res.status(e.code).json({ error: e.message, status: e.status });
      else res.status(503).json({ error: "Private review is temporarily unavailable. No content was changed." });
    }
  };
  async function resolve(expenseId: number) {
    const expense = await store.expense(expenseId);
    const ref = expenseReference(expense);
    let status: ReviewAvailability["status"] = "available";
    let header: Header | undefined;
    if (!expense) status = "invalid_reference";
    else if (!ref) status = expense.metadata && ["gemini", "openai"].includes(expense.category) ? "invalid_reference" : "unsupported";
    else {
      header = await store.header(ref.contentId);
      if (!header) status = "expired_or_deleted";
      else if (header.userId !== ref.userId || header.type !== ref.contentType) status = "invalid_reference";
      else if (!Number.isFinite(new Date(header.createdAt).getTime()) || new Date(header.createdAt).getTime() <= Date.now() - DAY) status = "expired_or_deleted";
      else if (Number(header.bytes) > MAX_BYTES) status = "too_large";
      else if (!policyAllows(await policy(), ref.userId)) status = "policy_blocked";
      else if (!await store.permission(ref.contentId, ref.userId)) status = "permission_required";
    }
    return { ref, header, expense, availability: { expenseId, status, type: ref?.contentType, message: messages[status] } satisfies ReviewAvailability };
  }
  async function snapshot(req: any): Promise<FounderReview> {
    const id = routeId(req.params.expenseId);
    const r = await resolve(id);
    if (r.availability.status !== "available" || !r.ref || !r.header) {
      await store.audit(req.session.userId, id, "blocked", r.availability.status);
      throw new ReviewError(r.availability.status === "expired_or_deleted" ? 410 : 409, r.availability.status, r.availability.message);
    }
    const data = await store.read(r.ref);
    if (!data) throw new ReviewError(410, "expired_or_deleted", "This review permission or result is no longer available.");
    let parsed: unknown;
    try { parsed = JSON.parse(data.content); } catch { parsed = data.content; }
    const safe = sanitizeReview({ title: data.title, prompt: data.prompt, output: parsed });
    const content = typeof safe.value.output === "string" ? safe.value.output : JSON.stringify(safe.value.output);
    let metadata: any = {};
    try { metadata = JSON.parse(r.expense.metadata); } catch { /* Already validated reference. */ }
    const recordedOptions = sanitizeReview(Object.fromEntries(
      ["slideCount", "videoOptions", "requestOptions"].filter(k => metadata[k] !== undefined).map(k => [k, metadata[k]])
    )).value;
    const hashInput = JSON.stringify({ title: safe.value.title, prompt: safe.value.prompt, content, recordedOptions, createdAt: r.header.createdAt });
    const output = safe.value.output;
    const recordedWarnings = [output?.referenceWarnings, output?.accuracyWarnings, output?.diagnosticWarnings, output?.accuracyReport?.spelling?.warnings]
      .flatMap(v => Array.isArray(v) ? v : []).filter((v): v is string => typeof v === "string").slice(0, 40).map(v => v.slice(0, 2000));
    const result: FounderReview = {
      expenseId: id, type: r.ref.contentType, title: safe.value.title, prompt: safe.value.prompt, content,
      contentHash: createHash("sha256").update(hashInput).digest("hex"),
      createdAt: new Date(r.header.createdAt).toISOString(), expiresAt: new Date(new Date(r.header.createdAt).getTime() + DAY).toISOString(),
      warnings: [...safe.warnings, ...recordedWarnings], recordedOptions, noticeVersion: FOUNDER_REVIEW_NOTICE,
    };
    if (req.body?.contentHash !== undefined && req.body.contentHash !== result.contentHash)
      throw new ReviewError(409, "changed", "The saved result changed. Close and reopen it before downloading.");
    return result;
  }
  const base = "/api/owner/expenses/:expenseId/generation";
  app.use("/api/owner/expense-generation-availability", privateHeaders, limit);
  app.use(base, privateHeaders, limit);
  app.post("/api/owner/expense-generation-availability", founder, handle(async (req, res) => {
    const ids = req.body?.expenseIds;
    if (!Array.isArray(ids) || ids.length > 200 || !ids.every(validId)) throw new ReviewError(400, "invalid_reference", "Send up to 200 expense IDs.");
    const items = [];
    // Bounded sequential queries avoid exhausting the shared database pool.
    for (const id of [...new Set<number>(ids)]) items.push((await resolve(id)).availability);
    res.json({ items });
  }));
  app.get(base, founder, handle(async (req, res) => {
    const data = await snapshot(req);
    await store.audit(req.session.userId, data.expenseId, "view", "available");
    res.json(data);
  }));
  const formats = new Set(["png", "jpeg", "jpg", "pdf", "txt", "text", "pptx", "copy", "image", "download", "mindmap"]);
  app.post(`${base}/authorize-download`, founder, handle(async (req, res) => {
    if (!/^[a-f0-9]{64}$/.test(req.body?.contentHash || "") || !formats.has(req.body?.format))
      throw new ReviewError(400, "invalid_reference", "A current snapshot and supported download format are required.");
    const data = await snapshot(req);
    await store.audit(req.session.userId, data.expenseId, "download", "available");
    res.json({ authorized: true });
  }));
  app.post(`${base}/diagnostic`, founder, handle(async (req, res) => {
    if (!/^[a-f0-9]{64}$/.test(req.body?.contentHash || "")) throw new ReviewError(400, "invalid_reference", "A current snapshot is required.");
    const data = await snapshot(req);
    const { expenseId, contentHash, content, ...safe } = data;
    let output: unknown;
    try { output = JSON.parse(content); } catch { output = content; }
    await store.audit(req.session.userId, expenseId, "diagnostic", "available");
    res.attachment(`brightboard-${data.type}-diagnostic.json`).json({
      schemaVersion: 1, product: "BrightBoard", ...safe, output,
      notice: "Inspect and redact private material before uploading this file elsewhere. Automatic redaction does not identify all personal information.",
    });
  }));
  app.post(`${base}/worksheet`, founder, handle(async (req, res) => {
    if (!["pdf", "jpeg"].includes(req.body?.format) || !/^[a-f0-9]{64}$/.test(req.body?.contentHash || ""))
      throw new ReviewError(400, "invalid_reference", "A current snapshot and PDF or JPEG format are required.");
    const data = await snapshot(req);
    if (data.type !== "worksheet") throw new ReviewError(400, "unsupported", "This result is not a worksheet.");
    const format = req.body.format, parsed = JSON.parse(data.content), pages = worksheetPages(parsed);
    if (pages.length > 25) throw new ReviewError(413, "too_large", "Worksheet export is limited to 25 pages.");
    const deliver = async (output: unknown) => {
      // Rendering may outlive consent, role or retention. Check them again before returning bytes.
      const currentUser = await deps.user(req.session.userId);
      if (!currentUser?.isOwner) throw new ReviewError(403, "denied", "Founder access required.");
      await snapshot(req);
      if (JSON.stringify(output).length > 40 * 1024 * 1024) throw new ReviewError(413, "too_large", "The exported file exceeds safe review limits.");
      await store.audit(req.session.userId, data.expenseId, "download", "available");
      res.json(output);
    };
    if (req.body.originalLayout === true && deps.originalWorksheet) {
      if (!["mixed", "fillBlank", "pictureGrid", "multipleChoice", "matching", "trueOrFalse", "writing"].includes(parsed.layout || "mixed"))
        throw new ReviewError(400, "unsupported", "Use the Unicode worksheet export for this layout.");
      let status = 200, output: unknown;
      const capture = { status(n: number) { status = n; return capture; }, json(v: unknown) { output = v; return capture; } };
      await (deps.originalWorksheet[format as "pdf" | "jpeg"] as any)({ body: { content: data.content } }, capture);
      if (status !== 200 || output === undefined) throw new ReviewError(422, "unsupported", "The original worksheet renderer could not export this result. Try the Unicode export.");
      await deliver(output); return;
    }
    if (format === "jpeg") {
      const files = [];
      for (const [i, page] of pages.entries()) files.push({
        file: `data:image/jpeg;base64,${(await sharp(Buffer.from(page), { limitInputPixels: 20_000_000 }).jpeg({ quality: 95 }).toBuffer()).toString("base64")}`,
        fileName: `worksheet-${i + 1}.jpg`,
      });
      await deliver({ files }); return;
    }
    const pdf = await PDFDocument.create();
    for (const page of pages) {
      const image = await pdf.embedPng(await sharp(Buffer.from(page), { limitInputPixels: 20_000_000 }).png().toBuffer());
      pdf.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
    }
    await deliver({ file: `data:application/pdf;base64,${Buffer.from(await pdf.save()).toString("base64")}`, fileName: "worksheet.pdf" });
  }));
  const permissionBase = "/api/founder-review-permissions/:contentId";
  app.use("/api/founder-review-permissions", privateHeaders, limit);
  const creator = async (req: any) => {
    const userId = req.session?.userId;
    if (!userId || !await deps.user(userId)) throw new ReviewError(401, "denied", "Sign in required.");
    const id = routeId(req.params.contentId), header = await store.header(id);
    if (!header || header.userId !== userId || new Date(header.createdAt).getTime() <= Date.now() - DAY)
      throw new ReviewError(404, "expired_or_deleted", "This creation is unavailable.");
    return { id, userId, header };
  };
  async function permissionResponse(id: number, userId: string, header: Header) {
    const enabled = policyAllows(await policy(), userId);
    return { allowed: await store.permission(id, userId), enabled, message: enabled ?
      "Permission is optional, applies only to this result and can be withdrawn." : messages.policy_blocked,
    noticeVersion: FOUNDER_REVIEW_NOTICE, expiresAt: new Date(new Date(header.createdAt).getTime() + DAY).toISOString() };
  }
  app.get(permissionBase, handle(async (req, res) => {
    const { id, userId, header } = await creator(req);
    res.json(await permissionResponse(id, userId, header));
  }));
  app.put(permissionBase, handle(async (req, res) => {
    const { id, userId, header } = await creator(req);
    if (typeof req.body?.allowed !== "boolean") throw new ReviewError(400, "invalid_reference", "Choose whether to allow review.");
    if (req.body.allowed && (req.body.noticeVersion !== FOUNDER_REVIEW_NOTICE || req.body.acknowledgeAuthority !== true))
      throw new ReviewError(400, "permission_required", "Read and explicitly accept the current review notice and confirm your authority first.");
    if (req.body.allowed && !policyAllows(await policy(), userId)) throw new ReviewError(409, "policy_blocked", messages.policy_blocked);
    await store.setPermission(id, userId, req.body.allowed);
    res.json(await permissionResponse(id, userId, header));
  }));
}
