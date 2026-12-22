import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_GEMINI_VIDEO_MODEL,
  buildEducationalVideoPrompt,
  clampSegmentDuration,
  extractVideoFromInteraction,
  generateGeminiVideoClip,
  generateGeminiVideoToFile,
  planVideoSegments,
} from "./geminiVideoService";
import { VideoExportJobManager } from "./videoExportJobs";
import { GeminiProviderError } from "./gemini-errors";

test("buildEducationalVideoPrompt includes duration, aspect ratio, language, audio, and storyboard scenes", () => {
  const prompt = buildEducationalVideoPrompt({
    title: "How Plants Make Food",
    prompt: "Photosynthesis for Grade 5",
    durationSeconds: 8,
    aspectRatio: "16:9",
    style: "animation",
    language: "English",
    includeNarration: true,
    includeMusic: true,
    includeSubtitles: true,
    voice: "nova",
    scenes: [
      { description: "Sunlight hits green leaves", dialogue: "Sunlight gives plants energy!", action: "Camera zooms into a leaf" },
    ],
  });
  assert.match(prompt, /8-second 16:9/);
  assert.match(prompt, /How Plants Make Food/);
  assert.match(prompt, /Sunlight hits green leaves/);
  assert.match(prompt, /Sunlight gives plants energy!/);
  assert.match(prompt, /Background music: Add soft/);
  assert.match(prompt, /Subtitles: Display clean/);
});

test("clampSegmentDuration and planVideoSegments enforce 10s cap for first+last frame interpolation", () => {
  assert.equal(clampSegmentDuration(12, false), 12);
  assert.equal(clampSegmentDuration(15, false), 15);
  assert.equal(clampSegmentDuration(12, true), 10);
  assert.equal(clampSegmentDuration(15, true), 10);
  assert.equal(clampSegmentDuration(2, false), 3);

  assert.deepEqual(planVideoSegments(8, false), [8]);
  assert.deepEqual(planVideoSegments(12, true), [10]);
  assert.deepEqual(planVideoSegments(30, false), [10, 10, 10]);
  assert.deepEqual(planVideoSegments(60, false), [15, 15, 15, 15]);
  assert.deepEqual(planVideoSegments(60, true), [10, 10, 10, 10, 10, 10]);
});

test("extractVideoFromInteraction supports official output_video, steps model_output, and legacy outputs", () => {
  const fromHelper = extractVideoFromInteraction({
    id: "i1",
    output_video: { type: "video", mime_type: "video/mp4", data: "AAAA" },
  });
  assert.equal(fromHelper?.data, "AAAA");

  const fromSteps = extractVideoFromInteraction({
    id: "i2",
    steps: [
      { type: "user_input", content: [{ type: "text", text: "hi" }] },
      { type: "model_output", content: [{ type: "video", mime_type: "video/mp4", uri: "https://generativelanguage.googleapis.com/v1beta/files/v1:download" }] },
    ],
  });
  assert.match(fromSteps?.uri || "", /files\/v1:download/);

  const fromLegacy = extractVideoFromInteraction({
    id: "i3",
    outputs: [{ type: "video", mime_type: "video/mp4", data: "BBBB" }],
  });
  assert.equal(fromLegacy?.data, "BBBB");
});

test("generateGeminiVideoClip sends official response_format.duration ('Xs'), delivery:'uri' for >=8s, and caps dual-frame at '10s'", async () => {
  const fakeMp4 = Buffer.from("ftypisom-fake-mp4-bytes");
  const seenParams: Array<Record<string, unknown>> = [];
  let pollCount = 0;

  const result = await generateGeminiVideoClip(
    {
      title: "Water Cycle",
      durationSeconds: 12,
      aspectRatio: "9:16",
      firstFrameUri: "https://generativelanguage.googleapis.com/v1beta/files/start",
      lastFrameUri: "https://generativelanguage.googleapis.com/v1beta/files/end",
    },
    {
      apiKey: "test-key",
      pollIntervalMs: 1,
      sleepImpl: async () => {},
      createClient: () => ({
        interactions: {
          create: async (params) => {
            seenParams.push(params);
            return { id: "int_123", status: "in_progress" };
          },
          get: async (id) => {
            assert.equal(id, "int_123");
            pollCount++;
            if (pollCount === 1) return { id, status: "in_progress" };
            return {
              id,
              status: "completed",
              steps: [
                {
                  type: "model_output",
                  content: [{ type: "video", mime_type: "video/mp4", data: fakeMp4.toString("base64") }],
                },
              ],
            };
          },
        },
      }),
    }
  );

  const rf = seenParams[0]?.response_format as Record<string, unknown>;
  assert.equal(seenParams[0]?.model, DEFAULT_GEMINI_VIDEO_MODEL);
  assert.equal(seenParams[0]?.background, true);
  assert.equal(rf.type, "video");
  assert.equal(rf.aspect_ratio, "9:16");
  assert.equal(rf.duration, "10s", "dual-frame interpolation must cap at '10s'");
  assert.equal("duration_seconds" in rf, false, "must never send duration_seconds");
  assert.equal(rf.delivery, "uri", "clips >= 8s must request delivery: 'uri'");
  assert.equal(pollCount, 2);
  assert.deepEqual(result.buffer, fakeMp4);
});

test("generateGeminiVideoClip polls file state until ACTIVE, downloads with x-goog-api-key header, and blocks untrusted URIs", async () => {
  const fakeMp4 = Buffer.from("ftypmp42-uri-video");
  let fetchedUrl = "";
  let fetchedHeaders: Record<string, string> = {};
  let fileStatePolls = 0;

  const ok = await generateGeminiVideoClip(
    { title: "Solar System", durationSeconds: 12 },
    {
      apiKey: "secret-header-key",
      pollIntervalMs: 1,
      sleepImpl: async () => {},
      createClient: () => ({
        interactions: {
          create: async () => ({
            id: "int_uri_1",
            status: "completed",
            output_video: {
              type: "video",
              mime_type: "video/mp4",
              uri: "https://generativelanguage.googleapis.com/v1beta/files/vid123:download",
            },
          }),
          get: async () => { throw new Error("should not poll interaction"); },
        },
        files: {
          get: async ({ name }) => {
            assert.equal(name, "files/vid123");
            fileStatePolls++;
            return { name, state: fileStatePolls < 2 ? "PROCESSING" : "ACTIVE" };
          },
        },
      }),
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        fetchedUrl = String(url);
        fetchedHeaders = (init?.headers as Record<string, string>) || {};
        return new Response(fakeMp4, { status: 200, headers: { "Content-Type": "video/mp4" } });
      }) as typeof fetch,
    }
  );

  assert.equal(fileStatePolls, 2, "must poll file metadata until ACTIVE");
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
                output_video: { type: "video", uri: "http://169.254.169.254/latest/meta-data/" },
              }),
              get: async () => { throw new Error("should not poll"); },
            },
          }),
        }
      ),
    (err: unknown) => err instanceof Error && /untrusted media download URI/i.test(err.message)
  );
});

test("generateGeminiVideoToFile chains 30s multi-segment clips with previous_interaction_id and stitches to disk", async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "bb-vid-test-"));
  const outPath = path.join(tmpDir, "lesson-30s.mp4");
  const prevIds: Array<unknown> = [];
  const durations: Array<unknown> = [];
  const stages: string[] = [];
  let segNum = 0;

  try {
    const res = await generateGeminiVideoToFile(
      {
        title: "Letter A Phonics Song",
        durationSeconds: 30,
        aspectRatio: "16:9",
        scenes: [
          { description: "Scene 1", dialogue: "A is for Apple" },
          { description: "Scene 2", dialogue: "A is for Ant" },
          { description: "Scene 3", dialogue: "A is for Alligator" },
        ],
      },
      outPath,
      {
        apiKey: "test-key",
        sleepImpl: async () => {},
        onProgress: (p) => stages.push(p.stage),
        createClient: () => ({
          interactions: {
            create: async (params) => {
              segNum++;
              prevIds.push(params.previous_interaction_id ?? null);
              durations.push((params.response_format as any)?.duration);
              return {
                id: `int_seg_${segNum}`,
                status: "completed",
                output_video: {
                  type: "video",
                  mime_type: "video/mp4",
                  data: Buffer.from(`seg-${segNum}-mp4`).toString("base64"),
                },
              };
            },
            get: async () => { throw new Error("not needed"); },
          },
        }),
        stitchSegmentsImpl: async (segmentPaths, outputPath, targetSeconds) => {
          assert.equal(segmentPaths.length, 3);
          assert.equal(targetSeconds, 30);
          const combined = Buffer.concat(
            await Promise.all(segmentPaths.map((p) => fs.promises.readFile(p)))
          );
          await fs.promises.writeFile(outputPath, combined);
        },
      }
    );

    assert.equal(res.segments, 3);
    assert.equal(res.durationSeconds, 30);
    assert.deepEqual(prevIds, [null, "int_seg_1", "int_seg_2"]);
    assert.deepEqual(durations, ["10s", "10s", "10s"]);
    assert.ok(stages.some((s) => /segment 2 of 3/i.test(s)));
    const finalBytes = await fs.promises.readFile(outPath, "utf8");
    assert.equal(finalBytes, "seg-1-mp4seg-2-mp4seg-3-mp4");
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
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

test("VideoExportJobManager enforces owner isolation, per-user concurrency, and TTL disk cleanup", async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "bb-jobs-test-"));
  const mgr = new VideoExportJobManager({ baseDir: tmpDir, ttlMs: 100, startSweeper: false });

  try {
    const job = mgr.createJob("user-A", "slideshow", "lesson.mp4");
    assert.equal(mgr.hasActiveJob("user-A"), true);
    assert.throws(() => mgr.createJob("user-A", "ai-clip", "clip.mp4"), /ACTIVE_EXPORT_IN_PROGRESS/);

    // User B cannot see User A's job
    assert.equal(mgr.getJobForUser(job.id, "user-B"), null);
    assert.ok(mgr.getJobForUser(job.id, "user-A"));

    const filePath = await mgr.allocateOutputPath(job.id);
    await fs.promises.writeFile(filePath, Buffer.from("fake-mp4-data"));
    mgr.completeJob(job.id, filePath, 13, "video/mp4");

    assert.equal(mgr.hasActiveJob("user-A"), false);
    const pub = mgr.toPublic(mgr.getJobForUser(job.id, "user-A")!);
    assert.equal(pub.status, "completed");
    assert.match(pub.downloadUrl || "", /\/api\/video\/exports\/.+\/download$/);
    assert.match(pub.previewUrl || "", /\?inline=1$/);

    // Expired sweep removes job and deletes disk file
    const removed = await mgr.sweepExpired(Date.now() + 500);
    assert.equal(removed, 1);
    assert.equal(fs.existsSync(filePath), false);
  } finally {
    mgr.stop();
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});

test("Async video export routes are authenticated, rate-limited, and Premium/Founder gated", () => {
  const routes = fs.readFileSync(path.resolve("server/routes.ts"), "utf8");
  assert.match(routes, /app\.post\("\/api\/video\/exports\/start",\s*isAuthenticated,\s*exportLimiter/);
  assert.match(routes, /app\.get\("\/api\/video\/exports\/:jobId",\s*isAuthenticated/);
  assert.match(routes, /app\.get\("\/api\/video\/exports\/:jobId\/download",\s*isAuthenticated/);
  assert.match(routes, /res\.sendFile\(job\.filePath\)/);
  assert.match(routes, /requiresPremium:\s*true/);
});
