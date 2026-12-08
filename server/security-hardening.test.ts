import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { paymentSecurityHeaders } from "./payment-security";
import { registerWorksheetExport } from "./worksheet-export";

async function startServer(app: express.Express) {
  const server = await new Promise<import("http").Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("paymentSecurityHeaders sets hardened security headers and blocks cross-site API mutations", async () => {
  const app = express();
  app.disable("x-powered-by");
  app.use(paymentSecurityHeaders);
  app.use(express.json({ limit: "1mb" }));
  app.get("/api/ping", (_req, res) => res.json({ ok: true }));
  app.post("/api/mutate", (_req, res) => res.json({ ok: true }));
  app.post("/api/media/render", (_req, res) => res.json({ ok: true }));

  const srv = await startServer(app);
  try {
    const getRes = await fetch(`${srv.baseUrl}/api/ping`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get("x-powered-by"), null);
    assert.equal(getRes.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.equal(getRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(getRes.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.match(getRes.headers.get("permissions-policy") || "", /camera=\(\)/);
    const csp = getRes.headers.get("content-security-policy") || "";
    assert.match(csp, /frame-ancestors 'self'/);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /base-uri 'self'/);

    const crossSiteRes = await fetch(`${srv.baseUrl}/api/mutate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Origin": "https://evil.example" },
      body: JSON.stringify({}),
    });
    assert.equal(crossSiteRes.status, 403);

    const secFetchCrossRes = await fetch(`${srv.baseUrl}/api/mutate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "cross-site" },
      body: JSON.stringify({}),
    });
    assert.equal(secFetchCrossRes.status, 403);

    const sameOriginRes = await fetch(`${srv.baseUrl}/api/mutate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Origin": srv.baseUrl },
      body: JSON.stringify({}),
    });
    assert.equal(sameOriginRes.status, 200);

    // Media API uses API keys and may be called cross-origin.
    const mediaRes = await fetch(`${srv.baseUrl}/api/media/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Origin": "https://partner.example" },
      body: JSON.stringify({}),
    });
    assert.equal(mediaRes.status, 200);
  } finally {
    await srv.close();
  }
});

test("worksheet export requires authentication", async () => {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  registerWorksheetExport(app);
  const srv = await startServer(app);
  try {
    const res = await fetch(`${srv.baseUrl}/api/worksheets/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "{}", format: "pdf" }),
    });
    assert.equal(res.status, 401);
  } finally {
    await srv.close();
  }
});

test("Gemini and reCAPTCHA clients pass API keys in headers instead of URL query strings", () => {
  const files = [
    "server/geminiTextService.ts",
    "server/geminiImageService.ts",
    "server/reference-input.ts",
    "server/recaptcha/verifyRecaptcha.ts",
  ];
  for (const rel of files) {
    const source = fs.readFileSync(path.resolve(rel), "utf8");
    assert.equal(source.includes("?key="), false, `${rel} must not pass API key in URL query string`);
    assert.equal(source.includes("x-goog-api-key"), true, `${rel} must send x-goog-api-key header`);
  }
});

test("server/routes.ts enforces single-founder access and removes legacy duplicate routes", () => {
  const routes = fs.readFileSync(path.resolve("server/routes.ts"), "utf8");
  assert.equal(routes.includes("CEO_EMAILS"), false, "Hardcoded CEO_EMAILS arrays should be centralized");
  assert.equal(routes.includes("async function fetchImageAsBase64"), false, "Unused SSRF-prone fetchImageAsBase64 should be removed");
  assert.equal(routes.includes('app.get("/api/usage"'), false, "Legacy Replit-Auth /api/usage route should be removed");
  assert.equal(routes.includes('app.post("/api/affiliates/apply"'), false, "Shadowed legacy /api/affiliates/apply should be removed");
  assert.equal(routes.includes('app.get("/api/affiliates/status/:email"'), false, "Shadowed legacy /api/affiliates/status/:email should be removed");
  assert.equal(routes.includes('app.patch("/api/affiliates/:id"'), false, "Shadowed legacy /api/affiliates/:id should be removed");
  assert.match(routes, /app\.get\("\/api\/queue\/stats",\s*isOwnerMiddleware/);
  assert.match(routes, /app\.get\("\/api\/newsletter\/count",\s*isOwnerMiddleware/);
  assert.match(routes, /app\.post\("\/api\/suggest-key-points",\s*isAuthenticated,\s*suggestLimiter/);
  assert.match(routes, /app\.post\("\/api\/flashcards\/pdf",\s*isAuthenticated,\s*exportLimiter/);
  assert.match(routes, /app\.post\("\/api\/storyboard-to-video",\s*isAuthenticated,\s*exportLimiter/);
  assert.match(routes, /app\.post\("\/api\/generate-logo",\s*isAuthenticated,\s*generateLimiter/);
  assert.match(routes, /app\.get\("\/api\/auth\/verify-email",\s*authLimiter/);
  assert.match(routes, /app\.post\("\/api\/auth\/verify-email",\s*authLimiter/);
});
