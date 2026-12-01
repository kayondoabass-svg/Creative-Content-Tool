import {randomUUID} from "node:crypto";
import {currentGenerationInfo} from "../generation-budget";
import {extractUsage, priceUsage} from "./pricing";

export type Attempt = {
  id: string; jobId?: string; contentType?: string; startedAt: string; finishedAt?: string;
  model: string; actualModel?: string; stage: string; status: string; httpStatus?: number;
  responseId?: string; imageSize?: string; width?: number; height?: number;
  usage?: ReturnType<typeof extractUsage>; pricing?: ReturnType<typeof priceUsage>;
};
export type UsageStore = {save: (attempt: Attempt) => Promise<void>};
let store: UsageStore | undefined;
let missedWrites = 0;
export const usageHealth = () => ({enabled: !!store, missedWrites});
export function configureUsageStore(value: UsageStore) {store = value;}
async function save(a: Attempt) {
  if (!store) return;
  try {await store.save(a);} catch {missedWrites++; console.error("[Spending] Usage recording unavailable; no private request details logged.");}
}
const safe = (v: unknown) => typeof v === "string" && /^[A-Za-z0-9_.:-]{1,160}$/.test(v) ? v : undefined;
const bodies = new WeakMap<object, Attempt>();
export async function recordImageDimensions(body: object, width?: number, height?: number) {
  const a = bodies.get(body);
  if (!a) return;
  if (Number.isSafeInteger(width) && Number.isSafeInteger(height)) {
    a.width = width; a.height = height; await save(a);
  }
}
export async function beginAttempt(url: URL, info: {stage?: string; imageSize?: string} = {}) {
  const model = /^\/v1beta\/models\/([A-Za-z0-9_.-]+):/.exec(url.pathname)?.[1];
  if (url.hostname !== "generativelanguage.googleapis.com" || !model) return null;
  const ctx = currentGenerationInfo();
  const a: Attempt = {
    id: randomUUID(), jobId: safe(ctx.jobId), contentType: safe(ctx.contentType),
    model, stage: safe(info.stage) || "generation", imageSize: safe(info.imageSize),
    startedAt: new Date().toISOString(), status: "pending",
  };
  await save(a);
  return {
    async failed(status?: number) {
      a.status = status ? "http_error_usage_unavailable" : "network_error_outcome_unknown";
      a.httpStatus = status; a.finishedAt = new Date().toISOString(); await save(a);
    },
    async observe(response: Response) {
      a.httpStatus = response.status;
      a.status = response.ok ? "response_usage_unavailable" : "http_error_usage_unavailable";
      a.finishedAt = new Date().toISOString(); await save(a);
      const json = response.json.bind(response);
      // Observe the same parsed object used by the caller. Never clone an image
      // response or retain the request body/base64 to collect usage.
      response.json = async () => {
        const body = await json();
        a.actualModel = safe(body?.modelVersion);
        a.responseId = safe(body?.responseId);
        a.usage = extractUsage(body);
        a.pricing = priceUsage(a.actualModel || a.model, a.usage);
        a.status = response.ok ? "response_received" : "http_error";
        if (body && typeof body === "object") bodies.set(body, a);
        await save(a);
        return body;
      };
    },
  };
}
