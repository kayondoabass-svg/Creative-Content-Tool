/**
 * Paid acceptance ONLY with founder approval. No customer records or credits.
 * Approved envelope: 6 image HTTP requests, 3 review HTTP requests, 10 minutes.
 * Request caps include fallbacks; this is not a provider-side invoice limit.
 * The CLI flag records fresh approval for this run, not standing consent.
 */
import {mkdir, writeFile} from "node:fs/promises";
import sharp from "sharp";
import {generateEducationalImage} from "../server/educationalImageService";
import {generateGeminiImage} from "../server/geminiImageService";
import {runGeneration} from "../server/generation-budget";

if (!process.argv.includes("--founder-approved")) throw new Error("Founder approval is required before this paid acceptance check.");
const directory = "generated-artifacts/lesson-quality/live-acceptance";
await mkdir(directory, {recursive: true});
const startedAt = Date.now(), deadline = startedAt + 10 * 60_000;
const originalFetch = globalThis.fetch;
const budget = {imageRequests: 0, reviewRequests: 0, maxImageRequests: 6, maxReviewRequests: 3, maxMinutes: 10};
const requests: {kind: string; model: string; status: number; elapsedMs: number}[] = [];
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname !== "generativelanguage.googleapis.com" || init?.method !== "POST")
    throw new Error("Acceptance transport permits only the existing Google generation endpoint.");
  if (Date.now() >= deadline) throw new Error("The approved acceptance time limit was reached.");
  const image = /image|imagen/i.test(url.pathname), field = image ? "imageRequests" : "reviewRequests";
  if (budget[field] >= (image ? budget.maxImageRequests : budget.maxReviewRequests))
    throw new Error("The approved acceptance request limit was reached.");
  budget[field]++;
  const start = Date.now();
  const response = await originalFetch(input, {...init, signal: AbortSignal.any([
    AbortSignal.timeout(deadline - Date.now()), ...(init?.signal ? [init.signal] : []),
  ])});
  requests.push({kind: image ? "image" : "review", model: url.pathname.split("/models/")[1]?.split(":")[0] || "unknown",
    status: response.status, elapsedMs: Date.now() - start});
  return response;
};
const outcomes: Record<string, unknown> = {};
async function persist(name: string, b64: string) {
  const data = Buffer.from(b64, "base64"), metadata = await sharp(data).metadata();
  if (!metadata.width || !metadata.height || !["png","jpeg","webp"].includes(metadata.format || ""))
    throw new Error("The provider did not deliver a supported raster image.");
  const filePath = `${directory}/${name}.${metadata.format}`;
  await writeFile(filePath, data);
  return {filePath, width: metadata.width, height: metadata.height, mime: `image/${metadata.format}`, bytes: data.length};
}
async function attempt(name: string, fn: () => Promise<unknown>) {
  try { outcomes[name] = {status: "passed", ...await fn() as object}; }
  catch (error) {
    outcomes[name] = {status: "failed", reason: String((error as Error).message).replace(/https?:\/\/\S+/g, "[URL omitted]").slice(0, 300)};
  }
}
try {
  await attempt("photographicAlphabet", () => runGeneration(async () => {
    const result = await generateEducationalImage("English alphabet chart A-D, with a real photograph of the correct subject in EVERY letter cell.",
      "Synthetic acceptance. English example-word labels are software-rendered.", "Photographic A-D acceptance",
      {style: "reallife", quality: "4k", layout: "single"});
    return {...await persist("photographic-a-d", result.b64_json), review: result.artworkReview};
  }));
  await attempt("native4K", () => runGeneration(async () => {
    const result = await generateGeminiImage("A realistic camera photograph of one green leaf on a plain wooden table in soft natural daylight. No writing, labels, numbers, symbols or watermarks.",
      undefined, Math.min(deadline, Date.now() + 90_000), {imageSize: "4K", aspectRatio: "1:1"});
    const image = result.data[0]?.b64_json;
    if (!image) throw new Error("No native 4K image was delivered within the approved limits.");
    const file = await persist("native-4k", image);
    if (Math.max(file.width, file.height) < 3840) throw new Error("The returned image did not meet the native 4K contract.");
    return file;
  }));
} finally {
  globalThis.fetch = originalFetch;
  const report = {startedAt: new Date(startedAt).toISOString(), elapsedMs: Date.now() - startedAt,
    budget, requests, outcomes, scope: "Finite real-provider samples. Not universal artwork, factual, retention or VPS certification. No customer data was generated or saved."};
  await writeFile(`${directory}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
if (Object.values(outcomes).some((outcome: any) => outcome.status !== "passed")) process.exitCode = 1;
