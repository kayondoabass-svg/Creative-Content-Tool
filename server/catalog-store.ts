import { readFileSync } from "node:fs";
import { catalogSignature } from "./catalog-signature";
import type { CatalogPermissions } from "../shared/managed-flashcards";
export type CatalogActor = CatalogPermissions & { id: string; owner: boolean };
export class CatalogFailure extends Error { constructor(public status: number, message: string) { super(message); } }
export function catalogStorageURL() {
  let config: any;
  try { config = JSON.parse(readFileSync("catalog-storage.config.json", "utf8")); }
  catch (e: any) { if (e.code !== "ENOENT") throw new CatalogFailure(503, "Library storage configuration is invalid."); }
  const url = process.env.CATALOG_STORAGE_URL || config?.CATALOG_STORAGE_URL || "";
  if (!url) return "";
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new CatalogFailure(503, "Library storage configuration is invalid."); }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash ||
    !/^brightboard-catalog(?:-preview)?\.[a-z0-9-]+\.workers\.dev$/i.test(parsed.hostname)) throw new CatalogFailure(503, "Invalid catalog service address.");
  if (process.env.NODE_ENV === "production" && (parsed.hostname.startsWith("brightboard-catalog-preview.") || (!process.env.CATALOG_STORAGE_URL && config?.stage !== "production"))) throw new CatalogFailure(503, "Production library cannot use preview storage.");
  return parsed.origin;
}
export class CatalogStore {
  constructor(private url?: string, private secret?: string) {}
  async rpc(op: string, actor: CatalogActor | null, args: Record<string, unknown> = {}) {
    const url = this.url ?? catalogStorageURL();
    if (!url) throw new CatalogFailure(503, "Managed flashcard storage is not configured. Existing free cards are still available.");
    const body = JSON.stringify({ ...args, op, actor });
    let response: Response;
    try { response = await fetch(new URL("/rpc", url), { method: "POST", headers: catalogSignature(body, this.secret), body, signal: AbortSignal.timeout(45000), redirect: "error" }); }
    catch { throw new CatalogFailure(503, "Library storage did not respond. Your saved work is unchanged; retry after checking the library."); }
    let result: any;
    try { result = await response.json(); } catch { throw new CatalogFailure(503, "Library returned an invalid response."); }
    if (!response.ok) throw new CatalogFailure([400,403,404,409,413,429].includes(response.status) ? response.status : 503, typeof result.error === "string" ? result.error : "Library storage unavailable.");
    return result;
  }
}
