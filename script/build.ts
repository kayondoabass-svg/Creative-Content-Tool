import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";
import { rm, readFile, cp } from "fs/promises";
import { packageTV } from "./package-tv.mjs";
import { packageMedia } from "./package-media.mjs";
import { buildMedia } from "../packages/brightboard-media/scripts/build.mjs";
import { buildSharing } from "./build-sharing.mjs";

// server deps to bundle to reduce openat(2) syscalls
// which helps cold start times
const allowlist = [
  "@pdf-lib/fontkit",
  "@google/generative-ai",
  "axios",
  "connect-pg-simple",
  "cors",
  "date-fns",
  "drizzle-orm",
  "drizzle-zod",
  "express",
  "express-rate-limit",
  "express-session",
  "jsonwebtoken",
  "memorystore",
  "multer",
  "nanoid",
  "nodemailer",
  "openai",
  "passport",
  "passport-local",
  "pg",
  "uuid",
  "ws",
  "xlsx",
  "zod",
  "zod-validation-error",
  "nspell",
  "d3-geo",
];

async function buildAll() {
  await rm("dist", { recursive: true, force: true });

  console.log("building client...");
  await viteBuild();

  console.log("building server...");
  const pkg = JSON.parse(await readFile("package.json", "utf-8"));
  const allDeps = [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ];
  const externals = allDeps.filter((dep) => !allowlist.includes(dep));

  await esbuild({
    entryPoints: ["server/index.ts"],
    platform: "node",
    bundle: true,
    format: "cjs",
    outfile: "dist/index.cjs",
    define: {
      "process.env.NODE_ENV": '"production"',
    },
    minify: true,
    external: externals,
    logLevel: "info",
  });
  await buildSharing();
  const { buildCatalog } = await import("./build-catalog.mjs");
  await buildCatalog();
  await esbuild({
    entryPoints: ["server/accuracy/smoke.ts"], platform: "node", bundle: true,
    format: "cjs", outfile: "dist/accuracy-check.cjs", external: ["sharp"],
  });
  await esbuild({
    entryPoints: ["server/workers/pdfExtractWorker.ts"],
    platform: "node", bundle: true, format: "cjs",
    outfile: "dist/pdfExtractWorker.cjs", external: ["pdf.js-extract"],
  });
  // Build the independently distributable public app, then include its static
  // files in the existing VPS release. Its source never exposes private services.
  await import("../packages/brightboard-tv/scripts/build.mjs");
  await cp("packages/brightboard-tv/dist", "dist/public/tv", { recursive: true });
  await packageTV();
  await buildMedia();
  await cp("packages/brightboard-media/dist/media-sdk.js", "dist/public/media-sdk.js");
  await cp("packages/brightboard-media/dist", "dist/public/media-offline", { recursive: true });
  await packageMedia();
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
