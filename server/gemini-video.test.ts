import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_GEMINI_VIDEO_MODEL,
  buildEducationalVideoPrompt,
  generateGeminiVideoClip,
} from "./geminiVideoService";
import { GeminiProviderError } from "./gemini-errors";

test("buildEducationalVideoPrompt includes duration, aspect ratio, language, and storyboard scenes", () => {
  const prompt = buildEducationalVideoPrompt({
    title: "How Plants Make Food",
    prompt: "Photosynthesis for Grade 5",
    durationSeconds: 8,
    aspectRatio: "16:9",
    style: "animation",
    language: "English",
    scenes: [
      { description: "Sunlight hits green leaves", dialogue: "Sunlight gives plants energy!", action: "Camera zooms into a leaf" },
    ],
  });
  assert.match(prompt, /8-second 16:9/);
  assert.match(prompt, /How Plants Make Food/);
  assert.match(prompt, /Sunlight hits green leaves/);
  assert.match(prompt, /Sunlight gives plants energy!/);
});

test("generateGeminiVideoClip polls background gemini-omni-1.2-flash interaction and returns inline MP4", async () => {
  const fakeMp4 = Buffer.from("ftypisom-fake-mp4-bytes");
  let createParams: Record<string, unknown> | undefined;
  let pollCount = 0;

  const result = await generateGeminiVideoClip(
    { title: "Water Cycle", durationSeconds: 5, aspectRatio: "16:9" },
    {
      apiKey: "test-key",
      pollIntervalMs: 1,
      sleepImpl: async () => {},
      createClient: () => ({
        interactions: {
          create: async (params) => {
            createParams = params;
            return { id: "int_123", status: "in_progress" };
          },
          get: async (id) => {
            assert.equal(id, "int_123");
            pollCount++;
            if (pollCount === 1) return { id, status: "in_progress" };
            return {
              id,
              status: "completed",
              outputs: [{ type: "video", mime_type: "video/mp4", data: fakeMp4.toString("base64") }],
            };
          },
        },
      }),
    }
  );

  assert.equal(createParams?.model, DEFAULT_GEMINI_VIDEO_MODEL);
  assert.equal(createParams?.background, true);
  assert.deepEqual(createParams?.response_modalities, ["video"]);
  assert.equal(pollCount, 2);
  assert.equal(result.mimeType, "video/mp4");
  assert.equal(result.interactionId, "int_123");
  assert.deepEqual(result.buffer, fakeMp4);
});

test("generateGeminiVideoClip fetches allowlisted Google media URI with x-goog-api-key header and blocks untrusted URIs", async () => {
  const fakeMp4 = Buffer.from("ftypmp42-uri-video");
  let fetchedUrl = "";
  let fetchedHeaders: Record<string, string> = {};

  const ok = await generateGeminiVideoClip(
    { title: "Solar System", durationSeconds: 8 },
    {
      apiKey: "secret-header-key",
      sleepImpl: async () => {},
      createClient: () => ({
        interactions: {
          create: async () => ({
            id: "int_uri_1",
            status: "completed",
            outputs: [{
              type: "video",
              mime_type: "video/mp4",
              uri: "https://generativelanguage.googleapis.com/v1beta/files/vid123:download",
            }],
          }),
          get: async () => { throw new Error("should not poll"); },
        },
      }),
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        fetchedUrl = String(url);
        fetchedHeaders = (init?.headers as Record<string, string>) || {};
        return new Response(fakeMp4, { status: 200, headers: { "Content-Type": "video/mp4" } });
      }) as typeof fetch,
    }
  );

  assert.equal(fetchedUrl.includes("?key="), false, "must never put API key in URI query string");
  assert.equal(fetchedHeaders["x-goog-api-key"], "secret-header-key");
  assert.deepEqual(ok.buffer, fakeMp4);

  await assert.rejects(
    () =>
      generateGeminiVideoClip(
        { title: "SSRF Guard", durationSeconds: 5 },
        {
          apiKey: "secret-header-key",
          createClient: () => ({
            interactions: {
              create: async () => ({
                id: "int_ssrf",
                status: "completed",
                outputs: [{ type: "video", uri: "http://169.254.169.254/latest/meta-data/" }],
              }),
              get: async () => { throw new Error("should not poll"); },
            },
          }),
        }
      ),
    (err: unknown) => err instanceof Error && /untrusted media download URI/i.test(err.message)
  );
});

test("generateGeminiVideoClip classifies 403 and missing-key errors cleanly", async () => {
  await assert.rejects(
    () => generateGeminiVideoClip({ title: "Missing Key" }, { apiKey: "" }),
    (err: unknown) => err instanceof GeminiProviderError && err.kind === "access_denied"
  );

  await assert.rejects(
    () =>
      generateGeminiVideoClip(
        { title: "Denied Key" },
        {
          apiKey: "bad-key",
          createClient: () => ({
            interactions: {
              create: async () => {
                const e: any = new Error("API_KEY_INVALID: access denied");
                e.status = 403;
                throw e;
              },
              get: async () => { throw new Error("should not poll"); },
            },
          }),
        }
      ),
    (err: unknown) => err instanceof GeminiProviderError && err.kind === "access_denied"
  );
});

test("POST /api/video/generate-ai-clip is authenticated, rate-limited, and Premium/Founder gated", () => {
  const routes = fs.readFileSync(path.resolve("server/routes.ts"), "utf8");
  assert.match(routes, /app\.post\("\/api\/video\/generate-ai-clip",\s*isAuthenticated,\s*aiVideoClipLimiter/);
  assert.match(routes, /requiresPremium:\s*true/);
});
