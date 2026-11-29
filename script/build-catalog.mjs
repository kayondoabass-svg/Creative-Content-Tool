import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
export async function buildCatalog() {
  await mkdir("dist", { recursive: true });
  await build({ entryPoints: ["cloudflare/catalog/worker.ts"], bundle: true, format: "esm", platform: "browser", target: "es2022", outfile: "dist/catalog-worker.mjs" });
  await build({ entryPoints: ["scripts/deploy-catalog-storage.ts"], bundle: true, format: "esm", platform: "node", target: "node22", outfile: "dist/catalog-deploy.mjs" });
  await writeFile("dist/catalog-schema.json", JSON.stringify({ sql: await readFile("cloudflare/catalog/schema.sql", "utf8") }));
}
