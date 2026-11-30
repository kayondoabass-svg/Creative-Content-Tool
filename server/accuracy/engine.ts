import sharp from "sharp";
import { z } from "zod";
import { calculate } from "./maths";
import { buildCalendar, calendarSchema, dateOnly } from "./calendar";
import { buildMap, escapeXml, mapSchema } from "./geography";
import { checkSpelling } from "./spelling";
import { sequenceSchema, renderCalendarSequence } from "./calendar-sequence";
import { classroomPosterSchema } from "../../shared/classroom-poster";
import { renderClassroomPoster } from "./classroom-poster";
import type {ImageOptions} from "../../shared/schema";
import {hasGeneratedArtwork, precisionBackdrop, renderStyledPrecision} from "./styled-precision";
import {memoizeGenerationImage} from "../generation-budget";
import {softwareImageEdge} from "../image-settings";

export const ACCURACY_VERSION = "classroom-accuracy-4";
const mathsSchema = z.object({ kind: z.literal("math"), expression: z.string().min(1).max(160) }).strict();
export const itemSchema = z.discriminatedUnion("kind", [mathsSchema, calendarSchema, mapSchema, sequenceSchema, classroomPosterSchema]);
export const ACCURACY_INSTRUCTIONS = `
PRECISION TOOLS: When your JSON lesson includes arithmetic, month calendars or country maps, add "accuracyItems" (at most 4 per object, 12 in the whole document) on the relevant slide or worksheet root:
{"kind":"math","expression":"24 * 3"} (software computes the result; never invent a result or use this for symbolic algebra);
{"kind":"calendar","year":2028,"month":2,"weekStartsOn":1,"locale":"en-GB","events":[]} (Gregorian, explicit year/month, events must have day and label);
{"kind":"map","countries":["UGA","VNM"]} (uppercase ISO alpha-3 country codes; no invented coordinates or map image prompts).
{"kind":"sequence","sequence":"weekdays","layout":"wheel","weekStartsOn":1,"locale":"en-US"} (exactly 7 full day names; use sequence:"months" for 12 full month names, layout:"list" for a chart).
{"kind":"poster","topic":"numbers","start":1,"end":20,"language":"en"} (every inclusive integer in order; a requested 1-20 chart is NOT subtraction).
Use firstLetter/lastLetter for a requested consecutive alphabet subset, e.g. {"kind":"poster","topic":"alphabet","firstLetter":"A","lastLetter":"D","includePhonics":true}. includePhonics shows British-English initial sounds for the bank's example words, not letter names. Do not substitute the bank for different examples specified by the teacher: keep those words as native slide text with matching text-free object illustrations.
For numbers with countable objects use {"kind":"poster","topic":"numbers","start":0,"end":10,"countObjects":true}; this bounded board repeats exactly one apple per unit, supports 0–20, and zero has no objects.
{"kind":"poster","topic":"alphabet","letterCase":"both","language":"en"} (English A-Z with reviewed word/symbol associations; topic:"social-studies" uses the Grade 4 starter bank).
Alphabet and number charts MUST use these tools, never whole image-model lettering. Do not silently use this English bank for another language or subject. Social-studies symbols are not photographs or factual boundary maps.
Keep the existing required content schema and all requested activities. These items supplement, not replace, the lesson.
Country boundaries, calendar grids, day/week wheels and month-name charts MUST use these tools, not image prompts. Never draw a claimed accurate map, calendar or calendar-vocabulary lettering with an image model.
Use accuracyItems only when relevant. Text-only lessons must retain all educational content in their text.
For spelling, return "language" as the actual BCP47 language tag, and optional "dictionaryExceptions" for genuine proper names/subject terms (maximum 40). Do not use exceptions to hide spelling errors.
Do not claim every fact is verified. The tools do not prove a word problem was translated into the right expression or verify historical/holiday claims.
`;
export function clockContext(now = new Date()) {
  return `Server UTC timestamp: ${now.toISOString()}. This is NOT the teacher's local date. Resolve relative dates only when a timezone or explicit date is supplied; otherwise state the UTC assumption.`;
}
/** Stack 1–4 precision figures without resizing text or duplicating panels. */
export async function composeAccuracyFigures(images: string[], options: ImageOptions = {}) {
  if (!images.length || images.length > 4) throw new Error("Use 1–4 precision figures per composition.");
  const buffers = images.map(image => {
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image)) throw new Error("A precision figure is not a local PNG.");
    return Buffer.from(image.split(",")[1], "base64");
  });
  const sizes = await Promise.all(buffers.map(buffer => sharp(buffer).metadata()));
  const originalWidth = Math.max(...sizes.map(size => size.width || 0));
  const originalHeight = sizes.reduce((sum, size) => sum + (size.height || 0), 0);
  const edge = softwareImageEdge(options);
  const scale = edge ? Math.min(1, edge / Math.max(originalWidth, originalHeight)) : 1;
  const widths = sizes.map(s => Math.max(1, Math.round(s.width! * scale)));
  let originalTop = 0;
  const heights = sizes.map(s => {
    const top = Math.round(originalTop * scale);
    originalTop += s.height!;
    return Math.max(1, Math.round(originalTop * scale) - top);
  });
  const width = Math.max(...widths), height = heights.reduce((a, b) => a + b, 0);
  if (!width || !height || width * height > (edge ? 16_000_000 : 8_000_000)) throw new Error("Precision composition is too large.");
  let top = 0;
  const layers = [];
  for (const [i, buffer] of buffers.entries()) {
    const input = scale === 1 ? buffer : await sharp(buffer).resize(widths[i], heights[i]).png().toBuffer();
    layers.push({input, left: 0, top}); top += heights[i];
  }
  return (await sharp({ create: { width, height, channels: 4, background: "white" } }).composite(layers).png().toBuffer()).toString("base64");
}
export async function renderAccuracyItem(raw: unknown, student = false, options: ImageOptions = {}, variation = 0) {
  const item = itemSchema.parse(raw);
  if (item.kind === "poster" || item.kind === "sequence") return renderStyledPrecision(item, options, variation);
  let title = "", body = "", lines: string[] = [], source = "", legend: string[] = [];
  let computedAnswer: string | undefined;
  if (item.kind === "math") {
    const value = calculate(item.expression);
    title = "Computed arithmetic";
    computedAnswer = value.answer;
    lines = [`${value.expression} = ${student ? "________" : value.answer}`];
    body = `<text x="500" y="230" text-anchor="middle" font-size="38">${escapeXml(lines[0])}</text>`;
    source = "Exact rational arithmetic; computed expression, not a verification of word-problem interpretation.";
  } else if (item.kind === "calendar") {
    const cal = buildCalendar(item);
    title = cal.title;
    lines = [cal.title, ...cal.events.map(e => `${e.day}: ${e.label}`)];
    legend = cal.events.map(e => `${e.day}: ${e.label}`);
    body = cal.weekdays.map((day, i) => `<text x="${55 + i * 135}" y="105" font-size="19">${escapeXml(day)}</text>`).join("");
    body += cal.cells.map((day, i) => {
      const x = 30 + i % 7 * 135, y = 125 + Math.floor(i / 7) * 61;
      return `<rect x="${x}" y="${y}" width="130" height="57" fill="#f1f5f9" stroke="#cbd5e1"/><text x="${x + 8}" y="${y + 26}" font-size="22">${day || ""}</text>${day && cal.events.some(e => e.day === day) ? `<circle cx="${x + 113}" cy="${y + 13}" r="5" fill="#0f766e"/>` : ""}`;
    }).join("");
    source = cal.convention + " Event labels are supplied, not verified holidays.";
  } else {
    const map = buildMap(item, variation); title = map.names.join(", "); body = map.svgBody;
    lines = map.names; source = map.source;
  }
  const height = 640 + legend.length * 24;
  const background = hasGeneratedArtwork(options) ? await precisionBackdrop(item.kind, options) : undefined;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${height}"><rect width="100%" height="100%" fill="white"/>${background ? `<image href="data:image/png;base64,${background}" width="1000" height="${height}" preserveAspectRatio="xMidYMid slice"/><rect width="1000" height="${height}" fill="white" fill-opacity=".87"/>` : ""}<g font-family="DejaVu Sans, sans-serif" fill="#0f172a"><text x="25" y="35" font-size="22">${escapeXml(title.slice(0, 80))}</text>${body}${legend.map((line, i) => `<text x="25" y="${600 + i * 24}" font-size="16">${escapeXml(line)}</text>`).join("")}<text x="25" y="${height - 12}" font-size="12">BrightBoard · ${item.kind === "map" ? "Natural Earth 1:110m · Generalized boundaries; disputed areas exist" : "Computed classroom resource · Check lesson context"}</text></g></svg>`;
  const edge = softwareImageEdge(options);
  const image = sharp(Buffer.from(svg), { limitInputPixels: 2_000_000 });
  const png = await (edge ? image.resize({width: edge, height: edge, fit: "inside"}) : image).png().toBuffer();
  return { kind: item.kind, title, lines, source, computedAnswer, image: `data:image/png;base64,${png.toString("base64")}`, spec: item };
}

/** Verify narrowly recognized assertions; do not pretend this understands all prose. */
export function verifyAssertions(text: string) {
  // Incorrect examples and quiz distractors are legitimate teaching material.
  // Structured questions are checked separately, including their answer keys.
  if (/\b(?:false|incorrect|wrong|mistake|which|not equal)\b|(?:^|\n)\s*[A-D][).]/i.test(text)) return;
  const expression = /(?<![\w./])(-?\d+(?:\.\d+)?(?:\s*[+*×÷/^−-]\s*-?\d+(?:\.\d+)?)+)\s*=\s*(-?\d+(?:\.\d+)?(?:\/\d+)?)(?![\w./])/gu;
  for (const match of text.matchAll(expression)) {
    const expected = calculate(match[1]), actual = calculate(match[2]);
    if (expected.numerator !== actual.numerator || expected.denominator !== actual.denominator) throw new Error(`Arithmetic check failed: ${match[0]}. Correct the exercise and answer key before publishing.`);
  }
  const weekday = /\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+(\d{4}-\d{2}-\d{2})\b/gi;
  for (const match of text.matchAll(weekday)) {
    const expected = new Intl.DateTimeFormat("en", { weekday: "long", timeZone: "UTC" }).format(dateOnly(match[2]));
    if (expected.toLowerCase() !== match[1].toLowerCase()) throw new Error(`Calendar check failed: ${match[2]} is ${expected}.`);
  }
}
function verifyQuestion(value: any) {
  const question = value.question ?? value.statement ?? value.text;
  if (typeof question !== "string") return;
  if (typeof value.answer === "boolean") {
    const equation = question.trim().match(/^(-?[\d\s.+*/()^×÷−-]+)\s*=\s*(-?[\d\s.+*/()^×÷−-]+)[.!]?$/);
    if (equation) {
      const left = calculate(equation[1]), right = calculate(equation[2]);
      const truth = left.numerator === right.numerator && left.denominator === right.denominator;
      if (truth !== value.answer) throw new Error("An arithmetic true/false answer key is incorrect.");
    }
    return;
  }
  const match = question.trim().match(/^(?:(?:what is|calculate|evaluate|solve)\s*:?\s*)?(-?\d+(?:\.\d+)?(?:\s*[+*/^×÷−-]\s*-?\d+(?:\.\d+)?)+)\s*[?=.!]?\s*$/i);
  if (!match) return; // Word-problem interpretation is deliberately not certified.
  let answer = value.answer ?? value.correct;
  if (Array.isArray(value.options) && typeof answer === "string" && /^[A-D]$/i.test(answer)) answer = value.options[answer.toUpperCase().charCodeAt(0) - 65];
  else if (typeof answer === "string" && /^[a-d]$/.test(answer) && typeof value[answer] === "string") answer = value[answer];
  if (typeof answer !== "string" && typeof answer !== "number") return;
  const numeric = String(answer).replace(/^[A-D][).:]\s*/i, "").trim();
  if (!/^-?\d+(?:\.\d+)?(?:\/\d+)?$/.test(numeric)) throw new Error("A supported arithmetic question has no numeric answer.");
  const expected = calculate(match[1]), actual = calculate(numeric);
  if (expected.numerator !== actual.numerator || expected.denominator !== actual.denominator) throw new Error("An arithmetic exercise has an incorrect answer key.");
}
const privateOrNonText = /^(?:image|images|imageUrl|imagePrompt|imagePrompts|b64_json|file|url|src|reference|logo|accuracy|dictionaryExceptions|language|spec)/i;
export async function applyAccuracy(document: any, options: ImageOptions = {}, renderItem = renderAccuracyItem) {
  // A root-level precision request in a presentation belongs to an existing
  // slide, so its PNG is included by the established PPT and TV exporters.
  if (Array.isArray(document.slides) && document.slides.length && Array.isArray(document.accuracyItems) && document.accuracyItems.length) {
    const first = document.slides[0];
    first.accuracyItems = [...(first.accuracyItems || []), ...document.accuracyItems];
    delete document.accuracyItems;
  }
  const texts: string[] = [];
  let budget = 12, nodes = 0;
  const figures: any[] = [];
  async function walk(value: any, depth = 0, checkAssertions = true): Promise<void> {
    if (++nodes > 12000 || depth > 20) throw new Error("Lesson is too complex to check safely.");
    if (typeof value === "string") { if (value.length < 20000) { if (checkAssertions) verifyAssertions(value); texts.push(value); } return; }
    if (Array.isArray(value)) { for (const child of value) await walk(child, depth + 1, checkAssertions); return; }
    if (!value || typeof value !== "object") return;
    verifyQuestion(value);
    const isQuestion = value.answer !== undefined || value.correct !== undefined || value.options !== undefined || value.isTrue !== undefined;
    if (value.accuracyItems !== undefined) {
      let items = z.array(itemSchema).max(4).parse(value.accuracyItems);
      const title = String(value.title || "");
      const scopedLetters = title.match(/\b[A-Z]\b/g) || [];
      if (Array.isArray(value.content) && !/\b(?:full|complete)\b|A\s*(?:-|–|—|to|through)\s*Z/i.test(title) &&
          (scopedLetters.length >= 2 || (scopedLetters.length === 1 && /\bletter\b/i.test(title)))) {
        const before = items.length;
        items = items.filter(item => item.kind !== "poster" || item.topic === "numbers" || item.firstLetter !== "A" || item.lastLetter !== "Z");
        value.accuracyItems = items;
        if (items.length < before && !value.imagePrompt && !value.imagePrompts?.length) {
          value.imagePrompt = `Show the physical objects mentioned in these teaching examples, without written characters: ${value.content.filter((line: unknown) => typeof line === "string").join(" ").slice(0, 1800)}`;
        }
      }
      budget -= items.length;
      if (budget < 0) throw new Error("Use at most 12 precision figures per lesson.");
      const rendered = [];
      for (const item of items) rendered.push(await memoizeGenerationImage(
        `accuracy-render:${JSON.stringify([item, options.style, options.quality, !!document.layout && !document.slides])}`,
        () => renderItem(item, !!document.layout && !document.slides, options)));
      // Existing slide image fields survive preview, PPT export, TV and sharing.
      if (Array.isArray(value.content) && value.title && rendered.length) {
        value.image = rendered.length === 1 ? rendered[0].image : `data:image/png;base64,${await composeAccuracyFigures(rendered.map(r => r.image), options)}`;
        value.images = rendered.map(r => r.image);
        for (const result of rendered) if (result.kind === "math") value.content.push(...result.lines.filter(line => !value.content.includes(line)));
      } else figures.push(...rendered);
    }
    for (const [key, child] of Object.entries(value)) if (!privateOrNonText.test(key)) await walk(child, depth + 1, checkAssertions && !isQuestion);
  }
  await walk(document);
  if (typeof document.content === "string" && figures.length) {
    const supplement = figures.flatMap(f => f.lines).join("\n");
    if (supplement && !document.content.includes(supplement)) document.content += `\n\nComputed reference:\n${supplement}`;
  }
  const exceptions = z.array(z.string().max(60)).max(40).parse(document.dictionaryExceptions || []);
  // No language guess is treated as a verified dictionary choice.
  const locale = typeof document.language === "string" ? document.language : "und";
  const spelling = checkSpelling(texts.slice(0, 500), locale, exceptions);
  document.accuracyFigures = figures;
  document.accuracyReport = { version: ACCURACY_VERSION, generatedAt: new Date().toISOString(), spelling,
    scope: "Supported arithmetic assertions and supplied precision specifications only. Other facts, word-problem interpretation, grammar and image lettering are not certified." };
  return document;
}
