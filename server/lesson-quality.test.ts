import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync, mkdirSync, writeFileSync} from "node:fs";
import sharp from "sharp";
import {PDFDocument} from "pdf-lib";
import {classroomPosterFromPrompt} from "../shared/classroom-poster";
import {buildClassroomPoster, renderClassroomPoster} from "./accuracy/classroom-poster";
import {buildCalendarSequence, renderCalendarSequence} from "./accuracy/calendar-sequence";
import {buildMap, projectCountryLabel} from "./accuracy/geography";
import {renderAccuracyItem, applyAccuracy} from "./accuracy/engine";
import {finalizeLessonQuality} from "./lesson-quality";
import {lessonReviewState, outputImageSize} from "../shared/lesson-quality";
import {reviewArtworkBatch} from "./reference-input";
import {checkedPdfText, embedUnicodeFont} from "./unicode-pdf";
import {overlayCaption} from "./accuracy/labels";
import {worksheetPages} from "./worksheet-export";
import {renderStyledPrecision} from "./accuracy/styled-precision";

const png = async () => (await sharp({create: {width: 128, height: 128, channels: 3, background: "#63a4db"}}).png().toBuffer()).toString("base64");
const bytes = (s: string) => Buffer.from(s.replace(/^data:image\/[^;]+;base64,/, ""), "base64");

test("reported counting cases construct exactly n single-unit slots, including empty zero", () => {
  const board = buildClassroomPoster(classroomPosterFromPrompt("counting poster from 0 to 20"));
  const rows = board.svg.split('data-entry="').slice(1);
  assert.equal(rows.length, 21);
  for (let n = 0; n <= 20; n++) assert.equal((rows[n].match(/data-count-unit=/g) || []).length, n);
  const oranges = buildClassroomPoster(classroomPosterFromPrompt("counting poster 0 to 3 with oranges"));
  assert.match(oranges.subtitle, /orange/);
  assert.equal(oranges.spec.countUnit, "Orange");
  assert.equal(board.entries[3].word, "Three");
  assert.equal(board.entries[0].word, "Zero");
  assert.throws(() => buildClassroomPoster({kind: "poster", topic: "numbers", start: 0, end: 21, countObjects: true}), /0 to 20/);
  assert.throws(() => buildClassroomPoster({kind: "poster", topic: "numbers", end: Infinity}), /Invalid|expected/i);
  assert.throws(() => buildClassroomPoster({kind: "poster", topic: "numbers", start: 1, end: 2, countObjects: true}, 0, false, {photographic: true}), /photograph/);
});

test("letter subsets keep complete requested coverage and distinguish initial sounds from letter names", () => {
  const board = buildClassroomPoster(classroomPosterFromPrompt("letters A to D with phonetic sounds"));
  assert.deepEqual(board.entries.map(e => e.letter), ["A","B","C","D"]);
  assert.match(board.svg, /\/æ\//);
  assert.match(board.subtitle, /British English/);
  const x = buildClassroomPoster(classroomPosterFromPrompt("letters X to Z with phonics"));
  assert.equal(x.entries[0].word, "Xylophone");
  assert.match(x.svg, /\/z\//);
  assert.throws(() => classroomPosterFromPrompt("letters Z to A"), /ascending/);
  assert.throws(() => buildClassroomPoster(board.spec, 0, false, {photographic: true}), /missing/);
});

test("contact-sheet review rejects multiple objects, mismatched subjects, painted text and missing IDs", async () => {
  const image = await png();
  const cell = {id: "apple", subject: "one apple", image, singleUnit: true};
  const call = (rows: any[]): typeof fetch => async (_url, request) => {
    const payload = JSON.parse(String(request?.body));
    assert.match(payload.contents[0].parts[1].inlineData.data, /^[A-Za-z0-9+/=]+$/);
    return Response.json({candidates: [{content: {parts: [{text: JSON.stringify({cells: rows})}]}}]});
  };
  const pass = {id: "apple", subjectMatches: true, containsText: false, styleMatches: true, certain: true, objectCount: 1};
  assert.equal((await reviewArtworkBatch([cell], "photograph", call([pass]))).reviewedCells, 1);
  for (const invalid of [{...pass, objectCount: 2}, {...pass, certain: false}, {...pass, containsText: true}, {...pass, subjectMatches: false}, {...pass, styleMatches: false}])
    await assert.rejects(reviewArtworkBatch([cell], "photograph", call([invalid])), /failed/);
  await assert.rejects(reviewArtworkBatch([cell], "photograph", call([])), /every/);
  await assert.rejects(reviewArtworkBatch([cell, cell], "photograph", call([pass])), /uniquely/);
});

test("counting photo composition uses one reviewed unit asset and never reviews zero as one", async () => {
  const image = await png();
  const seen: any[] = [];
  const review = async (cells: any[]) => {
    seen.push(cells);
    assert.equal(cells[0].singleUnit, true);
    return {method: "recorded-fixture", status: "automated-review", reviewedCells: cells.length, uncertainCells: 0, scope: "Fixture, not a live provider evaluation."};
  };
  const rendered = await renderStyledPrecision({kind: "poster", topic: "numbers", start: 0, end: 3, countObjects: true},
    {style: "reallife"}, 0, async () => ({data: [{b64_json: image}]}), review);
  assert.equal(rendered.lines.length, 4);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].length, 1);
  await renderStyledPrecision({kind: "poster", topic: "numbers", start: 0, end: 0, countObjects: true},
    {style: "reallife"}, 0, async () => ({data: [{b64_json: image}]}), async () => { throw new Error("Zero must not require an object."); });
});

test("geographic pins use trusted projected coordinates; missing and nonfinite values never become centre pins", () => {
  assert.deepEqual(projectCountryLabel({LABEL_X: 0, LABEL_Y: 0}, () => [100,200]), [100,200]);
  for (const value of [undefined, NaN, Infinity, -Infinity, 181, "30"])
    assert.throws(() => projectCountryLabel({LABEL_X: value, LABEL_Y: 0}, () => [500,300]), /invalid/);
  assert.throws(() => projectCountryLabel({LABEL_X: 30, LABEL_Y: 91}, () => [500,300]), /invalid/);
  assert.throws(() => projectCountryLabel({LABEL_X: 30, LABEL_Y: 0}, () => [NaN,300]), /projected/);
  assert.throws(() => buildMap({kind: "map", countries: ["UGA","UGA"]}), /unique/);
  const map = buildMap({kind: "map", countries: ["UGA","VNM"]});
  assert.deepEqual(map.names, ["Uganda", "Vietnam"]);
  assert.match(map.source, /Natural Earth/);
  assert.match(map.source, /disputed/);
  assert.match(map.svgBody, /1\. Uganda/);
});

test("quality records describe actual files and become stale after edits without falsely certifying legacy content", async () => {
  const figure = await renderClassroomPoster({kind: "poster", topic: "numbers", start: 1, end: 20});
  const document = await applyAccuracy({title: "Number lesson", language: "en-US", slides: [{title: "Numbers", content: ["Read each number."], image: figure.image}]});
  document.accuracyFigures = [figure];
  await finalizeLessonQuality(document, "presentation", {style: "reallife", quality: "hd"});
  assert.equal(lessonReviewState(document), "current");
  assert.equal(document.accuracyReport.contract.assets.length, 1);
  assert.equal(document.accuracyReport.contract.assets[0].mime, "image/png");
  assert.equal(document.accuracyReport.contract.selection.style, "reallife");
  document.slides[0].title = "Teacher changed the lesson";
  assert.equal(lessonReviewState(document), "edited");
  assert.equal(lessonReviewState({title: "Legacy"}), "legacy");
  figure.entries[2].word = "THRUE";
  await assert.rejects(finalizeLessonQuality({accuracyFigures: [figure]}, "worksheet"), /associations/);
  figure.entries.splice(0, 1);
  await assert.rejects(finalizeLessonQuality({accuracyFigures: [figure]}, "worksheet"), /coverage/);
});

test("calendar names stay complete and localised; labels and composite export retain actual paid size", async () => {
  for (const sequence of ["weekdays","months"]) {
    const resource = buildCalendarSequence({kind: "sequence", sequence, layout: "wheel", locale: "fr-FR"});
    assert.equal(new Set(resource.labels).size, sequence === "weekdays" ? 7 : 12);
    const figure = await renderCalendarSequence(resource.spec);
    await finalizeLessonQuality({accuracyFigures: [figure]}, "worksheet");
    figure.lines[0] = "bad label";
    await assert.rejects(finalizeLessonQuality({accuracyFigures: [figure]}, "worksheet"), /vocabulary/);
  }
  const captioned = await overlayCaption(await png(), "Which day?", "École · /æ/ · Thursday", {quality: "4k"});
  const size = await sharp(bytes(captioned)).metadata();
  assert.equal(Math.max(size.width!, size.height!), 3840);
  assert.deepEqual(outputImageSize(1500,1300,"4k"), {width: 3840, height: 3328});
  assert.throws(() => outputImageSize(NaN, 1300, "4k"), /dimensions/);
});

test("PDF embeds supported Unicode unchanged and reports unsupported layout instead of transliteration", async () => {
  const text = "Tiếng Việt · École · șț · /æ/ /dʒ/ · Which day?";
  assert.equal(checkedPdfText(text), text);
  assert.throws(() => checkedPdfText("a".repeat(51), 50), /no text was truncated/);
  assert.throws(() => checkedPdfText("中文"), /not support/);
  assert.throws(() => checkedPdfText("مرحبا"), /right-to-left/);
  const pdf = await PDFDocument.create();
  const font = await embedUnicodeFont(pdf);
  pdf.addPage([700,300]).drawText(text, {font, x: 20, y: 150, size: 18});
  const output = await pdf.save();
  const {getDocument} = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const document = await getDocument({data: Uint8Array.from(output), useSystemFonts: false}).promise;
  const extracted = await (await document.getPage(1)).getTextContent();
  assert.equal(extracted.items.filter((item: any) => "str" in item).map((item: any) => item.str).join(""), text);
  await document.cleanup?.();
});

test("attachment consolidation keeps one common uploader, separate PDF flow and intended mind-map slots", () => {
  const source = readFileSync("client/src/components/prompt-input.tsx", "utf8");
  assert.equal((source.match(/data-testid="button-upload-reference"/g) || []).length, 1);
  assert.equal((source.match(/data-testid="input-reference-image"/g) || []).length, 1);
  assert.doesNotMatch(source, /Reference image upload for presentations/);
  for (const marker of ["button-upload-pdf","button-use-saved-logo","button-mindmap-upload-","Use readable portion anyway"]) assert.ok(source.includes(marker));
  assert.match(source, /uploadVersion\.current\+\+;/);
});

test("inspection artifacts preserve the same figures in worksheet export and downloaded PNG bytes", async () => {
  const directory = "generated-artifacts/lesson-quality";
  mkdirSync(directory, {recursive: true});
  const counting = await renderClassroomPoster({kind: "poster", topic: "numbers", start: 0, end: 10, countObjects: true});
  const days = await renderCalendarSequence({kind: "sequence", sequence: "weekdays", layout: "wheel"});
  const map = await renderAccuracyItem({kind: "map", countries: ["UGA","VNM"]});
  for (const [name, figure] of [["counting",counting],["weekdays",days],["country-map",map]] as const) {
    const content = await applyAccuracy({title: name, layout: "writing", prompts: [{text: "Discuss with your teacher."}]});
    content.accuracyFigures = [figure];
    assert.ok(worksheetPages(content).some(page => page.includes(figure.image)));
    const data = bytes(figure.image);
    assert.equal((await sharp(data).metadata()).format, "png");
    writeFileSync(`${directory}/${name}.png`, data);
  }
  const deck = await applyAccuracy({title: "Synthetic counting acceptance", language: "en-US", style: "textAndImages", layout: "single",
    slides: [{title: "Count zero to three", content: ["Zero means no objects.", "École · /æ/ · Which day?"], notes: "Synthetic fixture only.",
      accuracyItems: [{kind: "poster", topic: "numbers", start: 0, end: 3, countObjects: true}]}]}, {quality: "4k"});
  await finalizeLessonQuality(deck, "presentation", {quality: "4k", style: "animation"});
  writeFileSync(`${directory}/browser-fixture.json`, JSON.stringify({id: 9000001, userId: "lesson-test-only", type: "presentation",
    title: deck.title, prompt: "Synthetic counting fixture", content: JSON.stringify(deck), createdAt: new Date().toISOString()}));
});
