import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { Express } from "express";

// Capture once during process startup, never per request. An old PM2 process
// must not claim a new revision after the files on disk have been replaced.
const release = (() => {
  if (process.env.NODE_ENV !== "production") return null;
  try {
    const manifest = JSON.parse(readFileSync(".release.json", "utf8"));
    const serverSha256 = createHash("sha256").update(readFileSync(__filename)).digest("hex");
    if (manifest.schema !== 1 || !/^[a-f0-9]{40}$/.test(manifest.revision) ||
        manifest.files?.["dist/index.cjs"] !== serverSha256) return null;
    const expectedWorker = manifest.files?.["dist/pdfExtractWorker.cjs"];
    const pdfWorkerSha256 = expectedWorker ? createHash("sha256").update(readFileSync("dist/pdfExtractWorker.cjs")).digest("hex") : undefined;
    if (expectedWorker && pdfWorkerSha256 !== expectedWorker) return null;
    const accuracyData: Record<string, string> = {};
    for (const file of ["server/accuracy/data/en.aff", "server/accuracy/data/en.dic", "server/accuracy/data/countries.geojson"]) {
      if (manifest.files[file]) {
        accuracyData[file] = createHash("sha256").update(readFileSync(file)).digest("hex");
        if (accuracyData[file] !== manifest.files[file]) return null;
      }
    }
    return Object.freeze({ schema: 1, revision: manifest.revision, serverSha256, ...(pdfWorkerSha256 ? { pdfWorkerSha256 } : {}), ...(Object.keys(accuracyData).length ? { accuracyData } : {}) });
  } catch {
    return null;
  }
})();

export function registerReleaseRoute(app: Express) {
  app.get("/api/release", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!release) return res.status(503).json({ error: "Release identity unavailable" });
    return res.json(release);
  });
}
