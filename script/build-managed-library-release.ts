// Do not wipe existing TV/media/downloads or older hashed assets.
await import("./build-accuracy-release");
const { buildCatalog } = await import("./build-catalog.mjs");
await buildCatalog();
