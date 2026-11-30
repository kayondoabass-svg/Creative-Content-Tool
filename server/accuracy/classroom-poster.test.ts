import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { readFileSync } from "node:fs";
import { classroomPosterFromPrompt } from "../../shared/classroom-poster";
import { buildClassroomPoster, renderClassroomPoster, numberWord } from "./classroom-poster";
import { everydayAlphabet, socialStudiesAlphabet, vocabularyIcon } from "./poster-vocabulary";
import { needsPrecisionImage } from "./calendar-sequence";
import { generateEducationalImage } from "../educationalImageService";
import { applyAccuracy, renderAccuracyItem } from "./engine";
import { worksheetPages } from "../worksheet-export";
import { recomposeExactLogo } from "../exactLogoService";

const noModel = async () => { throw new Error("A supported classroom chart must not call an image model."); };
const letters = Array.from({length: 26}, (_, i) => String.fromCharCode(65 + i));
const pngBytes = (value: string) => Buffer.from(value.replace(/^data:image\/png;base64,/, ""), "base64");

test("actual Reading and Language Arts subject contexts render through the image service without a model", async () => {
  // Exact buildContext outputs for the values in the existing subject selector.
  const contexts = [
    "Subject area: Reading.", "Subject area: Language Arts.",
    "Target grade level: Grade 4. Subject area: Reading.",
    "Target grade level: Kindergarten. Subject area: Language Arts.",
  ];
  const ui = readFileSync("client/src/components/prompt-input.tsx", "utf8");
  for (const subject of ["Reading", "Language Arts"]) assert.ok(ui.includes(`value: "${subject}"`));
  for (const context of contexts) {
    const result = await generateEducationalImage("English alphabet chart", context, "Alphabet", {}, undefined, noModel);
    assert.equal(result.generationMethod, "local-classroom-poster");
    assert.deepEqual(result.posterEntries?.map(e => e.letter), letters);
    assert.equal(result.posterEntries?.length, 26);
    assert.ok((await sharp(pngBytes(result.b64_json)).metadata()).width);
  }
  assert.equal(classroomPosterFromPrompt("alphabet chart for reading using uppercase")?.letterCase, "upper");
});

test("the full 0–100 range keeps every measured number name inside its narrow cell", async () => {
  const poster = buildClassroomPoster(classroomPosterFromPrompt("numbers 0-100"));
  assert.equal(poster.entries.length, 101);
  const cellWidth = Number(poster.svg.match(/<rect width="([\d.]+)" height="\d+" rx="16"/)?.[1]);
  assert.ok(Number.isFinite(cellWidth));
  const labels = [...poster.svg.matchAll(/y="88"[^>]*font-size="([\d.]+)"[^>]*>([^<]+)<\/text>/g)];
  assert.equal(labels.length, 101);
  for (const [, size, word] of labels) {
    assert.ok(Number(size) <= 11);
    const measured = await sharp({text: {text: word, font: `DejaVu Sans Semi-Bold ${size}`, dpi: 72}}).metadata();
    assert.ok(measured.width! <= cellWidth - 20, `${word} exceeded its cell: ${measured.width}/${cellWidth}`);
  }
  const rendered = await renderClassroomPoster(poster.spec, 0, {quality: "4k"});
  const size = await sharp(pngBytes(rendered.image)).metadata();
  assert.equal(Math.max(size.width!, size.height!), 3840);
});

test("the exact failed request and equivalent classroom ranges use a number specification", () => {
  for (const prompt of ["i need an image about numbers from 1-20", "numbers 1–20", "Number chart from 1 through 20", "counting poster between 1 and 20", "Show numerals 1 to 20"]) {
    const spec = classroomPosterFromPrompt(prompt)!;
    assert.equal(spec.topic, "numbers");
    assert.equal(spec.start, 1); assert.equal(spec.end, 20);
    assert.equal(needsPrecisionImage(prompt), true);
  }
  for (const prompt of ["calculate 20 - 1", "what is 20-1", "subtract the numbers 20-1"])
    assert.equal(classroomPosterFromPrompt(prompt), null);
  for (const prompt of ["rainy landscape", "a cat on a chair"]) assert.equal(classroomPosterFromPrompt(prompt), null);
});

test("numeric chart has 20 inclusive entries once each; spellings and bounds are explicit", () => {
  const result = buildClassroomPoster(classroomPosterFromPrompt("i need an image about numbers from 1-20"));
  assert.deepEqual(result.entries.map(e => e.letter), Array.from({length: 20}, (_, i) => String(i + 1)));
  assert.equal(result.entries[0].word, "One"); assert.equal(result.entries[19].word, "Twenty");
  assert.equal(new Set(result.entries.map(e => e.letter)).size, 20);
  assert.equal((result.svg.match(/data-entry="/g) || []).length, 20);
  for (const n of [0, 1, 19, 20, 21, 40, 58, 90, 99, 100]) assert.ok(numberWord(n));
  assert.equal(numberWord(40), "Forty"); assert.equal(numberWord(99), "Ninety-nine");
  assert.throws(() => classroomPosterFromPrompt("Numbers from 20 to 1"), /ascending/);
  assert.throws(() => classroomPosterFromPrompt("numbers 1-999"), /100/);
  assert.throws(() => classroomPosterFromPrompt("even numbers from 1 to 20"), /every integer/);
  assert.throws(() => classroomPosterFromPrompt("numbers poster"), /range/);
  for (const prompt of ["numbers from -5 to 5", "numbers from 1.5 to 20", "numbers 1/2 to 10"])
    assert.throws(() => classroomPosterFromPrompt(prompt), /whole numbers/);
  assert.throws(() => classroomPosterFromPrompt("numbers 1 to 20 and 50 to 60"), /one inclusive/);
  assert.throws(() => buildClassroomPoster({kind: "poster", topic: "numbers", start: 20, end: 1}), /ascending/);
});

test("alphabet coverage, words and illustration identities are fixed together", () => {
  const result = buildClassroomPoster(classroomPosterFromPrompt("English alphabet chart A-Z"));
  assert.deepEqual(result.entries.map(e => e.letter), letters);
  assert.equal(new Set(result.entries.map(e => e.word)).size, 26);
  assert.deepEqual(result.labels, letters.map(l => l + l.toLowerCase()));
  assert.equal((result.svg.match(/data-entry="/g) || []).length, 26);
  for (const entry of everydayAlphabet) {
    assert.ok(entry.word.toUpperCase().startsWith(entry.letter));
    assert.match(vocabularyIcon(entry, "#1d4ed8"), /<svg/);
  }
  const binding = Object.fromEntries(everydayAlphabet.map(e => [e.letter, e.word]));
  assert.equal(binding.A, "Apple"); assert.equal(binding.C, "Cat"); assert.equal(binding.X, "Xylophone");
  assert.equal(binding.Z, "Zipper");
  assert.ok(Object.isFrozen(everydayAlphabet) && Object.isFrozen(everydayAlphabet[0]));
  const lower = buildClassroomPoster(classroomPosterFromPrompt("alphabet in English lowercase only"));
  assert.deepEqual(lower.labels, letters.map(l => l.toLowerCase()));
  const upper = buildClassroomPoster(classroomPosterFromPrompt("alphabet uppercase only"));
  assert.deepEqual(upper.labels, letters);
  assert.equal(classroomPosterFromPrompt("A to Z chart")?.topic, "alphabet");
  assert.deepEqual(buildClassroomPoster(classroomPosterFromPrompt("letters A to M")).entries.map(e => e.letter), letters.slice(0, 13));
});

test("subject alphabet preserves Grade 4 terms, definitions and instructional associations", () => {
  for (const [prompt, context] of [["Alphabet of social studies Grade 4", ""], ["Make an alphabet chart", "Target grade level: Grade 4. Subject area: Social Studies."]]) {
    const spec = classroomPosterFromPrompt(prompt, context)!;
    assert.equal(spec.topic, "social-studies");
    const resource = buildClassroomPoster(spec);
    assert.deepEqual(resource.entries.map(e => e.letter), letters);
    assert.equal(new Set(resource.entries.map(e => e.word)).size, 26);
    assert.ok(resource.entries.every(e => e.word.toUpperCase().startsWith(e.letter) && e.meaning));
    assert.match(resource.subtitle, /Grade 4/);
    assert.doesNotMatch(resource.svg, /Cartoraphy|Transporation|Xerox of History|Libia/);
    assert.equal(resource.entries.find(e => e.letter === "X")!.word, "X-axis");
    assert.equal(resource.entries.find(e => e.letter === "E")!.word, "Equator");
  }
  assert.ok(socialStudiesAlphabet.every(e => Object.isFrozen(e)));
  assert.throws(() => classroomPosterFromPrompt("alphabet poster about animals"), /reviewed word list/);
  assert.throws(() => classroomPosterFromPrompt("alphabet", "Subject area: Science."), /reviewed word list/);
});

test("unsupported scripts and mixed resources cannot silently become an English chart", () => {
  for (const prompt of ["alphabet in French", "Chinese alphabet poster", "Numbers 1-20 in Luganda", "alphabet in Ελληνικά"])
    assert.throws(() => classroomPosterFromPrompt(prompt), /English only/);
  assert.throws(() => classroomPosterFromPrompt("alphabet and numbers 1-20"), /separate/);
});

test("real service entry produces downloadable PNGs and explicit local-render metadata without a provider call", async () => {
  for (const prompt of ["i need an image about numbers from 1-20", "English alphabet chart", "Alphabet of social studies Grade 4"]) {
    const output = await generateEducationalImage(prompt, "", prompt, {}, undefined, noModel);
    assert.equal(output.generationMethod, "local-classroom-poster");
    const bytes = pngBytes(output.b64_json);
    assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal((await sharp(bytes).metadata()).width, 1200);
    assert.equal(output.posterEntries?.length, prompt.includes("numbers") ? 20 : 26);
    assert.match(output.accuracyWarnings![0], /letters, number names and order are set by software/);
    const saved = await applyAccuracy(output);
    assert.ok(saved.accuracyFigures[0].entries.length);
  }
});

test("four variations, exact original logos and later logo movement preserve the finished chart", async () => {
  const logo = `data:image/png;base64,${(await sharp({create: {width: 30, height: 12, channels: 4, background: "#ff0000"}}).png().toBuffer()).toString("base64")}`;
  const output = await generateEducationalImage("numbers 1-20", "", "Numbers", {layout: "grid", logoMode: "exact"}, logo, noModel);
  assert.equal(output.images?.length, 4);
  assert.equal(output.logoSources?.backgrounds.length, 4);
  assert.equal(new Set(output.logoSources?.backgrounds).size, 4);
  assert.equal(output.logoSources?.logo, logo);
  const moved = await recomposeExactLogo(output.logoSources!, {logoPosition: "bottom-right", logoWidthPercent: 10});
  assert.equal(moved.images?.length, 4);
  assert.notEqual(moved.b64_json, output.b64_json);
});

test("explicit reference edits retain their own path; analysis notes cannot change explicit poster intent", async () => {
  const bytes = await sharp({create: {width: 40, height: 40, channels: 3, background: "#123456"}}).png().toBuffer();
  const reference = `data:image/png;base64,${bytes.toString("base64")}`;
  let calls = 0;
  await generateEducationalImage("Edit this French alphabet poster", "", "Edit", {}, reference, async (_prompt, attachment) => {
    calls++; assert.equal(attachment, reference);
    return {data: [{b64_json: (await sharp({create: {width: 40, height: 40, channels: 3, background: "#abcdef"}}).png().toBuffer()).toString("base64")}]};
  });
  assert.equal(calls, 1);
  const poster = await generateEducationalImage("numbers 1-20\nReference notes: alphabet in French", "", "Numbers", {}, undefined, noModel, "numbers 1-20");
  assert.equal(poster.posterEntries?.length, 20);
});

test("saved poster precision figures survive worksheet exports and slide image fields", async () => {
  const spec = {kind: "poster", topic: "numbers", start: 1, end: 20};
  const figure = await renderAccuracyItem(spec);
  assert.equal(figure.lines.length, 20);
  const slides = await applyAccuracy({language: "en-US", slides: [{title: "Count", content: ["Read aloud."], accuracyItems: [spec]}]});
  assert.match(slides.slides[0].image, /^data:image\/png;base64,/);
  const worksheet = await applyAccuracy({language: "en-US", layout: "writing", title: "Numbers", prompts: [{text: "Write a number."}], accuracyItems: [spec]});
  assert.ok(worksheetPages(worksheet).some(page => page.includes(worksheet.accuracyFigures[0].image)));
});

test("HD/4K requests change real exported resolution and style treatment is disclosed before generation", async () => {
  const result = await renderClassroomPoster({kind: "poster", topic: "numbers", start: 1, end: 20}, 0, {quality: "4k", style: "reallife"});
  const size = await sharp(pngBytes(result.image)).metadata();
  assert.equal(Math.max(size.width!, size.height!), 3840);
  const grid = await generateEducationalImage("numbers 1-20", "", "Numbers", {quality: "4k", layout: "grid"}, undefined, noModel);
  const gridSize = await sharp(pngBytes(grid.b64_json)).metadata();
  assert.equal(Math.max(gridSize.width!, gridSize.height!), 3840);
  assert.match(readFileSync("client/src/components/prompt-input.tsx", "utf8"), /separate picture for every alphabet entry/);
  assert.doesNotMatch(readFileSync("client/src/components/prompt-input.tsx", "utf8"), /shaded paper treatment/);
  const routes = readFileSync("server/routes.ts", "utf8");
  assert.match(routes, /generateImage\(prompt, gradeLevel, subject, imageOptions, referenceImage, originalPrompt\)/);
  assert.match(routes, /parsed\.generationMethod === "local-classroom-poster"\) estimatedCostCents = 0/);
});
