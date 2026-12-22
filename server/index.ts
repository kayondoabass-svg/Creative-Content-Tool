import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { setupAuth } from "./replit_integrations/auth";
import path from "path";
import { registerChatbotWidget } from "./chatbot-widget";
import { initializeReferralSchema } from "./referral-store";
import { startReferralNotificationWorker } from "./referral-notifications";
import { createTvRelay } from "../packages/brightboard-tv/server/relay";
import { getUserById } from "./customAuthService";
import { tvPageLimit } from "./tv-library-access";
import { afroaiSessionGuard } from "./afroaiSessionGuard";
import { paymentSecurityHeaders } from "./payment-security";
import { initializePaymentCheckoutSchema } from "./payment-checkout-schema";
import { registerReleaseRoute } from "./release";
import { pool } from "./db";
import { registerMediaAPI } from "./media-api";
import { initializeTVLibrary } from "./tv-library-store";
import { registerDocumentSharing } from "./document-sharing-routes";
import { registerWorksheetExport } from "./worksheet-export";
import { registerFlashcardCatalog } from "./flashcard-catalog";
import sharp from "sharp";

// The BrightBoard process has a 300 MB PM2 cap on a shared 1 GB VPS.
// Limit native decoder threads/cache, not users' requested image dimensions.
sharp.concurrency(1);
sharp.cache({memory: 8, files: 0, items: 16});

// ── Global crash guards ──
process.on("uncaughtException", (err) => {
  console.error("[FATAL] Uncaught exception:", err);
  if (process.env.NODE_ENV === "production") {
    // Exit cleanly so PM2 restarts a fresh process rather than serving with corrupted state.
    setTimeout(() => process.exit(1), 250).unref();
  }
});
process.on("unhandledRejection", (reason) => {
  console.error("[FATAL] Unhandled promise rejection:", reason);
});

const app = express();
app.disable("x-powered-by");
app.use(paymentSecurityHeaders);
const httpServer = createServer(app);

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

const defaultJsonParser = express.json({
  limit: "1mb",
  verify: (req, _res, buf) => { req.rawBody = buf; },
});
const largeUploadJsonParser = express.json({
  limit: "35mb",
  verify: (req, _res, buf) => { req.rawBody = buf; },
});
const defaultFormParser = express.urlencoded({ extended: false, limit: "1mb" });
const mediaJsonParser = express.json({ limit: "256kb" });
const isLibraryRequest = (req: Request) => /^\/api\/(?:tv\/library|sharing\/documents|catalog|owner\/(?:library|jobs|spending\/billing))(?:\/|$)/.test(req.path);
const isPdfReferenceRequest = (req: Request) => req.method === "POST" && /^\/api\/extract-pdf-text\/?$/.test(req.path);
const isLargeUploadRequest = (req: Request) =>
  req.method === "POST" &&
  /^\/api\/(?:generate|convert|file-tools\/(?:convert|merge|compress)|storyboard-to-video|video\/exports\/start|worksheets\/export|worksheet-to-(?:pdf|image)|flashcards\/pdf|organization\/settings|studio\/(?:parse-report-template|detect-template-fields|generate-report-pdf))\/?$/.test(req.path);
// Library uploads are authenticated and entitlement-checked before parsing,
// with their own bounded 64 MB lesson limit. Other endpoints default to 1 MB.
app.use((req, res, next) =>
  req.path.startsWith("/api/media/")
    ? mediaJsonParser(req, res, next)
    : isLibraryRequest(req) || isPdfReferenceRequest(req)
      ? next()
      : isLargeUploadRequest(req)
        ? largeUploadJsonParser(req, res, next)
        : defaultJsonParser(req, res, next)
);
app.use((req, res, next) => isLibraryRequest(req) || isPdfReferenceRequest(req) || req.path.startsWith("/api/media/") ? next() : defaultFormParser(req, res, next));

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      const logLine = `${req.method} ${path.split("/").map(segment => segment.includes("@") || /%40/i.test(segment) ? "[redacted]" : segment).join("/")} ${res.statusCode} in ${duration}ms`;
      log(logLine);
    }
  });

  next();
});

(async () => {
  await initializeReferralSchema();
  await initializePaymentCheckoutSchema();
  await initializeTVLibrary(pool);
  const tvRelay = createTvRelay({ hostedLibrary: true, pageLimitForRequest: async (req: any) => {
    const user = req.session?.userId ? await getUserById(req.session.userId) : null;
    return tvPageLimit(user);
  } });
  httpServer.on("close", () => tvRelay.close());
  const tvDirectory = process.env.NODE_ENV === "production"
    ? path.resolve("dist/public/tv") : path.resolve("packages/brightboard-tv/dist");
  app.get(/^\/tv$/, (_req, res) => res.redirect(302, "/tv/"));
  app.use("/tv", express.static(tvDirectory, { index: "index.html", setHeaders(res, file) {
    if (path.basename(file) === "version.json") res.setHeader("Cache-Control", "no-store");
    else if (["index.html", "sw.js"].includes(path.basename(file))) res.setHeader("Cache-Control", "no-cache");
  } }));
  app.use("/tv-assets", express.static(path.join(tvDirectory, "tv-assets")));
  registerChatbotWidget(app);
  await setupAuth(app);
  // Creation reads account entitlements before registerRoutes' general guard.
  // Pairing/join/state endpoints intentionally use their own presentation keys.
  app.post("/api/tv/sessions", afroaiSessionGuard);
  app.use("/api/tv", tvRelay.router);
  registerReleaseRoute(app);
  const mediaDownloads = new Set(["BrightBoard-Editor-source-v1.0.0.zip", "BrightBoard-Editor-prebuilt-v1.0.0.zip", "BrightBoard-Editor-SHA256SUMS.txt"]);
  app.get("/releases/:filename", (req, res, next) => {
    if (!mediaDownloads.has(req.params.filename)) return next();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.download(path.resolve("dist/releases", req.params.filename), req.params.filename, error => {
      if (error && !res.headersSent) res.status(503).send("BrightBoard Editor download unavailable. Please try again later.");
    });
  });
  app.get("/media-sdk.js", (_req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.sendFile(path.resolve(process.env.NODE_ENV === "production" ? "dist/public/media-sdk.js" : "packages/brightboard-media/dist/media-sdk.js"));
  });
  app.use("/media-offline", express.static(path.resolve(process.env.NODE_ENV === "production" ? "dist/public/media-offline" : "packages/brightboard-media/dist")));
  
  await registerRoutes(httpServer, app);
  registerDocumentSharing(app, pool, getUserById);
  registerWorksheetExport(app);
  await registerMediaAPI(app);
  startReferralNotificationWorker();

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = status >= 500 ? "Internal Server Error" : (err.message || "Request failed");

    console.error("Internal Server Error:", err instanceof Error ? err.message : "unknown");

    if (res.headersSent) {
      return next(err);
    }

    return res.status(status).json({ message });
  });

  (async () => {
    try {
      const { sql: rawSql } = await import("drizzle-orm");
      const { db } = await import("./db");
      await db.execute(rawSql`
        INSERT INTO login_events (user_id, created_at)
        SELECT id, created_at FROM users
        WHERE id NOT IN (SELECT user_id FROM login_events)
      `);
      console.log("[backfill] Login events synced for all existing users");
    } catch (err) {
      console.error("[backfill] Login event backfill error:", err);
    }
  })();

  const scheduleActivationEmails = async () => {
    try {
      const { sendActivationEmail } = await import('./emailService');
      const { lt, isNull, and, eq, inArray } = await import('drizzle-orm');
      const { users, featureUsage } = await import('@shared/schema');
      const { db } = await import('./db');
      const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const eligibleUsers = await db.select().from(users).where(
        and(lt(users.createdAt, twentyFourHoursAgo), isNull(users.activationEmailSentAt), eq(users.emailVerified, true))
      );
      if (!eligibleUsers.length) return;
      const generatedRows = await db.selectDistinct({ userId: featureUsage.userId }).from(featureUsage)
        .where(inArray(featureUsage.userId, eligibleUsers.map(u => u.id)));
      const generatedIds = new Set(generatedRows.map(r => r.userId));
      const neverGenerated = eligibleUsers.filter(u => !generatedIds.has(u.id));
      for (const u of neverGenerated) {
        if (!u.email) continue;
        const ok = await sendActivationEmail(u.email, u.firstName ?? 'Teacher');
        if (ok) await db.update(users).set({ activationEmailSentAt: new Date() }).where(eq(users.id, u.id));
      }
      if (neverGenerated.length > 0) console.log(`[activation] Sent ${neverGenerated.length} activation email(s)`);
    } catch (err) {
      console.error('[activation] Error in scheduled email job:', err);
    }
  };
  // Use void + catch so any rejection is logged, never unhandled
  setTimeout(() => {
    void scheduleActivationEmails().catch(e => console.error('[activation] scheduler error:', e));
    setInterval(() => {
      void scheduleActivationEmails().catch(e => console.error('[activation] scheduler error:', e));
    }, 4 * 60 * 60 * 1000);
  }, 10 * 60 * 1000);

  // Serve flashcard images from root public/ in both dev and production
  registerFlashcardCatalog(app);

  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen(
    {
      port,
      host: "0.0.0.0",
      reusePort: true,
    },
    () => {
      log(`serving on port ${port}`);
    },
  );
})();
