import express, { type Express } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { builtinSets, catalogId, setSchema, type CatalogPermissions } from "../shared/managed-flashcards";
import { publicFlashcard } from "../shared/flashcard-catalog";
import { CatalogAccountStore, permissionSchema, jobSchema, type LibraryUser } from "./catalog-account-store";
import { CatalogFailure, CatalogStore, catalogStorageURL, type CatalogActor } from "./catalog-store";
import { normalizeCatalogImage } from "./catalog-media";
import { catalogPdf } from "./catalog-pdf";

type Accounts = Pick<CatalogAccountStore, "access" | "accept" | "staff" | "invite" | "updateStaff" | "jobs" | "saveJob" | "deleteJob"> & Partial<Pick<CatalogAccountStore, "actorLabels">>;
type Dependencies = { accounts: Accounts; store: Pick<CatalogStore, "rpc">; user: (id: string) => Promise<LibraryUser | null | undefined>; configured?: () => boolean };
const json = express.json({ limit: "400kb" });
export function registerManagedCatalog(app: Express, deps: Dependencies) {
  const configured = deps.configured || (() => !!catalogStorageURL());
  const handle = (fn: (req: any, res: any) => Promise<any>) => (req: any, res: any, next: any) => Promise.resolve(fn(req, res)).catch(next);
  const router = express.Router();
  router.use((_req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); });
  const current = async (req: any) => req.session?.userId ? deps.user(req.session.userId) : undefined;
  const guard = (permission: keyof CatalogPermissions | "owner") => (req: any, res: any, next: any) => {
    Promise.resolve().then(async () => {
      const user = await current(req);
      if (!user) throw new CatalogFailure(401, "Sign in to manage the library.");
      const access = await deps.accounts.access(user);
      if (permission === "owner" ? !access.isOwner : !access.permissions[permission]) throw new CatalogFailure(403, "You do not have permission for this library action.");
      res.locals.catalogActor = { id: user.id, owner: access.isOwner, ...access.permissions };
    }).then(() => next(), next);
  };
  const sameOrigin = (req: any, _res: any, next: any) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const origin = req.get("Origin");
      if ((origin && origin !== `${req.protocol}://${req.get("host")}`) || req.get("Sec-Fetch-Site") === "cross-site") return next(new CatalogFailure(403, "Use BrightBoard directly for this action."));
    }
    next();
  };
  router.use(sameOrigin);
  router.get("/access", handle(async (req, res) => res.json({ ...await deps.accounts.access(await current(req)), storageReady: configured() })));
  router.post("/invitations/accept", json, handle(async (req, res) => {
    const user = await current(req);
    if (!user) throw new CatalogFailure(401, "Sign in to accept your invitation.");
    res.json({ ...await deps.accounts.accept(user), storageReady: configured() });
  }));
  router.get("/sets", handle(async (_req, res) => {
    if (!configured()) return res.json({ sets: builtinSets(), managed: false });
    res.json({ ...await deps.store.rpc("list", null), managed: true });
  }));
  router.get("/assets/:id/:part", handle(async (req, res) => {
    if (!/^[a-f0-9]{64}$/.test(req.params.id) || !["image", "poster"].includes(req.params.part)) throw new CatalogFailure(404, "Image not found.");
    const user = await current(req), access = await deps.accounts.access(user);
    const actor = user && access.permissions.edit ? { id: user.id, owner: access.isOwner, ...access.permissions } : null;
    const asset = await deps.store.rpc("asset", actor, { id: req.params.id, part: req.params.part });
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.type(asset.mime).send(Buffer.from(asset.data, "base64"));
  }));
  router.get("/manage/sets", guard("edit"), handle(async (_req, res) => res.json(await deps.store.rpc("list", res.locals.catalogActor, { manage: true }))));
  router.post("/manage/seed", guard("owner"), json, handle(async (_req, res) => res.json(await deps.store.rpc("seed", res.locals.catalogActor, { sets: builtinSets() }))));
  router.post("/manage/sets", guard("edit"), json, handle(async (req, res) => {
    const set = setSchema.parse(req.body?.set);
    res.status(201).json(await deps.store.rpc("save", res.locals.catalogActor, { set, expectedRevision: 0 }));
  }));
  router.put("/manage/sets/:id", guard("edit"), json, handle(async (req, res) => {
    const set = setSchema.parse(req.body?.set);
    if (set.id !== req.params.id) throw new CatalogFailure(400, "Set ID cannot change.");
    res.json(await deps.store.rpc("save", res.locals.catalogActor, { set, expectedRevision: z.number().int().positive().parse(req.body.expectedRevision) }));
  }));
  for (const op of ["publish", "unpublish", "archive", "restore"] as const) {
    router.post(`/manage/sets/:id/${op}`, guard(op === "publish" || op === "unpublish" ? "publish" : "delete"), json, handle(async (req, res) =>
      res.json(await deps.store.rpc(op, res.locals.catalogActor, { id: catalogId.parse(req.params.id), expectedRevision: z.number().int().positive().parse(req.body?.expectedRevision) }))));
  }
  router.delete("/manage/sets/:id", guard("delete"), json, handle(async (req, res) => {
    await deps.store.rpc("remove", res.locals.catalogActor, { id: catalogId.parse(req.params.id), expectedRevision: req.body?.expectedRevision, confirmation: req.body?.confirmation });
    res.status(204).end();
  }));
  let imageBusy = false;
  router.post("/manage/assets", guard("edit"), rateLimit({ windowMs: 60000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false }),
    express.raw({ type: () => true, limit: "8mb" }), handle(async (req, res) => {
      if (imageBusy) throw new CatalogFailure(429, "Another image is being processed. Retry shortly.");
      imageBusy = true;
      try {
        if (!Buffer.isBuffer(req.body)) throw new CatalogFailure(400, "Upload the image file directly.");
        const value = await normalizeCatalogImage(req.body, req.get("content-type")?.split(";")[0] || "");
        res.json(await deps.store.rpc("upload", res.locals.catalogActor, { ...value, image: value.image.toString("base64"), poster: value.poster.toString("base64") }));
      } finally { imageBusy = false; }
    }));
  const pdfLimit = rateLimit({ windowMs: 60000, limit: 8, standardHeaders: "draft-8", legacyHeaders: false });
  let pdfBusy = false;
  router.post("/pdf", pdfLimit, json, handle(async (req, res) => {
    const options = z.object({ setId: catalogId, layout: z.union([z.literal(1), z.literal(2), z.literal(4)]), orientation: z.enum(["portrait", "landscape"]), style: z.enum(["cartoon", "photo"]) }).strict().parse(req.body);
    if (pdfBusy) throw new CatalogFailure(429, "A PDF is being prepared. Retry shortly.");
    pdfBusy = true;
    try {
      const set = configured() ? await deps.store.rpc("get", null, { id: options.setId }) : builtinSets().find(s => s.id === options.setId);
      if (!set) throw new CatalogFailure(404, "Flashcard set not found.");
      const output = await catalogPdf(set, options, async url => {
        const legacy = /^\/flashcard-images\/([a-z]+)\/([a-z]+)\.png$/.exec(url);
        if (legacy && publicFlashcard(legacy[1], legacy[2])) return readFile(resolve("public/flashcard-images", legacy[1], `${legacy[2]}.png`));
        const managed = /^\/api\/catalog\/assets\/([a-f0-9]{64})\/(image|poster)$/.exec(url);
        if (!managed) throw new CatalogFailure(400, "Invalid library image.");
        const data = await deps.store.rpc("asset", null, { id: managed[1], part: managed[2] });
        return Buffer.from(data.data, "base64");
      });
      res.attachment(`BrightBoard-${set.id}-${options.style}.pdf`).type("application/pdf").send(output);
    } finally { pdfBusy = false; }
  }));
  const owner = express.Router();
  owner.use(["/library/staff", "/library/activity", "/jobs"], sameOrigin, guard("owner"), json);
  owner.get("/library/staff", handle(async (_req, res) => res.json({ staff: await deps.accounts.staff() })));
  owner.post("/library/staff", handle(async (req, res) => {
    const value = z.object({ email: z.string().trim().email().max(320).transform(s => s.toLowerCase()), permissions: permissionSchema }).strict().parse(req.body);
    res.status(201).json({ invitation: await deps.accounts.invite(res.locals.catalogActor.id, value.email, value.permissions), acceptPath: "/library/manage" });
  }));
  owner.put("/library/staff/:id", handle(async (req, res) => {
    await deps.accounts.updateStaff(res.locals.catalogActor.id, z.string().uuid().parse(req.params.id), permissionSchema.parse(req.body?.permissions)); res.status(204).end();
  }));
  owner.delete("/library/staff/:id", handle(async (req, res) => {
    await deps.accounts.updateStaff(res.locals.catalogActor.id, z.string().uuid().parse(req.params.id)); res.status(204).end();
  }));
  owner.get("/library/activity", handle(async (_req, res) => {
    const result = await deps.store.rpc("activity", res.locals.catalogActor);
    const labels = await deps.accounts.actorLabels?.(result.activity.map((item: any) => item.actorId)) || {};
    res.json({ activity: result.activity.map((item: any) => ({ ...item, actorLabel: labels[item.actorId] || item.actorId })) });
  }));
  owner.get("/jobs", handle(async (_req, res) => res.json({ jobs: await deps.accounts.jobs(true) })));
  owner.post("/jobs", handle(async (req, res) => res.status(201).json(await deps.accounts.saveJob(randomUUID(), jobSchema.parse(req.body), true))));
  owner.put("/jobs/:id", handle(async (req, res) => res.json(await deps.accounts.saveJob(z.string().uuid().parse(req.params.id), jobSchema.parse(req.body)))));
  owner.delete("/jobs/:id", handle(async (req, res) => {
    const id = z.string().uuid().parse(req.params.id);
    if (req.body?.confirmation !== id) throw new CatalogFailure(400, "Confirm the job ID to delete this vacancy.");
    await deps.accounts.deleteJob(id); res.status(204).end();
  }));
  const errors = (error: any, _req: any, res: any, _next: any) => {
    if (error?.name === "ZodError") return res.status(400).json({ error: error.issues?.[0]?.message || "Invalid library data." });
    if (error?.type === "entity.too.large") return res.status(413).json({ error: "Upload limit exceeded (8 MB/image or 400 KB catalog data)." });
    if (error instanceof SyntaxError) return res.status(400).json({ error: "Invalid request JSON." });
    res.status([400,401,403,404,409,413,429,503].includes(error?.status) ? error.status : 503).json({ error: error instanceof CatalogFailure || error?.status ? error.message : "Library service unavailable. Your saved content is unchanged." });
  };
  router.use(errors); owner.use(errors);
  app.use("/api/catalog", router);
  // Do not replace other /api/owner routes.
  app.use("/api/owner", owner);
  app.get("/api/jobs", handle(async (_req, res) => res.json({ jobs: await deps.accounts.jobs() })), errors);
}
