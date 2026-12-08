/**
 * Gemini image generation via raw REST API — no SDK, no external dependencies.
 * Returns { data: [{ b64_json }] } so all callers work unchanged.
 *
 * HD/4K use capable Gemini 3 image models with generationConfig.imageConfig.
 * Validate actual dimensions and ignore thought/draft images; never substitute
 * a low-resolution model for a requested paid resolution.
 * Other requests retain legacy-compatible Gemini/Imagen fallbacks.
 * Every call shares the job's deadline, cancellation signal and three-slot
 * concurrency limit; explicit-resolution work gets a longer bounded timeout.
 */

import { currentGenerationInfo, generationDeadline, generationAbortSignal, recordImageGeneration } from "./generation-budget";
import sharp from "sharp";
import { withImageSlot } from "./image-jobs";
import {generationFetch} from "./generation-fetch";
import {recordImageDimensions} from "./spending/observer";
import {classifyGeminiResponse, GeminiProviderError} from "./gemini-errors";
import {enqueueServiceAlert, type ServiceAlert} from "./service-alerts";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const FETCH_TIMEOUT_MS = 10_000; // 10s per model — fail fast, move on

export type ImageGenerationSettings = {
  imageSize?: "1K" | "2K" | "4K";
  aspectRatio?: "1:1" | "4:3" | "3:4" | "16:9" | "9:16";
};

async function readBoundedErrorJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) return undefined;
  try {
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 32 * 1024) return undefined;
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return undefined;
  } finally {
    void reader.cancel().catch(() => {});
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = FETCH_TIMEOUT_MS,
  request: typeof fetch = fetch,
  imageSize?: string,
  report: (event: ServiceAlert) => unknown = enqueueServiceAlert,
): Promise<{ok: boolean; status: number; data?: any; errorBody?: unknown}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const sharedSignal = generationAbortSignal();
  try {
    const response = await generationFetch(url, { ...init, signal: sharedSignal ? AbortSignal.any([controller.signal, sharedSignal]) : controller.signal }, request, report, {stage:"artwork",imageSize});
    if (!response.ok) {
      const errorBody = await readBoundedErrorJson(response);
      return {ok: false, status: response.status, errorBody};
    }
    // Consume once. The former arrayBuffer -> new Response -> json sequence
    // retained an extra complete copy of large base64 provider responses.
    const data = await response.json();
    return {ok: true, status: response.status, data};
  } finally { clearTimeout(timer); }
}

// Injectable transport keeps contract tests independent of credentials and paid APIs.
export function createGeminiImageGenerator(dependencies: {
  getApiKey: () => string | undefined;
  request?: typeof fetch;
  report?: (event: ServiceAlert) => unknown;
  sleep?: (ms: number) => Promise<void>;
}) {
const report = dependencies.report ?? enqueueServiceAlert;
const sleep = dependencies.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
return async function generateGeminiImage(
  prompt: string,
  referenceImage?: string,
  deadline = Date.now() + 90_000,
  settings: ImageGenerationSettings = {},
): Promise<{ data: Array<{ b64_json?: string }> }> {
  return withImageSlot(async () => {
  deadline = Math.min(deadline, generationDeadline());
  const apiKey = dependencies.getApiKey();
  if (!apiKey || apiKey === "missing-key") {
    console.warn("[ImageGen] GEMINI_API_KEY not set");
    const info = currentGenerationInfo();
    try {
      report({kind: "api-access", at: new Date().toISOString(), provider: "Gemini", reason: "api_key_invalid", ...info});
    } catch {
      console.error("[FounderAlerts] Could not save an API-access alert; private details suppressed.");
    }
    throw new GeminiProviderError({
      kind: "access_denied",
      accessReason: "api_key_invalid",
      failFast: true,
      retryable: false,
      fallbackModel: false,
    });
  }

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [{ text: prompt }];
  if (referenceImage) {
    const match = referenceImage.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/);
    if (!match) throw new Error("Invalid reference image. Please attach a PNG, JPG, or WebP image.");
    parts.push({ inlineData: { mimeType: match[1].replace("image/jpg", "image/jpeg"), data: match[2].replace(/[\r\n]/g, "") } });
  }

  // ── 1. Gemini native image models (generateContent + responseModalities) ──
  const nativeResolution = settings.imageSize === "2K" || settings.imageSize === "4K";
  const geminiImageModels = nativeResolution ? [
    "gemini-3.1-flash-image", "gemini-3.1-flash-image-preview", "gemini-3-pro-image",
  ] : [
    "gemini-2.5-flash-image",
    "gemini-3.1-flash-image",
    "gemini-3.1-flash-image-preview",
  ];

  for (const model of geminiImageModels) {
    if (Date.now() >= deadline) break;
    for (let attempt = 0; attempt <= 1; attempt++) {
      if (Date.now() >= deadline) break;
      try {
        const url = `${GEMINI_BASE}/${model}:generateContent`;
        const resp = await fetchWithTimeout(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: {
              responseModalities: ["IMAGE", "TEXT"],
              ...(model !== "gemini-2.5-flash-image" && (settings.imageSize || settings.aspectRatio) ? {
                imageConfig: {...(settings.imageSize ? {imageSize: settings.imageSize} : {}),
                  ...(settings.aspectRatio ? {aspectRatio: settings.aspectRatio} : {})},
              } : {}),
            },
          }),
        }, Math.max(1, Math.min(nativeResolution ? 75_000 : referenceImage || settings.imageSize ? 45_000 : FETCH_TIMEOUT_MS, deadline - Date.now())), dependencies.request, settings.imageSize, report);

        if (!resp.ok) {
          const classified = classifyGeminiResponse(resp.status, resp.errorBody);
          console.warn(`[ImageGen] ${model} HTTP ${resp.status} (${classified.kind})`);
          if (classified.failFast) {
            throw new GeminiProviderError(classified);
          }
          if (classified.kind === "rate_limited" && attempt < 1 && deadline - Date.now() > 2500) {
            await sleep(1000);
            continue;
          }
          break;
        }

        const data = resp.data;
        const responseParts = data.candidates?.[0]?.content?.parts || [];
        // Thinking models can return draft images; only a final non-thought image
        // is a candidate for the user's download.
        const imgPart = responseParts.filter((p: any) => !p.thought && p.inlineData?.data).at(-1);
        if (imgPart?.inlineData?.data) {
          const imageBytes = Buffer.from(imgPart.inlineData.data, "base64");
          const size = await sharp(imageBytes, {limitInputPixels: 40_000_000}).metadata();
          await recordImageDimensions(data, size.width, size.height);
          if (!["png", "jpeg", "webp"].includes(size.format || "")) throw new Error("The provider did not return a supported raster image.");
          const minimum = settings.imageSize === "4K" ? 3840 : settings.imageSize === "2K" ? 1920 : settings.imageSize === "1K" ? 960 : 0;
          if (minimum) {
            if (Math.max(size.width || 0, size.height || 0) < minimum) {
              console.warn(`[ImageGen] ${model} did not meet the requested ${settings.imageSize} resolution`);
              break;
            }
          }
          console.log(`[ImageGen] Success: ${model}`);
          recordImageGeneration();
          const png = size.format === "png" ? imgPart.inlineData.data : (await sharp(imageBytes).rotate().png().toBuffer()).toString("base64");
          return { data: [{ b64_json: png }] };
        }
        console.warn(`[ImageGen] ${model} returned no inline image data`);
        break;
      } catch (err) {
        if (err instanceof GeminiProviderError && err.failFast) throw err;
        console.warn(`[ImageGen] ${model} request failed or timed out`);
        break;
      }
    }
  }

  if (nativeResolution) {
    throw new Error(`${settings.imageSize} image creation is temporarily unavailable. No lower-resolution substitute was saved. Please retry or explicitly choose another quality.`);
  }

  // Imagen's text-only fallback cannot use attachments. Never silently drop a logo.
  if (referenceImage) {
    throw new Error("Image generation with your attachment is temporarily unavailable. Please try again.");
  }

  // ── 2. Imagen 4.0 via predict endpoint ────────────────────────────────────
  const imagenModels = [
    "imagen-4.0-fast-generate-001",
    "imagen-4.0-generate-001",
  ];

  for (const model of imagenModels) {
    if (Date.now() >= deadline) break;
    for (let attempt = 0; attempt <= 1; attempt++) {
      if (Date.now() >= deadline) break;
      try {
        const url = `${GEMINI_BASE}/${model}:predict`;
        const resp = await fetchWithTimeout(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            instances: [{ prompt }],
            parameters: { sampleCount: 1, outputMimeType: "image/png" },
          }),
        }, Math.max(1, Math.min(FETCH_TIMEOUT_MS, deadline - Date.now())), dependencies.request, undefined, report);

        if (!resp.ok) {
          const classified = classifyGeminiResponse(resp.status, resp.errorBody);
          console.warn(`[ImageGen] ${model} HTTP ${resp.status} (${classified.kind})`);
          if (classified.failFast) {
            throw new GeminiProviderError(classified);
          }
          if (classified.kind === "rate_limited" && attempt < 1 && deadline - Date.now() > 2500) {
            await sleep(1000);
            continue;
          }
          break;
        }

        const data = resp.data;
        console.log(`[ImageGen] ${model} raw keys:`, JSON.stringify(Object.keys(data.predictions?.[0] || {})));

        const pred = data.predictions?.[0];
        const b64 =
          pred?.bytesBase64Encoded ||
          pred?.imageBytes ||
          pred?.image?.imageBytes ||
          pred?.image?.bytesBase64Encoded ||
          null;

        if (b64) {
          console.log(`[ImageGen] Success: ${model}`);
          recordImageGeneration();
          return { data: [{ b64_json: b64 }] };
        }
        console.warn(`[ImageGen] ${model} returned no image — keys: ${JSON.stringify(pred ? Object.keys(pred) : [])}`);
        break;
      } catch (err) {
        if (err instanceof GeminiProviderError && err.failFast) throw err;
        console.warn(`[ImageGen] ${model} request failed or timed out`);
        break;
      }
    }
  }

  console.warn("[ImageGen] All models failed — returning empty");
  return { data: [{}] };
  }, settings.imageSize === "4K" || settings.imageSize === "2K" ? 3 : 1);
};
}

export const generateGeminiImage = createGeminiImageGenerator({getApiKey: () => process.env.GEMINI_API_KEY});
