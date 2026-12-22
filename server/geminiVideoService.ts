import { GoogleGenAI } from "@google/genai";
import ffmpeg from "fluent-ffmpeg";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { randomUUID } from "crypto";
import { classifyGeminiResponse, GeminiProviderError } from "./gemini-errors";
import { enqueueServiceAlert } from "./service-alerts";

export const DEFAULT_GEMINI_VIDEO_MODEL = "gemini-omni-1.2-flash";
const MAX_VIDEO_BYTES = 64 * 1024 * 1024; // 64 MB per clip hard cap to protect 1 GiB VPS memory
const POLL_INTERVAL_MS = 3_000;
const MAX_POLL_WAIT_MS = 240_000; // 4 minutes max per segment
const MAX_FILE_ACTIVE_WAIT_MS = 90_000; // 90s max waiting for URI file to reach ACTIVE

export type AllowedAiVideoDuration = 5 | 8 | 12 | 30 | 60;

export interface GeminiVideoClipOptions {
  title: string;
  prompt?: string;
  scenes?: Array<{ description?: string; dialogue?: string; action?: string }>;
  durationSeconds?: AllowedAiVideoDuration;
  aspectRatio?: "16:9" | "9:16";
  resolution?: "360p" | "720p" | "1080p";
  style?: "animation" | "real-life";
  language?: string;
  includeNarration?: boolean;
  includeMusic?: boolean;
  includeSubtitles?: boolean;
  voice?: "alloy" | "echo" | "fable" | "onyx" | "nova" | "shimmer";
  firstFrameUri?: string;
  lastFrameUri?: string;
  previousInteractionId?: string;
}

export interface GeminiVideoProgress {
  stage: string;
  percent: number;
  segment?: number;
  totalSegments?: number;
}

export interface GeminiVideoClipResult {
  buffer: Buffer;
  mimeType: string;
  model: string;
  interactionId: string;
  durationSeconds: number;
}

export interface GeminiVideoFileResult {
  filePath: string;
  fileSize: number;
  mimeType: string;
  model: string;
  interactionId: string;
  durationSeconds: number;
  segments: number;
}

interface VideoPayloadLike {
  type?: string;
  data?: string;
  uri?: string;
  file_uri?: string;
  name?: string;
  mime_type?: string;
  text?: string;
}

interface InteractionStepLike {
  type?: string;
  content?: VideoPayloadLike[] | VideoPayloadLike;
}

interface InteractionLike {
  id: string;
  status?: string;
  output_video?: VideoPayloadLike;
  steps?: InteractionStepLike[];
  outputs?: VideoPayloadLike[];
  error?: { message?: string; code?: string };
}

interface FileMetadataLike {
  name?: string;
  uri?: string;
  state?: string | { name?: string };
}

interface InteractionsClientLike {
  interactions: {
    create: (params: Record<string, unknown>) => Promise<InteractionLike>;
    get: (id: string) => Promise<InteractionLike>;
  };
  files?: {
    get: (params: { name: string }) => Promise<FileMetadataLike>;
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
  onProgress?: (progress: GeminiVideoProgress) => void;
  stitchSegmentsImpl?: (segmentPaths: string[], outputPath: string, targetSeconds: number) => Promise<void>;
}

/**
 * Gemini Omni 1.2 Flash supports "3s".."15s" for text-to-video / single-image,
 * and strictly caps dual-frame (first + last frame) interpolation at "10s".
 */
export function clampSegmentDuration(requestedSeconds: number, hasFirstAndLastFrame: boolean): number {
  const maxSeconds = hasFirstAndLastFrame ? 10 : 15;
  const rounded = Math.round(Number(requestedSeconds) || 8);
  return Math.max(3, Math.min(maxSeconds, rounded));
}

export function planVideoSegments(
  requestedTotalSeconds: AllowedAiVideoDuration,
  hasFirstAndLastFrame: boolean
): number[] {
  if (requestedTotalSeconds <= 12) {
    return [clampSegmentDuration(requestedTotalSeconds, hasFirstAndLastFrame)];
  }
  if (requestedTotalSeconds === 30) {
    return [10, 10, 10];
  }
  // 60s classroom video: 4 x 15s (or 6 x 10s if dual-frame interpolation is active)
  return hasFirstAndLastFrame ? [10, 10, 10, 10, 10, 10] : [15, 15, 15, 15];
}

export function isAllowedGoogleMediaUri(rawUri: string): boolean {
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

export function extractVideoFromInteraction(interaction: InteractionLike): VideoPayloadLike | null {
  // 1. Official @google/genai SDK convenience helper: interaction.output_video
  if (interaction.output_video && (interaction.output_video.data || interaction.output_video.uri || interaction.output_video.file_uri)) {
    return interaction.output_video;
  }

  // 2. Official REST / raw schema: interaction.steps[] -> model_output -> content[] with type === "video"
  if (Array.isArray(interaction.steps)) {
    for (let i = interaction.steps.length - 1; i >= 0; i--) {
      const step = interaction.steps[i];
      if (!step) continue;
      const items = Array.isArray(step.content) ? step.content : step.content ? [step.content] : [];
      const found = items.find((c) => c?.type === "video" && (c.data || c.uri || c.file_uri));
      if (found) return found;
    }
  }

  // 3. Legacy fallback: interaction.outputs[]
  if (Array.isArray(interaction.outputs)) {
    const found = interaction.outputs.find((o) => o?.type === "video" && (o.data || o.uri || o.file_uri));
    if (found) return found;
  }

  return null;
}

function extractGeminiFileName(uri: string): string | null {
  try {
    const parsed = new URL(uri);
    if (parsed.hostname !== "generativelanguage.googleapis.com") return null;
    const match = parsed.pathname.match(/\/(files\/[a-zA-Z0-9_-]+)/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function normalizeFileState(state: FileMetadataLike["state"]): string {
  if (typeof state === "string") return state.toUpperCase();
  if (state && typeof state === "object" && typeof state.name === "string") {
    return state.name.toUpperCase();
  }
  return "";
}

async function waitForFileActiveIfNeeded(
  rawUri: string,
  client: InteractionsClientLike,
  apiKey: string,
  fetchImpl: typeof fetch,
  sleepImpl: (ms: number) => Promise<void>,
  pollIntervalMs: number
): Promise<void> {
  const fileName = extractGeminiFileName(rawUri);
  if (!fileName) return;

  const startedAt = Date.now();
  while (Date.now() - startedAt < MAX_FILE_ACTIVE_WAIT_MS) {
    let state = "";
    try {
      if (client.files?.get) {
        const meta = await client.files.get({ name: fileName });
        state = normalizeFileState(meta?.state);
      } else {
        const metaResp = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/${fileName}`, {
          method: "GET",
          headers: { "x-goog-api-key": apiKey },
          redirect: "error",
          signal: AbortSignal.timeout(15_000),
        });
        if (!metaResp.ok) return; // Proceed to download attempt if metadata endpoint isn't applicable
        const metaJson = (await metaResp.json().catch(() => ({}))) as FileMetadataLike;
        state = normalizeFileState(metaJson?.state);
      }
    } catch {
      return; // Non-fatal: let download step handle final error classification
    }

    if (!state || state === "ACTIVE") return;
    if (state === "FAILED") {
      throw new GeminiProviderError({
        kind: "transient",
        status: 502,
        failFast: false,
        retryable: true,
        fallbackModel: false,
      });
    }
    await sleepImpl(Math.min(pollIntervalMs, 2_000));
  }
}

export function buildEducationalVideoPrompt(
  options: GeminiVideoClipOptions,
  segmentContext?: { index: number; total: number; segmentDuration: number }
): string {
  const duration = segmentContext?.segmentDuration ?? clampSegmentDuration(options.durationSeconds ?? 8, Boolean(options.firstFrameUri && options.lastFrameUri));
  const aspect = options.aspectRatio ?? "16:9";
  const styleDesc =
    options.style === "real-life"
      ? "clean, well-lit classroom live-action educational documentary style"
      : "vibrant, child-friendly 2D/3D educational animation style with smooth camera motion";
  const language = options.language?.trim() || "English";

  const allScenes = options.scenes || [];
  let selectedScenes = allScenes.slice(0, 6);
  if (segmentContext && segmentContext.total > 1 && allScenes.length > 0) {
    const perSeg = Math.max(1, Math.ceil(allScenes.length / segmentContext.total));
    const start = Math.min(allScenes.length - 1, segmentContext.index * perSeg);
    selectedScenes = allScenes.slice(start, start + perSeg);
  }

  const sceneSummary = selectedScenes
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

  const continuityLine =
    segmentContext && segmentContext.total > 1
      ? segmentContext.index === 0
        ? `Multi-part lesson: This is part 1 of ${segmentContext.total}. Establish consistent characters, lighting, and setting.`
        : `Multi-part lesson: Continue seamlessly from the previous scene (part ${segmentContext.index + 1} of ${segmentContext.total}), preserving the exact same characters, setting, voice, and visual style.`
      : "";

  const lines = [
    `Create a ${duration}-second ${aspect} educational video clip with synchronized native audio.`,
    `Title: ${options.title.trim()}`,
    `Visual style: ${styleDesc}. Safe, classroom-ready, age-appropriate, no watermarks or garbled text.`,
    continuityLine,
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
  const anyErr = err as { status?: number; statusCode?: number; message?: string; code?: string } | undefined;
  const status = Number(anyErr?.status || anyErr?.statusCode || 0);
  const rawMessage = String(anyErr?.message || err || "Video generation failed");

  console.error("[GeminiVideo] Provider call failed", {
    model,
    status: status || undefined,
    code: anyErr?.code || undefined,
  });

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

async function generateSingleSegmentBuffer(
  options: GeminiVideoClipOptions,
  segmentDuration: number,
  segmentContext: { index: number; total: number; previousInteractionId?: string },
  deps: {
    apiKey: string;
    model: string;
    client: InteractionsClientLike;
    fetchImpl: typeof fetch;
    sleepImpl: (ms: number) => Promise<void>;
    pollIntervalMs: number;
    maxWaitMs: number;
  }
): Promise<GeminiVideoClipResult> {
  const { apiKey, model, client, fetchImpl, sleepImpl, pollIntervalMs, maxWaitMs } = deps;
  const aspectRatio = options.aspectRatio ?? "16:9";
  const resolution = options.resolution ?? "720p";

  const prompt = buildEducationalVideoPrompt(options, {
    index: segmentContext.index,
    total: segmentContext.total,
    segmentDuration,
  });

  // Official Gemini Omni 1.2 Flash response_format contract:
  // - duration MUST be a string with "s" suffix (e.g. "8s", "12s"), never duration_seconds
  // - delivery: "uri" recommended for videos > 4 MB (8s+ at 720p)
  const responseFormat: Record<string, unknown> = {
    type: "video",
    aspect_ratio: aspectRatio,
    duration: `${segmentDuration}s`,
    resolution,
  };
  if (segmentDuration >= 8) {
    responseFormat.delivery = "uri";
  }

  const createPayload: Record<string, unknown> = {
    model,
    input: prompt,
    response_format: responseFormat,
    background: true,
  };
  if (segmentContext.previousInteractionId) {
    createPayload.previous_interaction_id = segmentContext.previousInteractionId;
  }

  let interaction: InteractionLike;
  try {
    interaction = await client.interactions.create(createPayload);
  } catch (err) {
    reportGeminiFailure(err, model);
  }

  const startedAt = Date.now();
  while (interaction.status === "in_progress" || interaction.status === "requires_action") {
    if (Date.now() - startedAt >= maxWaitMs) {
      console.error("[GeminiVideo] Polling timed out", { model, segment: segmentContext.index + 1 });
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

  if (interaction.status && interaction.status !== "completed") {
    console.error("[GeminiVideo] Interaction did not complete", {
      model,
      status: interaction.status,
      code: interaction.error?.code,
    });
    throw new GeminiProviderError({
      kind: "transient",
      status: 502,
      failFast: false,
      retryable: true,
      fallbackModel: false,
    });
  }

  const videoOutput = extractVideoFromInteraction(interaction);
  if (!videoOutput) {
    console.error("[GeminiVideo] Completed interaction had no video payload", {
      model,
      hasOutputVideo: Boolean(interaction.output_video),
      stepsCount: Array.isArray(interaction.steps) ? interaction.steps.length : 0,
      outputsCount: Array.isArray(interaction.outputs) ? interaction.outputs.length : 0,
    });
    throw new GeminiProviderError({
      kind: "transient",
      status: 502,
      failFast: false,
      retryable: true,
      fallbackModel: false,
    });
  }

  const mimeType = videoOutput.mime_type || "video/mp4";

  // Inline base64 fallback (works for both output_video.data and steps[].content[].data)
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
    return { buffer, mimeType, model, interactionId: interaction.id, durationSeconds: segmentDuration };
  }

  // URI delivery (recommended for clips > 4 MB): validate host, wait for ACTIVE, download via x-goog-api-key header
  const mediaUri = videoOutput.uri || videoOutput.file_uri;
  if (mediaUri) {
    if (!isAllowedGoogleMediaUri(mediaUri)) {
      throw new Error("Refused untrusted media download URI from video provider");
    }

    await waitForFileActiveIfNeeded(mediaUri, client, apiKey, fetchImpl, sleepImpl, pollIntervalMs);

    const resp = await fetchImpl(mediaUri, {
      method: "GET",
      headers: { "x-goog-api-key": apiKey },
      redirect: "error",
      signal: AbortSignal.timeout(90_000),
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
      durationSeconds: segmentDuration,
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

async function stitchSegmentsWithFfmpeg(
  segmentPaths: string[],
  outputPath: string,
  targetSeconds: number
): Promise<void> {
  const workDir = path.dirname(segmentPaths[0]);
  const concatFile = path.join(workDir, "concat.txt");
  const concatBody = segmentPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n") + "\n";
  await fs.promises.writeFile(concatFile, concatBody, "utf8");

  await new Promise<void>((resolve, reject) => {
    ffmpeg()
      .input(concatFile)
      .inputOptions(["-f", "concat", "-safe", "0"])
      .outputOptions([
        "-t", String(targetSeconds),
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-profile:v", "high",
        "-c:a", "aac",
        "-b:a", "128k",
        "-movflags", "+faststart",
      ])
      .output(outputPath)
      .on("end", () => resolve())
      .on("error", (err) => reject(err))
      .run();
  });
}

export async function generateGeminiVideoToFile(
  options: GeminiVideoClipOptions,
  outputFilePath: string,
  deps: GeminiVideoDeps = {}
): Promise<GeminiVideoFileResult> {
  const apiKey = deps.apiKey ?? process.env.GEMINI_API_KEY;
  const model = deps.model ?? process.env.GEMINI_VIDEO_MODEL ?? DEFAULT_GEMINI_VIDEO_MODEL;
  const requestedTotal: AllowedAiVideoDuration = options.durationSeconds ?? 8;
  const hasDualFrames = Boolean(options.firstFrameUri && options.lastFrameUri);
  const segmentDurations = planVideoSegments(requestedTotal, hasDualFrames);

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
  const stitchImpl = deps.stitchSegmentsImpl ?? stitchSegmentsWithFfmpeg;

  await fs.promises.mkdir(path.dirname(outputFilePath), { recursive: true, mode: 0o700 });

  // Single-segment fast path
  if (segmentDurations.length === 1) {
    deps.onProgress?.({
      stage: `Generating ${segmentDurations[0]}s AI motion clip...`,
      percent: 20,
      segment: 1,
      totalSegments: 1,
    });
    const seg = await generateSingleSegmentBuffer(
      options,
      segmentDurations[0],
      { index: 0, total: 1, previousInteractionId: options.previousInteractionId },
      { apiKey, model, client, fetchImpl, sleepImpl, pollIntervalMs, maxWaitMs }
    );
    await fs.promises.writeFile(outputFilePath, seg.buffer, { mode: 0o600 });
    deps.onProgress?.({ stage: "Finalizing MP4...", percent: 95, segment: 1, totalSegments: 1 });
    return {
      filePath: outputFilePath,
      fileSize: seg.buffer.length,
      mimeType: seg.mimeType,
      model: seg.model,
      interactionId: seg.interactionId,
      durationSeconds: seg.durationSeconds,
      segments: 1,
    };
  }

  // Multi-segment (30s / 60s) disk-backed chaining + FFmpeg stitching
  const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), `bb-ai-vid-${randomUUID().slice(0, 8)}-`));
  const segmentPaths: string[] = [];
  let prevInteractionId = options.previousInteractionId;
  let lastInteractionId = "";

  try {
    for (let i = 0; i < segmentDurations.length; i++) {
      const segSec = segmentDurations[i];
      const basePercent = Math.round(10 + (i / segmentDurations.length) * 70);
      deps.onProgress?.({
        stage: `Generating AI clip segment ${i + 1} of ${segmentDurations.length} (${segSec}s)...`,
        percent: basePercent,
        segment: i + 1,
        totalSegments: segmentDurations.length,
      });

      const seg = await generateSingleSegmentBuffer(
        options,
        segSec,
        { index: i, total: segmentDurations.length, previousInteractionId: prevInteractionId },
        { apiKey, model, client, fetchImpl, sleepImpl, pollIntervalMs, maxWaitMs }
      );
      prevInteractionId = seg.interactionId;
      lastInteractionId = seg.interactionId;

      const segPath = path.join(workDir, `seg_${String(i).padStart(2, "0")}.mp4`);
      await fs.promises.writeFile(segPath, seg.buffer, { mode: 0o600 });
      segmentPaths.push(segPath);
    }

    deps.onProgress?.({
      stage: "Stitching segments into mobile-ready MP4...",
      percent: 85,
      segment: segmentDurations.length,
      totalSegments: segmentDurations.length,
    });

    await stitchImpl(segmentPaths, outputFilePath, requestedTotal);
    const stat = await fs.promises.stat(outputFilePath);
    deps.onProgress?.({ stage: "Video ready!", percent: 100, segment: segmentDurations.length, totalSegments: segmentDurations.length });

    return {
      filePath: outputFilePath,
      fileSize: stat.size,
      mimeType: "video/mp4",
      model,
      interactionId: lastInteractionId,
      durationSeconds: requestedTotal,
      segments: segmentDurations.length,
    };
  } finally {
    await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function generateGeminiVideoClip(
  options: GeminiVideoClipOptions,
  deps: GeminiVideoDeps = {}
): Promise<GeminiVideoClipResult> {
  const apiKey = deps.apiKey ?? process.env.GEMINI_API_KEY;
  const model = deps.model ?? process.env.GEMINI_VIDEO_MODEL ?? DEFAULT_GEMINI_VIDEO_MODEL;
  const hasDualFrames = Boolean(options.firstFrameUri && options.lastFrameUri);
  const segDuration = clampSegmentDuration(options.durationSeconds ?? 8, hasDualFrames);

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

  return generateSingleSegmentBuffer(
    options,
    segDuration,
    { index: 0, total: 1, previousInteractionId: options.previousInteractionId },
    { apiKey, model, client, fetchImpl, sleepImpl, pollIntervalMs, maxWaitMs }
  );
}
