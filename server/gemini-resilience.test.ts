import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  classifyGeminiResponse,
  GeminiProviderError,
  sanitizeTeacherError,
  formatSupportRef,
} from "./gemini-errors";
import { createGeminiTextClient } from "./geminiTextService";
import { createGeminiImageGenerator } from "./geminiImageService";
import { generationFetch } from "./generation-fetch";
import { runGeneration } from "./generation-budget";
import {
  ALERT_WINDOW_MS,
  enqueueServiceAlert,
  serviceAlertEmail,
  type ServiceAlert,
} from "./service-alerts";
import { JobQueue } from "./jobQueue";

const nowAt = "2026-12-08T10:00:00.000Z";
const nowMs = Date.parse(nowAt);
const noSleep = async () => {};

function tempDir(t: any) {
  mkdirSync("generated-artifacts", { recursive: true });
  const dir = mkdtempSync(path.resolve("generated-artifacts/gemini-resilience-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function tinyPngBase64(edge = 64): Promise<string> {
  const buf = await sharp({
    create: { width: edge, height: edge, channels: 3, background: "#2563eb" },
  })
    .png()
    .toBuffer();
  return buf.toString("base64");
}

test("classifies 403 reasons, credit exhaustion, model 404/403, 429 rate limits, 5xx, and 400 distinctly", () => {
  // Global 403 service permission denial (matches earlier production failure)
  const prod403 = classifyGeminiResponse(403, {
    error: { code: 403, status: "PERMISSION_DENIED", message: "Permission denied on the service" },
  });
  assert.equal(prod403.kind, "access_denied");
  assert.equal(prod403.accessReason, "permission_denied");
  assert.equal(prod403.failFast, true);
  assert.equal(prod403.fallbackModel, false);

  // Disabled Generative Language API
  const disabled = classifyGeminiResponse(403, {
    error: {
      code: 403,
      status: "PERMISSION_DENIED",
      message: "Generative Language API has not been used in project 123 before or it is disabled.",
      details: [{ reason: "SERVICE_DISABLED" }],
    },
  });
  assert.equal(disabled.kind, "access_denied");
  assert.equal(disabled.accessReason, "service_disabled");
  assert.equal(disabled.failFast, true);

  // Restricted API key
  const restricted = classifyGeminiResponse(403, {
    error: {
      code: 403,
      message: "Requests to this API generativelanguage.googleapis.com are blocked.",
      details: [{ reason: "API_KEY_SERVICE_BLOCKED" }],
    },
  });
  assert.equal(restricted.kind, "access_denied");
  assert.equal(restricted.accessReason, "api_key_restricted");
  assert.equal(restricted.failFast, true);

  // Invalid API key on 400 or 401
  const badKey400 = classifyGeminiResponse(400, {
    error: { code: 400, message: "API key not valid. Please pass a valid API key.", details: [{ reason: "API_KEY_INVALID" }] },
  });
  assert.equal(badKey400.kind, "access_denied");
  assert.equal(badKey400.accessReason, "api_key_invalid");
  assert.equal(badKey400.failFast, true);

  const badKey401 = classifyGeminiResponse(401, {
    error: { code: 401, status: "UNAUTHENTICATED", message: "Request had invalid authentication credentials." },
  });
  assert.equal(badKey401.kind, "access_denied");
  assert.equal(badKey401.accessReason, "api_key_invalid");
  assert.equal(badKey401.failFast, true);

  // Explicit credit/billing exhaustion takes precedence over generic 403/429
  const billing403 = classifyGeminiResponse(403, {
    error: { code: 403, details: [{ reason: "BILLING_DISABLED" }], message: "Billing is disabled" },
  });
  assert.equal(billing403.kind, "credit_exhausted");
  assert.equal(billing403.creditReason, "billing_disabled");
  assert.equal(billing403.failFast, true);

  const credit402 = classifyGeminiResponse(402, {
    error: { message: "Your credit balance is exhausted" },
  });
  assert.equal(credit402.kind, "credit_exhausted");
  assert.equal(credit402.creditReason, "insufficient_credit");
  assert.equal(credit402.failFast, true);

  // Model-specific 404 and model-specific 403 allow fallback
  const model404 = classifyGeminiResponse(404, {
    error: { code: 404, status: "NOT_FOUND", message: "models/gemini-2.0-flash-lite is not found for API version v1beta" },
  });
  assert.equal(model404.kind, "model_unavailable");
  assert.equal(model404.failFast, false);
  assert.equal(model404.fallbackModel, true);

  const model403 = classifyGeminiResponse(403, {
    error: { code: 403, message: "Access to model gemini-3.1-flash-lite is not enabled for this tier." },
  });
  assert.equal(model403.kind, "model_unavailable");
  assert.equal(model403.failFast, false);
  assert.equal(model403.fallbackModel, true);

  // Ordinary 429 rate limit is retryable, not access_denied or credit_exhausted
  const rate429 = classifyGeminiResponse(429, {
    error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "You exceeded your current quota, please check your plan and billing details." },
  });
  assert.equal(rate429.kind, "rate_limited");
  assert.equal(rate429.failFast, false);
  assert.equal(rate429.retryable, true);

  // Transient 5xx
  for (const status of [500, 502, 503, 504]) {
    const t = classifyGeminiResponse(status, { error: { message: "Service temporarily unavailable" } });
    assert.equal(t.kind, "transient");
    assert.equal(t.retryable, true);
    assert.equal(t.failFast, false);
  }

  // Non-key 400 invalid request fails fast
  const badReq = classifyGeminiResponse(400, {
    error: { code: 400, status: "INVALID_ARGUMENT", message: "Request payload size exceeds the limit" },
  });
  assert.equal(badReq.kind, "invalid_request");
  assert.equal(badReq.failFast, true);
});

test("text client fails fast on global 403/401/billing/400 and never burns fallback models", async () => {
  for (const scenario of [
    { status: 403, body: { error: { code: 403, status: "PERMISSION_DENIED", message: "Permission denied on the service" } }, expectedKind: "access_denied" },
    { status: 401, body: { error: { code: 401, status: "UNAUTHENTICATED", message: "Invalid key" } }, expectedKind: "access_denied" },
    { status: 403, body: { error: { code: 403, details: [{ reason: "BILLING_DISABLED" }] } }, expectedKind: "credit_exhausted" },
    { status: 400, body: { error: { code: 400, status: "INVALID_ARGUMENT", message: "Bad request" } }, expectedKind: "invalid_request" },
  ]) {
    let calls = 0;
    const alerts: ServiceAlert[] = [];
    const client = createGeminiTextClient({
      getApiKey: () => "test-key",
      request: async () => {
        calls++;
        return Response.json(scenario.body, { status: scenario.status });
      },
      report: (e) => alerts.push(e),
      sleep: noSleep,
    });
    await assert.rejects(
      () => client({ messages: [{ role: "user", content: "Create a weather lesson" }] }),
      (err: any) => {
        assert.ok(err instanceof GeminiProviderError);
        assert.equal(err.kind, scenario.expectedKind);
        assert.ok(!err.message.includes("Permission denied on the service"));
        assert.ok(!err.message.includes("Gemini 403"));
        return true;
      },
    );
    assert.equal(calls, 1, `Expected 1 call for ${scenario.expectedKind}`);
    if (scenario.expectedKind === "access_denied") {
      assert.equal(alerts.length, 1);
      assert.equal(alerts[0].kind, "api-access");
    } else if (scenario.expectedKind === "credit_exhausted") {
      assert.equal(alerts.length, 1);
      assert.equal(alerts[0].kind, "api-credit");
    } else {
      assert.equal(alerts.length, 0);
    }
  }
});

test("text client honors opts.model, falls back on mixed model availability, and retries bounded 429/5xx", async () => {
  const visited: string[] = [];
  const alerts: ServiceAlert[] = [];
  const client = createGeminiTextClient({
    getApiKey: () => "test-key",
    request: async (input) => {
      const url = String(input);
      const model = url.match(/\/models\/([^:]+):/)?.[1] || "";
      visited.push(model);
      if (model === "gemini-2.0-flash-lite") {
        return Response.json({ error: { code: 404, status: "NOT_FOUND", message: "models/gemini-2.0-flash-lite is not found" } }, { status: 404 });
      }
      if (model === "gemini-2.5-flash" && visited.filter((m) => m === "gemini-2.5-flash").length === 1) {
        return Response.json({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Rate limit exceeded" } }, { status: 429 });
      }
      return Response.json({ candidates: [{ content: { parts: [{ text: "Weather presentation ready" }] } }] });
    },
    report: (e) => alerts.push(e),
    sleep: noSleep,
  });

  const result = await client({
    model: "gemini-2.0-flash-lite",
    messages: [{ role: "user", content: "Suggest 6 key points" }],
  });
  assert.equal(result.choices[0].message.content, "Weather presentation ready");
  assert.deepEqual(visited, ["gemini-2.0-flash-lite", "gemini-2.5-flash", "gemini-2.5-flash"]);
  assert.equal(alerts.length, 0, "Ordinary 404 and 429 must not trigger founder alerts");
});

test("text client emits api-access alert and fails fast when GEMINI_API_KEY is missing", async () => {
  let networkCalls = 0;
  const alerts: ServiceAlert[] = [];
  const client = createGeminiTextClient({
    getApiKey: () => "",
    request: async () => {
      networkCalls++;
      return Response.json({});
    },
    report: (e) => alerts.push(e),
    sleep: noSleep,
  });

  await assert.rejects(
    () =>
      runGeneration(
        () => client({ messages: [{ role: "user", content: "Secret teacher prompt" }] }),
        { jobId: "12345678-1234-1234-1234-123456789abc", contentType: "presentation" },
      ),
    (err: any) => err instanceof GeminiProviderError && err.kind === "access_denied" && err.accessReason === "api_key_invalid",
  );
  assert.equal(networkCalls, 0);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, "api-access");
  assert.equal(JSON.stringify(alerts).includes("Secret teacher prompt"), false);
});

test("image client fails fast on global 403/billing without burning fallback models and keeps 4K fidelity", async () => {
  let calls = 0;
  const alerts: ServiceAlert[] = [];
  const generate = createGeminiImageGenerator({
    getApiKey: () => "test-image-key",
    request: async () => {
      calls++;
      return Response.json(
        { error: { code: 403, status: "PERMISSION_DENIED", message: "Permission denied on the service" } },
        { status: 403 },
      );
    },
    report: (e) => alerts.push(e),
    sleep: noSleep,
  });

  await assert.rejects(
    () => generate("A sunny classroom", undefined, Date.now() + 30_000, { imageSize: "4K", aspectRatio: "16:9" }),
    (err: any) => err instanceof GeminiProviderError && err.kind === "access_denied",
  );
  assert.equal(calls, 1, "Global 403 must fail fast on the first image model");
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, "api-access");

  // Mixed model availability: first model 404, second succeeds with valid 4K PNG
  const bigPng = await tinyPngBase64(3840);
  const visited: string[] = [];
  const generateWithFallback = createGeminiImageGenerator({
    getApiKey: () => "test-image-key",
    request: async (input) => {
      const model = String(input).match(/\/models\/([^:]+):/)?.[1] || "";
      visited.push(model);
      if (visited.length === 1) {
        return Response.json({ error: { code: 404, status: "NOT_FOUND", message: "model not found" } }, { status: 404 });
      }
      return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: bigPng } }] } }] });
    },
    report: () => {},
    sleep: noSleep,
  });
  const ok = await generateWithFallback("A sunny classroom", undefined, Date.now() + 30_000, { imageSize: "4K" });
  assert.equal(ok.data[0].b64_json, bigPng);
  assert.deepEqual(visited, ["gemini-3.1-flash-image", "gemini-3.1-flash-image-preview"]);
});

test("founder api-access alerts deduplicate separately from api-credit and strip private details", async (t) => {
  const dir = tempDir(t);
  const accessEvent: ServiceAlert = {
    kind: "api-access",
    at: nowAt,
    provider: "Gemini",
    reason: "permission_denied",
    contentType: "presentation",
    jobId: "12345678-1234-1234-1234-123456789abc",
  };
  const creditEvent: ServiceAlert = {
    kind: "api-credit",
    at: nowAt,
    provider: "Gemini",
    reason: "billing_disabled",
    contentType: "presentation",
    jobId: "12345678-1234-1234-1234-123456789abc",
  };

  // Inject forbidden fields to confirm strict allowlist stripping
  const polluted = {
    ...accessEvent,
    prompt: "Teacher private student names",
    apiKey: "AIzaSecretValue",
    rawError: "Gemini 403: Permission denied on the service",
    recipient: "attacker@example.com",
  } as any;

  assert.equal(enqueueServiceAlert(polluted, dir, nowMs), true);
  assert.equal(enqueueServiceAlert(accessEvent, dir, nowMs + 1000), false, "Duplicate api-access within 30m window must deduplicate");
  assert.equal(enqueueServiceAlert(creditEvent, dir, nowMs + 2000), true, "api-credit must deduplicate separately from api-access");
  assert.equal(enqueueServiceAlert(accessEvent, dir, nowMs + ALERT_WINDOW_MS), true, "Next 30m window allows a fresh api-access alert");

  const stored = readdirSync(dir)
    .filter((f) => f.endsWith(".pending"))
    .map((f) => readFileSync(path.join(dir, f), "utf8"))
    .join("\n");
  assert.ok(!stored.includes("Teacher private student names"));
  assert.ok(!stored.includes("AIzaSecretValue"));
  assert.ok(!stored.includes("attacker@example.com"));
  assert.ok(!stored.includes("Gemini 403"));

  const email = serviceAlertEmail(accessEvent);
  assert.match(email.subject, /access or configuration blocked/i);
  assert.match(email.text, /separate from credit exhaustion and ordinary rate limits/i);
  assert.match(email.text, /12345678-1234-1234-1234-123456789abc/);
  assert.ok(!email.text.includes("AIzaSecretValue"));
});

test("generationFetch emits api-access on 403/401, api-credit on billing/credit, and nothing on 429/404/503", async () => {
  const events: ServiceAlert[] = [];
  const url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=secret-key-xyz";

  await runGeneration(async () => {
    await generationFetch(url, undefined, async () => Response.json({ error: { code: 403, status: "PERMISSION_DENIED", message: "Permission denied on the service" } }, { status: 403 }), (e) => events.push(e));
    await generationFetch(url, undefined, async () => Response.json({ error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "Quota exceeded" } }, { status: 429 }), (e) => events.push(e));
    await generationFetch(url, undefined, async () => Response.json({ error: { code: 404, status: "NOT_FOUND", message: "Not found" } }, { status: 404 }), (e) => events.push(e));
    await generationFetch(url, undefined, async () => Response.json({ error: { code: 503, message: "Unavailable" } }, { status: 503 }), (e) => events.push(e));
    await generationFetch(url, undefined, async () => Response.json({ error: { code: 403, details: [{ reason: "BILLING_DISABLED" }] } }, { status: 403 }), (e) => events.push(e));
  }, { jobId: "abcdef12-1234-1234-1234-123456789abc", contentType: "worksheet" });

  assert.equal(events.length, 2);
  assert.equal(events[0].kind, "api-access");
  assert.equal(events[1].kind, "api-credit");
  assert.equal(JSON.stringify(events).includes("secret-key-xyz"), false);
});

test("job queue sanitizes teacher errors with support reference, preserves safe domain errors, and never increments usage on failure", async () => {
  const queue = new JobQueue(2);
  let usageIncremented = 0;
  let savedCount = 0;

  const tools = ["presentation", "image", "worksheet", "mindmap", "text", "activity"] as const;
  for (const _tool of tools) {
    const jobId = queue.createJob("teacher-1");
    await queue.enqueue(
      jobId,
      async () => {
        throw new Error("Gemini 403: Permission denied on the service for key=AIzaSecret");
      },
    );
    await new Promise((r) => setTimeout(r, 20));
    const job = queue.getOwnedJob(jobId, "teacher-1");
    assert.ok(job);
    assert.equal(job.status, "error");
    assert.equal(job.result, undefined);
    assert.ok(job.error, "Job should include a teacher-safe error");
    assert.ok(!job.error!.includes("Gemini 403"));
    assert.ok(!job.error!.includes("Permission denied on the service"));
    assert.ok(!job.error!.includes("AIzaSecret"));
    assert.match(job.error!, /temporarily unavailable/i);
    assert.match(job.error!, new RegExp(`Reference: ${formatSupportRef(jobId)}`));
  }

  // Safe domain error (e.g. invalid reference attachment) is preserved verbatim
  const safeMsg = "Invalid reference image. Please attach a PNG, JPG, or WebP image.";
  assert.equal(sanitizeTeacherError(new Error(safeMsg), "12345678-1234-1234-1234-123456789abc"), safeMsg);

  // Success path saves content and increments usage only after generation succeeds
  const okJobId = queue.createJob("teacher-1");
  await queue.enqueue(okJobId, async () => {
    savedCount++;
    usageIncremented++;
    return { data: { id: 42, userId: "teacher-1", type: "presentation", content: "{\"slides\":[]}" } };
  });
  await new Promise((r) => setTimeout(r, 20));
  const okJob = queue.getOwnedJob(okJobId, "teacher-1");
  assert.equal(okJob?.status, "complete");
  assert.equal(savedCount, 1);
  assert.equal(usageIncremented, 1);
});
