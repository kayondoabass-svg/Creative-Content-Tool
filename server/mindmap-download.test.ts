import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {downloadMindmapImage} from "../client/src/lib/mindmap-export";

test("mind-map JPEG download uses saved nested HD/4K selections and legacy fallbacks", async () => {
  for (const [options, legacy, expected] of [
    [{imageQuality: "hd"}, undefined, [2160, 1872]],
    [{imageQuality: "4k"}, "hd", [3840, 3328]],
    [undefined, "4k", [3840, 3328]],
    [undefined, undefined, [3000, 2600]],
  ] as const) {
    // Matches generateMindmap's persisted object, not a bare quality argument.
    const content = JSON.parse(JSON.stringify({title: "Synthetic", centralTopic: "Learning", branches: [], options, imageQuality: legacy}));
    let clicks = 0, drawn = false, encoded = false;
    const canvas: any = {width: 0, height: 0,
      getContext: () => ({fillRect() {}, scale() {}, drawImage() {drawn = true;}}),
      toBlob(callback: (blob: Blob) => void, mime: string) {
        assert.deepEqual([this.width, this.height], expected);
        assert.equal(mime, "image/jpeg"); encoded = true;
        callback(new Blob(["synthetic JPEG"], {type: mime}));
      }};
    const image: any = {set src(_value: string) {queueMicrotask(() => this.onload());}};
    const link: any = {click() {clicks++; assert.match(this.download, /^brightboard-mindmap-.*\.jpg$/);}};
    const svg: any = {getAttribute: () => "0 0 1500 1300", cloneNode: () => ({setAttribute() {}})};
    const revoked: string[] = [];
    await downloadMindmapImage(svg, content, {canvas: () => canvas, image: () => image, link: () => link,
      serialize: () => "<svg/>", createUrl: blob => `blob:${blob.type}`, revokeUrl: url => revoked.push(url)});
    assert.deepEqual([canvas.width, canvas.height], expected);
    assert.equal(clicks, 1); assert(drawn && encoded); assert.equal(revoked.length, 2);
  }
  // Exercise the very function called by the UI, not just its dimension helper.
  const display = readFileSync("client/src/components/generated-content-display.tsx", "utf8");
  assert.match(display, /await downloadMindmapImage\(svg, JSON\.parse\(content\)\)/);
  assert.doesNotMatch(display, /JSON\.parse\(content\)\.imageQuality/);
  await assert.rejects(downloadMindmapImage({getAttribute: () => "0 0 8192 8192"} as any, {}),
    /safe canvas budget/);
});
