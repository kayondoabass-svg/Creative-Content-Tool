// Rates checked against https://ai.google.dev/gemini-api/docs/pricing on 2026-12-01.
// A standard paid list-price calculation is NOT a provider invoice.
export const RATE_VERSION = "google-standard-usd-2026-12-01";
export const RATE_SOURCE = "https://ai.google.dev/gemini-api/docs/pricing";
export type Usage = {
  input: number; output: number; thinking: number; cached: number;
  imageOutput: number; audioInput: number; audioOutput: number;
  outputBreakdown: boolean;
};
const count = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
export function extractUsage(body: any): Usage | null {
  const u = body?.usageMetadata;
  if (!u || count(u.promptTokenCount) === undefined || count(u.candidatesTokenCount) === undefined) return null;
  const details = (list: any, modality: string) => Array.isArray(list)
    ? list.filter(x => x?.modality === modality).reduce((n, x) => n + (count(x.tokenCount) ?? 0), 0) : 0;
  const usage: Usage = {
    input: u.promptTokenCount, output: u.candidatesTokenCount,
    thinking: count(u.thoughtsTokenCount) ?? 0, cached: count(u.cachedContentTokenCount) ?? 0,
    imageOutput: details(u.candidatesTokensDetails, "IMAGE"),
    audioInput: details(u.promptTokensDetails, "AUDIO"), audioOutput: details(u.candidatesTokensDetails, "AUDIO"),
    outputBreakdown: Array.isArray(u.candidatesTokensDetails),
  };
  if (usage.cached > usage.input || usage.imageOutput + usage.audioOutput > usage.output || usage.audioInput > usage.input) return null;
  return usage;
}
// Prices are nanodollars per token (integer), not floating point dollar arithmetic.
const RATES: Record<string, {input: number; output: number; cache?: number; audioIn?: number; image?: number; audioOut?: number}> = {
  "gemini-2.5-flash": {input: 300, output: 2500, cache: 30, audioIn: 1000},
  "gemini-2.5-flash-lite": {input: 100, output: 400, cache: 10, audioIn: 300},
  "gemini-3.1-flash-lite": {input: 250, output: 1500, cache: 25, audioIn: 500},
  "gemini-3.5-flash-lite": {input: 300, output: 2500, cache: 30, audioIn: 300},
  "gemini-2.5-flash-image": {input: 300, output: 2500, image: 30000},
  "gemini-3.1-flash-image": {input: 500, output: 3000, image: 60000},
};
export function priceUsage(model: string, u: Usage | null): {nanoUsd: string | null; reason?: string; rateVersion: string; source: string; basis: string} {
  const base = {rateVersion: RATE_VERSION, source: RATE_SOURCE, basis: "Standard paid USD list prices; no tax, discounts, free-tier allowance or credits applied."};
  const key = Object.keys(RATES).find(k => model === k || new RegExp(`^${k}-\\d{3}(?:$|-)`).test(model));
  const rate = key ? RATES[key] : undefined;
  if (!u) return {...base, nanoUsd: null, reason: "Provider did not report complete token usage."};
  if (!rate) return {...base, nanoUsd: null, reason: "No verified rate for this actual model/version."};
  if (u.audioOutput || (u.audioInput && !rate.audioIn) || (u.cached && (!rate.cache || u.audioInput)))
    return {...base, nanoUsd: null, reason: "Unsupported audio/cache price breakdown."};
  if (rate.image && !u.outputBreakdown) return {...base, nanoUsd: null, reason: "Image/text output token breakdown unavailable."};
  const input = u.input - u.cached - u.audioInput;
  if (input < 0) return {...base, nanoUsd: null, reason: "Inconsistent cached/audio usage."};
  const textOutput = u.output - u.imageOutput - u.audioOutput;
  if (u.imageOutput && !rate.image) return {...base, nanoUsd: null, reason: "No image-output rate for this model."};
  // candidatesTokenCount excludes thoughtsTokenCount; IMAGE tokens are a subset
  // of candidatesTokenCount. Charge thinking once and never add totalTokenCount.
  const nano = BigInt(input) * BigInt(rate.input) + BigInt(u.audioInput) * BigInt(rate.audioIn ?? 0)
    + BigInt(u.cached) * BigInt(rate.cache ?? 0) + BigInt(textOutput + u.thinking) * BigInt(rate.output)
    + BigInt(u.imageOutput) * BigInt(rate.image ?? 0);
  return {...base, nanoUsd: nano.toString()};
}

export function decimalToNano(value: string): bigint {
  if (!/^-?\d{1,12}(?:\.\d{1,9})?$/.test(value)) throw new Error("Amounts must be decimal numbers with at most nine decimal places.");
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
  const n = BigInt(whole) * 1_000_000_000n + BigInt(fraction.padEnd(9, "0"));
  return negative ? -n : n;
}
export function nanoToDecimal(n: bigint): string {
  const a = n < 0 ? -n : n;
  return `${n < 0 ? "-" : ""}${a / 1_000_000_000n}.${(a % 1_000_000_000n).toString().padStart(9, "0")}`;
}
