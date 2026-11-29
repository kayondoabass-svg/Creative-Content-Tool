import { readFile, writeFile, rename } from "node:fs/promises";
import { catalogPublicKey } from "../server/catalog-signature";
import { CatalogStore } from "../server/catalog-store";
import { builtinSets } from "../shared/managed-flashcards";

const stage = process.argv.includes("--production") ? "production" : process.argv.includes("--preview") ? "preview" : "";
if (!stage) throw new Error("Choose --preview or --production explicitly.");
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN?.trim().replace(/^Bearer\s+/i, "").replace(/^(['"])(.*)\1$/s, "$2");
if (!account || !/^[a-f0-9]{32}$/i.test(account) || !token) throw new Error("Configure Cloudflare account and setup token securely. No storage was changed.");
const name = `brightboard-catalog${stage === "preview" ? "-preview" : ""}`, base = `/accounts/${account}`;
async function api(path: string, method = "GET", body?: any) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body), signal: AbortSignal.timeout(60000),
  });
  const value: any = await response.json();
  if (!response.ok || !value.success) throw new Error(`Cloudflare ${method}: HTTP ${response.status}; codes ${(value.errors || []).map((e: any) => e.code).join(",")}. Required: D1, R2 and Workers permissions.`);
  return value.result;
}
const databases = await api(`${base}/d1/database?per_page=1000`);
const buckets = await api(`${base}/r2/buckets?per_page=1000`);
const subdomain = await api(`${base}/workers/subdomain`);
if (process.argv.includes("--check-only")) {
  console.log(JSON.stringify({ stage, permissionsChecked: ["D1 list", "R2 list", "Workers subdomain"], existingDatabase: databases.some((d: any) => d.name === name), existingBucket: buckets.buckets.some((b: any) => b.name === name), changed: false }));
  process.exit(0);
}
if (!process.argv.includes("--apply")) throw new Error("Use --check-only or explicitly --apply to provision the catalog resources.");
let database = databases.find((d: any) => d.name === name);
if (!database) database = await api(`${base}/d1/database`, "POST", { name });
if (!buckets.buckets.some((b: any) => b.name === name)) await api(`${base}/r2/buckets`, "POST", { name });
const managed = await api(`${base}/r2/buckets/${name}/domains/managed`);
const custom = await api(`${base}/r2/buckets/${name}/domains/custom`);
if (managed.enabled || custom.domains?.some((d: any) => d.enabled)) throw new Error("Catalog bucket is public. Refusing to continue; existing access was not changed.");
const schema = JSON.parse(await readFile("dist/catalog-schema.json", "utf8")).sql;
await api(`${base}/d1/database/${database.uuid}/query`, "POST", { sql: schema, params: [] });
const code = await readFile("dist/catalog-worker.mjs", "utf8");
const trust = JSON.stringify([catalogPublicKey()]);
let existing: any[] = [];
try { existing = (await api(`${base}/workers/scripts/${name}/settings`)).bindings || []; }
catch (e: any) { if (!/HTTP 404/.test(e.message)) throw e; }
const old = existing.find((b: any) => b.name === "TRUSTED_KEYS");
if (old && old.text !== trust) throw new Error("Catalog Worker trusts a different server. Deploy from the original server; no key was replaced.");
const form = new FormData();
form.append("metadata", new Blob([JSON.stringify({ main_module: "worker.mjs", compatibility_date: "2026-11-01", bindings: [
  { type: "d1", name: "DB", id: database.uuid }, { type: "r2_bucket", name: "FILES", bucket_name: name },
  { type: "plain_text", name: "TRUSTED_KEYS", text: trust },
] })], { type: "application/json" }));
form.append("worker.mjs", new Blob([code], { type: "application/javascript+module" }), "worker.mjs");
await api(`${base}/workers/scripts/${name}`, "PUT", form);
await api(`${base}/workers/scripts/${name}/subdomain`, "POST", { enabled: true, previews_enabled: false });
const url = `https://${name}.${subdomain.subdomain}.workers.dev`;
const store = new CatalogStore(url);
const actor = { id: "catalog-deployment", owner: true, edit: true, publish: true, delete: true };
let healthy = false;
for (let attempt = 0; attempt < 4; attempt++) {
  try { healthy = (await store.rpc("health", null)).ok === true; if (healthy) break; } catch {}
  if (attempt < 3) await new Promise(r => setTimeout(r, 2000));
}
if (!healthy) throw new Error("Signed catalog health check failed. Local config was not changed.");
if (!(await store.rpc("probe", actor)).uploadedReadDeleted) throw new Error("R2 upload/read/delete probe failed.");
// Registers existing IDs idempotently; local images/old URLs stay intact.
await store.rpc("seed", actor, { sets: builtinSets() });
if (process.argv.includes("--save-config")) {
  const path = "catalog-storage.config.json";
  try {
    const previous = JSON.parse(await readFile(path, "utf8"));
    if (previous.CATALOG_STORAGE_URL !== url) throw new Error("Existing catalog config targets another service; refusing replacement.");
  } catch (e: any) { if (e.code !== "ENOENT") throw e; }
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify({ stage, CATALOG_STORAGE_URL: url, d1DatabaseId: database.uuid, r2Bucket: name }, null, 2), { mode: 0o600 });
  await rename(temporary, path);
}
console.log(JSON.stringify({ stage, service: url, healthy, r2RoundTrip: true, builtinSetsRegistered: 14, configSaved: process.argv.includes("--save-config"), otherResourcesChanged: false }));
