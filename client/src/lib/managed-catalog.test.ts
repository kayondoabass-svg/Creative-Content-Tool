import test from "node:test";
import assert from "node:assert/strict";
import { normalizeFlashcardSnapshot, catalogUploadMime, canEnterLibraryManagement } from "./managed-catalog";
import { prepareShareSnapshot } from "./sharing";
import { builtinSets, flashcardSnapshot } from "../../../shared/managed-flashcards";

test("management is hidden for regular users and shown only for founder, assigned editors or matched invitations", () => {
  const ordinary = { isOwner: false, pendingInvite: false, storageReady: true, permissions: { edit: false, publish: false, delete: false } };
  assert.equal(canEnterLibraryManagement(undefined), false);
  assert.equal(canEnterLibraryManagement(null), false);
  assert.equal(canEnterLibraryManagement(ordinary), false);
  assert.equal(canEnterLibraryManagement({ ...ordinary, isOwner: true }), true);
  assert.equal(canEnterLibraryManagement({ ...ordinary, pendingInvite: true }), true);
  assert.equal(canEnterLibraryManagement({ ...ordinary, permissions: { edit: true, publish: false, delete: false } }), true);
  assert.equal(canEnterLibraryManagement({ ...ordinary, permissions: { edit: false, publish: true, delete: true } }), false);
});

test("empty-MIME file pickers accept known raster extensions without trusting arbitrary files", () => {
  assert.equal(catalogUploadMime({ name: "CAT.PNG", type: "" }), "image/png");
  assert.equal(catalogUploadMime({ name: "camera.jfif", type: "" }), "image/jpeg");
  assert.equal(catalogUploadMime({ name: "picture.webp", type: "" }), "image/webp");
  assert.equal(catalogUploadMime({ name: "image.svg", type: "" }), "");
  assert.equal(catalogUploadMime({ name: "not-an-image.pdf", type: "" }), "");
  assert.equal(catalogUploadMime({ name: "disguised.png", type: "application/pdf" }), "application/pdf");
});

test("legacy links open as ordered flashcards and reject arbitrary remote or private image paths", () => {
  const legacy = normalizeFlashcardSnapshot({ type: "flashcards", body: JSON.stringify({ setId: "animals", setName: "Animals", words: [
    { word: "cat", imageUrl: "/flashcard-images/animals/cat.png" },
    { word: "dog", imageUrl: "https://evil.invalid/dog.png" },
    { word: "private", imageUrl: "/flashcard-images/private/private.png" },
  ] }) });
  assert.equal(legacy?.layout, 4); assert.equal(legacy?.orientation, "landscape");
  assert.deepEqual(legacy?.words.map(w => w.word), ["cat", "dog", "private"]);
  assert.equal(legacy?.words[0].imageUrl, "/flashcard-images/animals/cat.png");
  assert.equal(legacy?.words[1].imageUrl, undefined); assert.equal(legacy?.words[2].imageUrl, undefined);
});
test("snapshot preserves icon, order, chosen variant and print choices without aliasing live cards", () => {
  const set = builtinSets()[0];
  const snapshot = flashcardSnapshot(set, 2, "portrait", "cartoon");
  set.cards.reverse();
  assert.equal(snapshot.words[0].word, "cat");
  const normalized = normalizeFlashcardSnapshot(snapshot)!;
  assert.equal(normalized.layout, 2); assert.equal(normalized.orientation, "portrait");
  assert.equal(normalized.icon, set.icon); assert.equal(normalized.style, "cartoon");
});
test("sharing embeds immutable artwork, posters and icons instead of retaining catalog references", async () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as any).window, originalReader = (globalThis as any).FileReader;
  (globalThis as any).window = { location: { origin: "https://brightboard.invalid" } };
  (globalThis as any).FileReader = class {
    result = ""; onload?: () => void; onerror?: () => void;
    readAsDataURL(blob: Blob) { blob.arrayBuffer().then(bytes => { this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString("base64")}`; this.onload?.(); }, () => this.onerror?.()); }
  };
  const calls: string[] = [];
  globalThis.fetch = async (url: any) => {
    calls.push(String(url));
    return new Response(Buffer.from("isolated-raster-fixture"), { headers: { "Content-Type": "image/png" } });
  };
  try {
    const snapshot = { ...flashcardSnapshot(builtinSets()[0], 1, "landscape", "cartoon"), iconImage: "/flashcard-images/animals/cat.png" };
    snapshot.words = snapshot.words.slice(0, 1);
    const prepared = await prepareShareSnapshot({ type: "flashcards", body: JSON.stringify(snapshot) }, "studio", false);
    const saved = JSON.parse(prepared.body);
    assert.ok(saved.iconImage.startsWith("data:image/png;base64,"));
    assert.ok(saved.words[0].imageUrl.startsWith("data:image/png;base64,"));
    assert.ok(saved.words[0].posterUrl.startsWith("data:image/png;base64,"));
    assert.equal(calls.length, 3);
    globalThis.fetch = async () => { throw new Error("Image unavailable"); };
    await assert.rejects(prepareShareSnapshot({ type: "flashcards", body: JSON.stringify(snapshot) }, "studio"), /Nothing was shared/);
    await assert.rejects(prepareShareSnapshot({ ...snapshot, words: [], iconImage: "https://evil.invalid/icon.png" }, "studio"), /Remote images are not accepted/);
  } finally {
    globalThis.fetch = originalFetch;
    (globalThis as any).window = originalWindow; (globalThis as any).FileReader = originalReader;
  }
});
