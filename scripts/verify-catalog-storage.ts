/** Real signed preview round trip. Never changes production or original sets. */
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import sharp from "sharp";
import { CatalogStore } from "../server/catalog-store";
import { normalizeCatalogImage } from "../server/catalog-media";
const config = JSON.parse(await readFile("catalog-storage.config.json", "utf8"));
if (config.stage !== "preview" || !config.CATALOG_STORAGE_URL.includes("brightboard-catalog-preview.")) throw new Error("Preview-only check; refusing other storage.");
const store = new CatalogStore(config.CATALOG_STORAGE_URL);
const actor = { id: `verification-${randomUUID()}`, owner: true, edit: true, publish: true, delete: true };
const editor = { ...actor, id: `staff-${randomUUID()}`, owner: false, publish: false, delete: false };
const id = `verify-${randomUUID()}`;
const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: "#156acb" } }).png().toBuffer();
const image = await normalizeCatalogImage(png, "image/png");
const asset = await store.rpc("upload", editor, { ...image, image: image.image.toString("base64"), poster: image.poster.toString("base64") });
const set = { id, label: "Isolated storage verification", description: "", icon: "", cards: [{ id: "one", label: "One", variants: { photo: asset } }] };
// Only the media fields accepted by the catalog schema are persisted.
set.cards[0].variants.photo = { imageUrl: asset.imageUrl, posterUrl: asset.posterUrl, animated: asset.animated };
let revision = 0;
try {
  const initial = await store.rpc("save", editor, { set, expectedRevision: 0 }); revision = initial.revision;
  assert.equal((await store.rpc("list", null)).sets.some((s: any) => s.id === id), false);
  await assert.rejects(store.rpc("asset", null, { id: asset.id, part: "image" }), (e: any) => e.status === 404);
  await assert.rejects(store.rpc("publish", editor, { id, expectedRevision: revision }), (e: any) => e.status === 403);
  const published = await store.rpc("publish", actor, { id, expectedRevision: revision }); revision = published.revision;
  const served = await store.rpc("asset", null, { id: asset.id, part: "image" });
  assert.equal(served.data, image.image.toString("base64"));
  await assert.rejects(store.rpc("save", editor, { set: { ...set, label: "Stale" }, expectedRevision: revision - 1 }), (e: any) => e.status === 409);
  console.log("PASS: real D1 revisions, private R2 uploads, publication, staff denial, stale-save protection and byte-exact reads.");
} finally {
  if (revision) {
    const current = await store.rpc("get", actor, { id, manage: true });
    const archived = await store.rpc("archive", actor, { id, expectedRevision: current.revision });
    await store.rpc("remove", actor, { id, expectedRevision: archived.revision, confirmation: id });
  }
}
