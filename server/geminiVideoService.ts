import { GoogleGenAI } from "@google/genai";
import { classifyGeminiResponse, GeminiProviderError } from "./gemini-errors";
import { enqueueServiceAlert } from "./service-alerts";

export const DEFAULT_GEMINI_VIDEO_MODEL = "gemini-omni-1.2-flash";
const MAX_VIDEO_BYTES = 64 * 1024 * 1024; // 64 MB hard cap to protect 1 GiB VPS memory
const POLL_INTERVAL_MS = 3_000;
const MAX_POLL_WAIT_MS = 180_000; // 3 minutes max

export interface GeminiVideoClipOptions {
  title: string;
  prompt?: string;
  scenes?: Array<{ description?: string; dialogue?: string; action?: string }>;
  durationSeconds?: 5 | 8 | 12;
  aspectRatio?: "16:9" | "9:16";
  style?: "animation" | "real-life";
  language?: string;
  includeNarration?: boolean;
  includeMusic?: boolean;
  includeSubtitles?: boolean;
  voice?: "alloy" | "echo" | "fable" | "onyx" | "nova" | "shimmer";
}

export interface GeminiVideoClipResult {
  buffer: Buffer;
  mimeType: string;
  model: string;
  interactionId: string;
  durationSeconds: 5 | 8 | 12;
}

interface InteractionLike {
  id: string;
  status: string;
  outputs?: Array<{
    type?: string;
    data?: string;
    uri?: string;
    mime_type?: string;
    text?: string;
  }>;
  error?: { message?: string; code?: string };
}

interface InteractionsClientLike {
  interactions: {
    create: (params: Record<string, unknown>) => Promise<InteractionLike>;
    get: (id: string) => Promise<InteractionLike>;
  };
}

export interface GeminiVideoDeps {
  apiKey?: string;
  model?: string;
  createClient?: (apiKey: string) => InteractionsClientLike;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  pollIntervalMs?: number;
  maxWaitMs?: number;
}

function isAllowedGoogleMediaUri(rawUri: string): boolean {
  try {
    const parsed = new URL(rawUri);
    if (parsed.protocol !== "https:") return false;
    return (
      parsed.hostname === "generativelanguage.googleapis.com" ||
      parsed.hostname === "storage.googleapis.com" ||
      parsed.hostname.endsWith(".googleapis.com")
    );
  } catch {
    return false;
  }
}

export function buildEducationalVideoPrompt(options: GeminiVideoClipOptions): string {
  const duration = options.durationSeconds ?? 8;
  const aspect = options.aspectRatio ?? "16:9";
  const styleDesc =
    options.style === "real-life"
      ? "clean, well-lit classroom live-action educational documentary style"
      : "vibrant, child-friendly 2D/3D educational animation style with smooth camera motion";
  const language = options.language?.trim() || "English";

  const sceneSummary = (options.scenes || [])
    .slice(0, 4)
    .map((scene, idx) => {
      const parts = [
        scene.description?.trim(),
        scene.action?.trim() ? `Motion: ${scene.action.trim()}` : "",
        scene.dialogue?.trim() ? `Spoken narration (${language}): "${scene.dialogue.trim()}"` : "",
      ].filter(Boolean);
      return parts.length ? `Scene ${idx + 1}: ${parts.join(" | ")}` : "";
    })
    .filter(Boolean)
    .join("\n");

  const voiceLabels: Record<string, string> = {
    nova: "warm, friendly female teacher voice",
    alloy: "clear, neutral narrator voice",
    echo: "warm male narrator voice",
    fable: "articulate British storyteller voice",
    onyx: "deep, calm male narrator voice",
    shimmer: "expressive, upbeat female narrator voice",
  };
  const narrationLine = options.includeNarration === false
    ? "Audio narration: No spoken dialogue or voiceover; use subtle natural sound effects only."
    : `Audio narration: Include clear, synchronized spoken narration in ${language} using a ${voiceLabels[options.voice || "nova"] || voiceLabels.nova}.`;
  const musicLine = options.includeMusic
    ? "Background music: Add soft, cheerful, classroom-friendly educational background music mixed gently beneath the voice."
    : "Background music: None.";
  const subtitleLine = options.includeSubtitles
    ? `Subtitles: Display clean, high-contrast, properly spelled ${language} subtitles at the bottom of the frame matching the narration.`
    : "Subtitles: No on-screen subtitles or caption overlays.";

  const lines = [
    `Create a ${duration}-second ${aspect} educational video clip with synchronized native audio.`,
    `Title: ${options.title.trim()}`,
    `Visual style: ${styleDesc}. Safe, classroom-ready, age-appropriate, no watermarks or garbled text.`,
    narrationLine,
    musicLine,
    subtitleLine,
    options.prompt?.trim() ? `Lesson topic: ${options.prompt.trim()}` : "",
    sceneSummary ? `Storyboard beats:\n${sceneSummary}` : "",
  ].filter(Boolean);

  return lines.join("\n");
}

function reportGeminiFailure(err: unknown, model: string): never {
  if (err instanceof GeminiProviderError) throw err;
  const anyErr = err as { status?: number; statusCode?: number; message?: string } | undefined;
  const status = Number(anyErr?.status || anyErr?.statusCode || 0);
  const rawMessage = String(anyErr?.message || err || "Video generation failed");

  if (status >= 400) {
    const classified = classifyGeminiResponse(status, rawMessage);
    if (classified.kind === "access_denied" && classified.accessReason) {
      try {
        enqueueServiceAlert({
          kind: "api-access",
          provider: "Gemini",
          contentType: "storyboard",
          reason: classified.accessReason,
          at: new Date().toISOString(),
        });
      } catch { /* non-fatal */ }
    } else if (classified.kind === "credit_exhausted" && classified.creditReason) {
      try {
        enqueueServiceAlert({
          kind: "api-credit",
          provider: "Gemini",
          contentType: "storyboard",
          reason: classified.creditReason,
          at: new Date().toISOString(),
        });
      } catch { /* non-fatal */ }
    }
    throw new GeminiProviderError(classified);
  }

  throw new GeminiProviderError({
    kind: "transient",
    status: 503,
    failFast: false,
    retryable: true,
    fallbackModel: false,
  });
}

export async function generateGeminiVideoClip(
  options: GeminiVideoClipOptions,
  deps: GeminiVideoDeps = {}
): Promise<GeminiVideoClipResult> {
  const apiKey = deps.apiKey ?? process.env.GEMINI_API_KEY;
  const model = deps.model ?? process.env.GEMINI_VIDEO_MODEL ?? DEFAULT_GEMINI_VIDEO_MODEL;
  const durationSeconds = options.durationSeconds ?? 8;

  if (!apiKey) {
    try {
      enqueueServiceAlert({
        kind: "api-access",
        provider: "Gemini",
        contentType: "storyboard",
        reason: "api_key_invalid",
        at: new Date().toISOString(),
      });
    } catch { /* non-fatal */ }
    throw new GeminiProviderError({
      kind: "access_denied",
      status: 503,
      accessReason: "api_key_invalid",
      failFast: true,
      retryable: false,
      fallbackModel: false,
    });
  }

  const client: InteractionsClientLike = deps.createClient
    ? deps.createClient(apiKey)
    : (new GoogleGenAI({ apiKey }) as unknown as InteractionsClientLike);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleepImpl = deps.sleepImpl ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const pollIntervalMs = deps.pollIntervalMs ?? POLL_INTERVAL_MS;
  const maxWaitMs = deps.maxWaitMs ?? MAX_POLL_WAIT_MS;

  const prompt = buildEducationalVideoPrompt({ ...options, durationSeconds });

  let interaction: InteractionLike;
  try {
    interaction = await client.interactions.create({
      model,
      input: prompt,
      response_modalities: ["video"],
      background: true,
    });
  } catch (err) {
    reportGeminiFailure(err, model);
  }

  const startedAt = Date.now();
  while (interaction.status === "in_progress" || interaction.status === "requires_action") {
    if (Date.now() - startedAt >= maxWaitMs) {
      throw new GeminiProviderError({
        kind: "transient",
        status: 504,
        failFast: false,
        retryable: true,
        fallbackModel: false,
      });
    }
    await sleepImpl(pollIntervalMs);
    try {
      interaction = await client.interactions.get(interaction.id);
    } catch (err) {
      reportGeminiFailure(err, model);
    }
  }

  if (interaction.status !== "completed") {
    throw new GeminiProviderError({
      kind: "transient",
      status: 502,
      failFast: false,
      retryable: true,
      fallbackModel: false,
    });
  }

  const videoOutput = (interaction.outputs || []).find((o) => o?.type === "video" && (o.data || o.uri));
  if (!videoOutput) {
    throw new GeminiProviderError({
      kind: "transient",
      status: 502,
      failFast: false,
      retryable: true,
      fallbackModel: false,
    });
  }

  const mimeType = videoOutput.mime_type || "video/mp4";

  if (videoOutput.data) {
    const buffer = Buffer.from(videoOutput.data, "base64");
    if (!buffer.length || buffer.length > MAX_VIDEO_BYTES) {
      throw new GeminiProviderError({
        kind: "transient",
        status: 502,
        failFast: false,
        retryable: false,
        fallbackModel: false,
      });
    }
    return { buffer, mimeType, model, interactionId: interaction.id, durationSeconds };
  }

  if (videoOutput.uri) {
    if (!isAllowedGoogleMediaUri(videoOutput.uri)) {
      throw new Error("Refused untrusted media download URI from video provider");
    }
    const resp = await fetchImpl(videoOutput.uri, {
      method: "GET",
      headers: { "x-goog-api-key": apiKey },
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    });
    if (!resp.ok) {
      throw new GeminiProviderError(classifyGeminiResponse(resp.status, await resp.text().catch(() => "")));
    }
    const arrayBuf = await resp.arrayBuffer();
    if (!arrayBuf.byteLength || arrayBuf.byteLength > MAX_VIDEO_BYTES) {
      throw new GeminiProviderError({
        kind: "transient",
        status: 502,
        failFast: false,
        retryable: false,
        fallbackModel: false,
      });
    }
    return {
      buffer: Buffer.from(arrayBuf),
      mimeType,
      model,
      interactionId: interaction.id,
      durationSeconds,
    };
  }

  throw new GeminiProviderError({
    kind: "transient",
    status: 502,
    failFast: false,
    retryable: false,
    fallbackModel: false,
  });
}
