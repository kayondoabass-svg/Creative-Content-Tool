import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import JSZip from "jszip";
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {createGeminiImageGenerator} from "./geminiImageService";
import {imageProviderSettings, presentationImageOptions, requireImageQualityAccess, worksheetImageOptions} from "./image-settings";
import {generateEducationalImage} from "./educationalImageService";
import {generateToolIllustration, formatToolIllustration} from "./tool-illustration";
import {applyAccuracy, renderAccuracyItem} from "./accuracy/engine";
import {buildClassroomPoster} from "./accuracy/classroom-poster";
import {renderStyledPrecision} from "./accuracy/styled-precision";
const fixtureReview = async (cells: {id: string}[]) => ({method: "recorded-test-fixture", status: "automated-review",
  reviewedCells: cells.length, uncertainCells: 0, scope: "Local fixture only; no model was called."});
import {runGeneration, generatedImageCount} from "./generation-budget";
import {preparePptxImage} from "../client/src/lib/pptx-images";
import {recomposeExactLogo} from "./exactLogoService";
import {classroomPosterFromPrompt} from "../shared/classroom-poster";
const PptxGenJS = createRequire(import.meta.url)("pptxgenjs");

// Synthetic fixtures test dimensions/compositing, not photographic realism.
const fixtures = new Map<string, Promise<string>>();
function png(edge: number, color = "#bc3434") {
  const key = `${edge}:${color}`;
  if (!fixtures.has(key)) fixtures.set(key, sharp({create: {width: edge, height: edge, channels: 3, background: color}}).png().toBuffer().then(b => b.toString("base64")));
  return fixtures.get(key)!;
}
const bytes = (value: string) => Buffer.from(value.replace(/^data:image\/[^;]+;base64,/, ""), "base64");
const response = (images: any[]) => new Response(JSON.stringify({candidates: [{content: {parts: images}}]}), {status: 200, headers: {"Content-Type": "application/json"}});
const part = (image: string, thought = false) => ({thought, inlineData: {mimeType: "image/png", data: image}});

test("native 4K sends imageConfig, uses a capable model and ignores thought images", async () => {
  const calls: any[] = [];
  const final = await png(4096);
  const draft = await png(1024);
  const generate = createGeminiImageGenerator({getApiKey: () => "unit-test", request: async (url, init) => {
    calls.push({url: String(url), body: JSON.parse(String(init?.body))});
    return response([part(draft, true), part(final)]);
  }});
  await runGeneration(async () => {
    const output = await generate("A real-life photo", undefined, undefined, {imageSize: "4K", aspectRatio: "1:1"});
    assert.equal(output.data[0].b64_json, final);
    assert.equal(generatedImageCount(), 1);
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /gemini-3\.1-flash-image:generateContent/);
  assert.deepEqual(calls[0].body.generationConfig.imageConfig, {imageSize: "4K", aspectRatio: "1:1"});
});

test("4K cannot silently accept a 1K result or fall back to a non-4K model", async () => {
  const urls: string[] = [], small = await png(1024);
  const generate = createGeminiImageGenerator({getApiKey: () => "unit-test", request: async url => {
    urls.push(String(url)); return response([part(small)]);
  }});
  await assert.rejects(generate("photo", undefined, undefined, {imageSize: "4K"}), /No lower-resolution substitute/);
  assert.equal(urls.length, 3);
  assert.ok(urls.every(url => !url.includes("gemini-2.5") && !url.includes(":predict")));
});

test("HD requests native 2K and preserves reference attachments", async () => {
  const image = await png(2048);
  const generate = createGeminiImageGenerator({getApiKey: () => "unit-test", request: async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.generationConfig.imageConfig.imageSize, "2K");
    assert.equal(body.contents[0].parts[1].inlineData.data, image);
    return response([part(image)]);
  }});
  assert.equal((await generate("edit", `data:image/png;base64,${image}`, undefined, {imageSize: "2K"})).data[0].b64_json, image);
});

test("nested provider jobs share a maximum of three active requests", async () => {
  const image = await png(1024);
  let active = 0, peak = 0;
  const generate = createGeminiImageGenerator({getApiKey: () => "unit-test", request: async () => {
    active++; peak = Math.max(peak, active);
    await new Promise(r => setTimeout(r, 5));
    active--; return response([part(image)]);
  }});
  await Promise.all(Array.from({length: 10}, () => generate("photo")));
  assert.equal(peak, 3);
});

test("provider timeout covers the response body, not just HTTP headers", {timeout: 3000}, async () => {
  let aborted = 0;
  const generate = createGeminiImageGenerator({getApiKey: () => "unit-test", request: async (_url, init) =>
    new Response(new ReadableStream({start(controller) {
      init?.signal?.addEventListener("abort", () => { aborted++; controller.error(new Error("body aborted")); }, {once: true});
    }}), {status: 200})});
  await assert.rejects(generate("photo", undefined, Date.now() + 400, {imageSize: "4K"}), /No lower-resolution substitute/);
  assert.ok(aborted >= 1 && aborted <= 3);
});

test("paid settings stay unchanged; unavailable paid access fails instead of downgrading", () => {
  for (const quality of ["3d", "hd", "4k"] as const) {
    const options = {quality, style: "reallife" as const};
    requireImageQualityAccess(options, true);
    assert.equal(options.quality, quality);
    assert.throws(() => requireImageQualityAccess(options, false), /not downgraded/);
    assert.equal(options.quality, quality);
  }
  requireImageQualityAccess({quality: "2d", style: "reallife"}, false);
  assert.deepEqual(imageProviderSettings({quality: "4k", layout: "grid"}), {imageSize: "2K", aspectRatio: "1:1"});
  assert.equal(imageProviderSettings({quality: "4k"}).imageSize, "4K");
  assert.deepEqual(presentationImageOptions({imageStyle: "reallife", imageQuality: "4k"}), {style: "reallife", quality: "4k"});
  assert.deepEqual(presentationImageOptions({style: "textOnly", imageStyle: "reallife", imageQuality: "3d"}), {style: "animation", quality: "2d"});
  assert.equal(worksheetImageOptions(false, "real life photos").style, "animation");
  assert.equal(worksheetImageOptions(true, "real life photos").style, "reallife");
  assert.equal(classroomPosterFromPrompt("English alphabet chart using photographs")?.topic, "alphabet");
  assert.equal(classroomPosterFromPrompt("numbers 1-20 in photorealistic style")?.topic, "numbers");
  assert.throws(() => classroomPosterFromPrompt("alphabet chart language: unsupported"), /English only/);
});

test("Real-life alphabet uses 26 separate picture requests; four-image/logo exports retain them and final accuracy does not replace them", async () => {
  await runGeneration(async () => {
    const calls: string[] = [], logo = `data:image/png;base64,${await png(32, "#064e3b")}`;
    const options = {style: "reallife", quality: "4k", layout: "grid", logoMode: "exact"} as const;
    const generate = async (prompt: string, reference?: string, _deadline?: number, settings?: any) => {
      assert.equal(reference, undefined);
      assert.equal(settings.imageSize, "1K");
      assert.ok(!prompt.includes(logo));
      calls.push(prompt);
      return {data: [{b64_json: await png(512, calls.length === 1 ? "#bc3434" : "#226b4d")}]};
    };
    const result = await generateEducationalImage("English alphabet chart", "", "Alphabet", options, logo, generate, "English alphabet chart", fixtureReview);
    assert.equal(calls.length, 26);
    assert.ok(calls.every(p => /Real-life photograph/.test(p) && /ONE assigned alphabet cell/.test(p)));
    assert.equal(result.generationMethod, "hybrid-precision-artwork");
    assert.equal(result.posterEntries?.length, 26);
    assert.equal(result.images?.length, 4);
    const grid = await sharp(bytes(result.b64_json)).metadata();
    assert.equal(Math.max(grid.width!, grid.height!), 3840);
    const base = buildClassroomPoster({kind: "poster", topic: "alphabet"});
    const picture = bytes(result.logoSources!.backgrounds[0]);
    const size = await sharp(picture).metadata();
    const scale = size.height! / base.height;
    const pixel = await sharp(picture).extract({left: Math.round(145 * scale), top: Math.round(277 * scale), width: 1, height: 1}).removeAlpha().raw().toBuffer();
    assert.ok(pixel[0] > 150 && pixel[1] < 100); // Photo pixels survived the PNG export, not just HTML.
    const checked = await applyAccuracy(JSON.parse(JSON.stringify(result)), options,
      (raw, _student, selected) => renderStyledPrecision(raw, selected, 0, generate, fixtureReview));
    assert.equal(calls.length, 26); // Request-scoped cache prevents a second round of 26 calls.
    assert.equal(checked.b64_json, result.b64_json);
    assert.equal(checked.accuracyFigures[0].image, `data:image/png;base64,${result.logoSources!.backgrounds[0]}`);
    const moved = await recomposeExactLogo(result.logoSources!, {...options, logoPosition: "bottom-left"});
    assert.equal(moved.images?.length, 4);
  });
});

test("A–D PowerPoint slides do not receive a whole-alphabet substitute and object photos keep their style/4K request", async () => {
  const data = await applyAccuracy({language: "en", slides: [{
    title: "Amazing A, B, C, D!", content: ["Apple, ball, cat and dog."],
    accuracyItems: [{kind: "poster", topic: "alphabet"}],
  }]}, {style: "reallife", quality: "4k"}, async () => { throw new Error("A partial slide must not render a full alphabet."); });
  assert.deepEqual(data.slides[0].accuracyItems, []);
  assert.equal(data.slides[0].image, undefined);
  const image = await png(4096);
  let called = false;
  const result = await generateToolIllustration("An alphabet illustration of letters A, B, C, D with apple, ball, cat and dog", {style: "reallife", quality: "4k"},
    async () => { throw new Error("A partial slide must not become a full alphabet chart"); },
    async (prompt, _ref, _deadline, settings) => {
      called = true; assert.equal(settings?.imageSize, "4K"); assert.match(prompt, /real-life photographic/);
      return {data: [{b64_json: image}]};
    });
  assert.equal(called, true);
  assert.match(result, /^data:image\/(?:png|jpeg);base64,/);
  const size = await sharp(bytes(result)).metadata();
  assert.equal(size.width, 4096); assert.equal(size.height, 4096);
});

test("photo storage reduces bytes without reducing native pixels or mislabeling JPEG as PNG", async () => {
  const original = await sharp({create: {width: 512, height: 512, channels: 3, noise: {type: "gaussian", mean: 128, sigma: 40}}}).png().toBuffer();
  const image = await formatToolIllustration(original.toString("base64"), {style: "reallife", quality: "4k"});
  assert.match(image, /^data:image\/jpeg;base64,/);
  const output = bytes(image), size = await sharp(output).metadata();
  assert.equal(size.width, 512); assert.equal(size.height, 512);
  assert.ok(output.length < original.length);
  assert.equal(await preparePptxImage(image), image);
});

test("computed calendar sequences honor actual 4K output", async () => {
  const figure = await renderAccuracyItem({kind: "sequence", sequence: "weekdays"}, false, {quality: "4k"});
  const size = await sharp(bytes(figure.image)).metadata();
  assert.equal(size.width, 3840); assert.equal(size.height, 3840);
  assert.equal(figure.lines.length, 7);
});

test("3D invokes dimensional artwork and failed Real-life generation never falls back to icons", async () => {
  let calls = 0;
  const image = await png(1024);
  const result = await generateEducationalImage("numbers 1-20", "", "Numbers", {quality: "3d"}, undefined, async prompt => {
    calls++; assert.match(prompt, /three-dimensional rendered/); return {data: [{b64_json: image}]};
  });
  assert.equal(calls, 1); assert.equal(result.generationMethod, "hybrid-precision-artwork");
  await assert.rejects(runGeneration(() => generateEducationalImage("English alphabet chart", "", "Alphabet", {style: "reallife"}, undefined,
    async () => ({data: [{}]}))), /No icon substitute or incomplete alphabet/);
});

test("PowerPoint ZIP embeds the original native 4K image, not a 900-pixel re-encode", async () => {
  const image = await png(3840), uri = `data:image/png;base64,${image}`;
  assert.equal(await preparePptxImage(uri), uri);
  const deck = new PptxGenJS(); deck.addSlide().addImage({data: await preparePptxImage(uri), x: 0, y: 0, w: 5, h: 5});
  const buffer = await deck.write({outputType: "nodebuffer"});
  const zip = await JSZip.loadAsync(buffer as Buffer);
  const media = Object.keys(zip.files).find(name => /^ppt\/media\/.*\.png$/.test(name));
  assert.ok(media);
  const embedded = await zip.file(media)!.async("nodebuffer");
  const metadata = await sharp(embedded).metadata();
  assert.equal(metadata.width, 3840); assert.equal(metadata.height, 3840);
  assert.deepEqual(embedded, Buffer.from(image, "base64"));
  const jpeg = (await sharp(bytes(image)).jpeg().toBuffer()).toString("base64");
  assert.equal(await preparePptxImage(`data:image/png;base64,${jpeg}`), `data:image/jpeg;base64,${jpeg}`);
});

test("all image-enabled teaching tools use the common style/resolution carrier", () => {
  const routes = readFileSync("server/routes.ts", "utf8");
  for (const object of ["task.prompt", "frame.imagePrompt", "item.prompt", "imagePrompt", "pair.imagePrompt", "gameContent.imagePrompt"])
    assert.ok(routes.includes(`generateToolIllustration(${object},`), `${object} bypassed selected options`);
  assert.doesNotMatch(readFileSync("client/src/components/generated-content-display.tsx", "utf8"), /const MAX = 900/);
});
