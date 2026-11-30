import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { buildCalendarSequence, sequenceSpecFromPrompt, needsPrecisionImage } from "./calendar-sequence";
import { generateEducationalImage } from "../educationalImageService";
import { applyAccuracy, renderAccuracyItem } from "./engine";
import { worksheetPages } from "../worksheet-export";

const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const noModel = async () => { throw new Error("A calendar-vocabulary image must not call the image provider."); };

test("the reported days/months prompts route to fixed calendar vocabulary, not painted labels", () => {
  for (const prompt of ["I need an image about days of the week", "Create a 3D days of the week wheel", "I need an image about days for kindergarten"]) {
    assert.equal(sequenceSpecFromPrompt(prompt)?.sequence, "weekdays");
    assert.equal(needsPrecisionImage(prompt), true);
  }
  assert.equal(sequenceSpecFromPrompt("I need an image about months")?.sequence, "months");
  for (const prompt of ["rainy days in Hanoi", "a happy classroom", "Uganda landscape"])
    assert.equal(sequenceSpecFromPrompt(prompt), null);
  for (const prompt of ["map of Uganda", "map showing Vietnam", "calendar for February 2028", "7 × 8", "addition diagram", "math poster", "division examples"])
    assert.equal(needsPrecisionImage(prompt), true);
  assert.equal(needsPrecisionImage("a mind map about plants"), false);
});

test("wheel has exactly seven full day labels in the right order, each typeset once", () => {
  const resource = buildCalendarSequence({kind: "sequence", sequence: "weekdays", layout: "wheel"});
  assert.deepEqual(resource.labels, days);
  assert.equal(new Set(resource.labels).size, 7);
  for (const label of days) assert.equal(resource.svg.split(`>${label}</text>`).length - 1, 1);
  assert.doesNotMatch(resource.svg, /WED DNES|FRID|SHDY|FRIN|YESTRDAY/);
  assert.deepEqual(buildCalendarSequence({kind: "sequence", sequence: "weekdays", weekStartsOn: 0}).labels,
    ["Sunday", ...days.slice(0, 6)]);
});

test("months are twelve complete canonical names; explicit locale is preserved", () => {
  const resource = buildCalendarSequence({kind: "sequence", sequence: "months"});
  assert.equal(resource.labels.length, 12);
  assert.equal(resource.labels[0], "January");
  assert.equal(resource.labels[11], "December");
  assert.ok(resource.labels.includes("February"));
  const french = sequenceSpecFromPrompt("Days of the week in French")!;
  assert.equal(buildCalendarSequence(french).labels[0], "lundi");
});

test("actual educational image service produces complete software-rendered PNGs without calling a model", async () => {
  const image = await generateEducationalImage("A photorealistic days of the week wheel", "", "Days", {}, undefined, noModel);
  const bytes = Buffer.from(image.b64_json, "base64");
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal((await sharp(bytes).metadata()).width, 1000);
  const item = image.accuracyItems?.[0];
  assert(item?.kind === "sequence");
  assert.equal(item.sequence, "weekdays");
  assert.equal(image.generationMethod, "local-calendar-sequence");
  assert.match(image.accuracyWarnings![0], /typeset by software/);
  assert.equal(sequenceSpecFromPrompt("Days of the week wheel starting on Sunday")?.weekStartsOn, 0);
});

test("four-image layouts and exact-logo editing sources remain intact", async () => {
  const logo = "data:image/png;base64," + (await sharp({create: {width: 60, height: 30, channels: 4, background: "#ef4444"}}).png().toBuffer()).toString("base64");
  const image = await generateEducationalImage("Days of the week wheel", "", "Days", {layout: "grid", logoMode: "exact"}, logo, noModel);
  assert.equal(image.images?.length, 4);
  assert.equal(image.logoSources?.backgrounds.length, 4);
  assert.equal(image.logoSources?.logo, logo);
  assert.equal(new Set(image.logoSources?.backgrounds).size, 4);
});

test("precision sequences persist in saved lesson/worksheet image fields and exports", async () => {
  const spec = {kind: "sequence", sequence: "weekdays", layout: "wheel"};
  const figure = await renderAccuracyItem(spec);
  assert.deepEqual(figure.lines, days);
  const slides = await applyAccuracy({language: "en-US", slides: [{title: "Days", content: ["Read in order."], accuracyItems: [spec]}]});
  assert.match(slides.slides[0].image, /^data:image\/png;base64,/);
  const worksheet = await applyAccuracy({language: "en-US", layout: "writing", title: "Days", prompts: [{text: "Name a day."}], accuracyItems: [spec]});
  assert.deepEqual(worksheet.accuracyFigures[0].lines, days);
  assert.ok(worksheetPages(worksheet).some(page => page.includes(worksheet.accuracyFigures[0].image)));
});

test("main image, slide and worksheet image entry points invoke the precision router", () => {
  const source = readFileSync("server/routes.ts", "utf8");
  const planner = readFileSync("server/planned-educational-image.ts", "utf8");
  assert.match(source, /options\?\.logoMode === "exact".*classroomPosterFromPrompt.*sequenceSpecFromPrompt\(intentPrompt\)/);
  assert.ok(source.includes("return generatePlannedImage("));
  assert.ok(planner.includes('if (!referenceImage || options?.logoMode === "exact")'));
  assert.ok(planner.includes("requiresPrecisionImage(prompt)"));
  for (const variable of ["task.prompt", "imagePrompt"])
    assert.ok(source.includes(`generateToolIllustration(${variable},`));
  assert.match(readFileSync("server/tool-illustration.ts", "utf8"), /needsPrecisionIllustration\(prompt\)/);
  assert.match(source, /parsed\.generationMethod === "local-calendar-sequence"\) estimatedCostCents = 0/);
});
