import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {generateFlashcardArtwork, FlashcardInputError} from "./flashcard-artwork";
import {formatToolIllustration} from "./tool-illustration";

test("flashcards preserve explicit failures and never silently drop a requested word", async () => {
  const png = (await sharp({create: {width: 100, height: 100, channels: 3, background: "#0088aa"}}).png().toBuffer()).toString("base64");
  let calls = 0;
  const result = await generateFlashcardArtwork(["apple", "dog", "apple"], async prompt => {
    calls++; if (prompt.includes('"dog"')) throw new Error("Synthetic provider failure");
    return {data: [{b64_json: png}]};
  });
  assert.equal(calls, 2);
  assert.equal(result.status, "partial");
  assert.deepEqual(Object.keys(result.images), ["apple"]);
  assert.deepEqual(result.failedWords, ["dog"]);
  assert.equal(result.qualityReport.status, "needs-review");
  assert.equal(result.qualityReport.requested, 2);
  assert.equal(result.qualityReport.rendered, 1);
  for (const invalid of [Array(17).fill("apple"), ["valid", {}], [""], []])
    await assert.rejects(generateFlashcardArtwork(invalid, async () => {throw new Error("Must not generate");}), FlashcardInputError);
});

test("shared illustration formatting keeps actual JPEG/WebP types for ordinary and paid outputs", async () => {
  for (const format of ["jpeg", "webp"] as const) {
    const buffer = await sharp({create: {width: 100, height: 100, channels: 3, background: "#0088aa"}})[format]().toBuffer();
    const result = await formatToolIllustration(buffer.toString("base64"), {quality: "2d"});
    assert.match(result, new RegExp(`^data:image/${format};base64,`));
    assert.deepEqual(Buffer.from(result.split(",")[1], "base64"), buffer);
  }
});
