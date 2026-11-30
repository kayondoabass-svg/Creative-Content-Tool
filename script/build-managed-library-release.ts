import { cp } from "node:fs/promises";
await cp("client/public/manifest.json", "dist/public/manifest.json");
// Do not wipe existing TV/media/downloads or older hashed assets.
await import("./build-accuracy-release");
const { buildCatalog } = await import("./build-catalog.mjs");
await buildCatalog();
await import("./build-founder-alerts");
