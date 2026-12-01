import {classifyCreditFailure, enqueueServiceAlert, type ServiceAlert} from "./service-alerts";
import {currentGenerationInfo} from "./generation-budget";
import {beginAttempt} from "./spending/observer";

async function errorBody(response: Response): Promise<unknown> {
  const reader = response.clone().body?.getReader();
  if (!reader) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const read = async () => {
      const chunks: Uint8Array[] = []; let total = 0;
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 32 * 1024) return;
        chunks.push(value);
      }
      return JSON.parse(Buffer.concat(chunks).toString("utf8"));
    };
    return await Promise.race([read(), new Promise<undefined>(resolve => {timer = setTimeout(() => resolve(undefined), 1000);})]);
  } catch {return;}
  finally {
    if (timer) clearTimeout(timer);
    // Do not await cancellation of a cloned/tee stream before its caller has
    // consumed the original response: that can deadlock native fetch.
    void reader.cancel().catch(() => {});
  }
}

export async function generationFetch(
  input: Parameters<typeof fetch>[0], init?: RequestInit,
  request: typeof fetch = fetch,
  report: (event: ServiceAlert) => unknown = enqueueServiceAlert,
  usageInfo: {stage?: string; imageSize?: string} = {},
): Promise<Response> {
  let parsedUrl: URL | undefined;
  try {parsedUrl = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);} catch {}
  const attempt = parsedUrl ? await beginAttempt(parsedUrl, usageInfo) : null;
  let response: Response;
  try {response = await request(input, init);}
  catch (error) {await attempt?.failed(); throw error;}
  await attempt?.observe(response);
  if (![400, 402, 403, 429].includes(response.status)) return response;
  let url: URL;
  try {url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);}
  catch {return response;}
  if (url.hostname !== "generativelanguage.googleapis.com" || url.protocol !== "https:") return response;
  const reason = classifyCreditFailure(response.status, await errorBody(response));
  if (reason) {
    const info = currentGenerationInfo();
    try {report({kind:"api-credit", at:new Date().toISOString(), provider:"Gemini", reason, ...info});}
    catch {console.error("[FounderAlerts] Could not save an API-credit alert; private details suppressed.");}
  }
  return response;
}
