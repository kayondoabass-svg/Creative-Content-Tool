import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {generatePlannedImage} from "./planned-educational-image";
import {readFileSync} from "node:fs";
import {composeImageGrid} from "./exactLogoService";
import {overlayCaption} from "./accuracy/labels";
import type {ImageOptions} from "../shared/schema";

const size = async (encoded: string) => {
  const meta = await sharp(Buffer.from(encoded.replace(/^data:image\/[^;]+;base64,/, ""), "base64")).metadata();
  return Math.max(meta.width!, meta.height!);
};

test("the actual planner-produced image path preserves final HD/4K grids across precision renderers", async () => {
  const examples = [
    [{kind: "poster", topic: "numbers", start: 1, end: 20}],
    [{kind: "sequence", sequence: "weekdays", layout: "wheel", locale: "en-US", weekStartsOn: 1}],
    [{kind: "map", countries: ["UGA", "VNM"]}],
    [{kind: "math", expression: "12 * 3"}, {kind: "sequence", sequence: "months", layout: "list", locale: "en-US"}],
  ];
  for (const quality of ["hd", "4k"] as const) {
    const edge = quality === "4k" ? 3840 : 2160;
    for (const accuracyItems of examples) {
      let planned = 0;
      const options: ImageOptions = {style: "animation", quality, layout: "grid"};
      const result = await generatePlannedImage({prompt: "Create the teaching resource described here.", intentPrompt: "Create the teaching resource described here.", title: "Synthetic planner test", context: "", options},
        async () => { planned++; return {choices: [{message: {content: JSON.stringify({accuracyItems, language: "en-US"})}}]}; });
      assert.equal(planned, 1, "must exercise planning, not a direct prompt recognizer");
      assert.deepEqual(result.options, options, "the selected quality must not be rewritten");
      assert.equal(result.images?.length, 4);
      assert.equal(await size(result.b64_json), edge, `${quality}: ${JSON.stringify(accuracyItems)}`);
      for (const image of result.images!) assert.equal(await size(image), edge / 2);
    }
  }
  assert.match(readFileSync("server/routes.ts", "utf8"), /return generatePlannedImage\(\{prompt, context:/);
});

test("software captions share grid panel sizing instead of enlarging every panel to a complete 4K grid", async () => {
  const source = (await sharp({create: {width: 160, height: 120, channels: 3, background: "#2578bc"}}).png().toBuffer()).toString("base64");
  for (const quality of ["hd", "4k"] as const) {
    const panel = await overlayCaption(source, "Which day?", "Monday · École · /æ/", {quality, layout: "grid"});
    const edge = quality === "4k" ? 3840 : 2160;
    assert.equal(await size(panel), edge / 2);
    assert.equal(await size(await composeImageGrid([panel, panel, panel, panel])), edge);
  }
});
