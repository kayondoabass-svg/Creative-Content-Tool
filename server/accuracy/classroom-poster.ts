import sharp from "sharp";
import { classroomPosterSchema } from "../../shared/classroom-poster";
import { escapeXml } from "./geography";
import { everydayAlphabet, socialStudiesAlphabet, vocabularyIcon } from "./poster-vocabulary";

const small = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
export function numberWord(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 100) throw new Error("Number charts support integers from 0 to 100.");
  return n < 20 ? small[n] : n === 100 ? "One hundred" : tens[Math.floor(n / 10)] + (n % 10 ? "-" + small[n % 10].toLowerCase() : "");
}
function wrap(text: string, max = 26) {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    if (!lines.length || (lines.at(-1)!.length + word.length + 1 > max)) lines.push(word);
    else lines[lines.length - 1] += " " + word;
  }
  return lines;
}
export type PosterArtwork = {pictures?: Record<string, string>; background?: string; photographic?: boolean};
export function buildClassroomPoster(raw: unknown, variation = 0, shaded = false, artwork: PosterArtwork = {}) {
  const spec = classroomPosterSchema.parse(raw);
  if (spec.start > spec.end) throw new Error("Use an ascending number range, such as 1 to 20.");
  const numbers = spec.topic === "numbers", social = spec.topic === "social-studies";
  const entries = numbers ? Array.from({length: spec.end - spec.start + 1}, (_, i) => ({
    letter: String(spec.start + i), word: numberWord(spec.start + i), meaning: "", icon: "",
  })) : social ? socialStudiesAlphabet : everydayAlphabet;
  const columns = numbers && entries.length > 40 ? 10 : 5;
  const width = 1200, gap = 16, left = 38, cellWidth = (width - 2 * left - gap * (columns - 1)) / columns;
  const cellHeight = numbers ? 112 : social ? 245 : 192;
  const height = 190 + Math.ceil(entries.length / columns) * (cellHeight + gap) + 85;
  const title = numbers ? `Numbers ${spec.start} to ${spec.end}` : social ? "Alphabet of Social Studies" : "The English Alphabet";
  const palette = ["#eff6ff", "#f0fdf4", "#fff7ed", "#fdf2f8", "#f5f3ff"];
  const ink = ["#1d4ed8", "#15803d", "#c2410c", "#be185d", "#6d28d9"];
  const labels = entries.map(e => numbers ? e.letter : (spec.letterCase === "lower" ? e.letter.toLowerCase() : e.letter) + (spec.letterCase === "both" ? e.letter.toLowerCase() : ""));
  const body = entries.map((entry, i) => {
    const x = left + i % columns * (cellWidth + gap), y = 175 + Math.floor(i / columns) * (cellHeight + gap);
    const color = ink[(i + variation) % ink.length];
    const photo = artwork.pictures?.[entry.letter];
    const picture = numbers ? "" : photo
      ? `<image x="${(cellWidth - 106) / 2}" y="49" width="106" height="106" href="data:image/png;base64,${photo}" preserveAspectRatio="xMidYMid meet"/>`
      : `<g transform="translate(${(cellWidth - 92) / 2} 51)">${vocabularyIcon(entry as typeof everydayAlphabet[number], color)}</g>`;
    const maxWordSize = numbers && columns === 10 ? 11 : entry.word.length > 11 ? 18 : 23;
    // Size for the available cell first, including the full supported 0–100
    // range. Conservative glyph width leaves room around long hyphenated names.
    const wordSize = Math.min(maxWordSize, (cellWidth - 24) / (Math.max(1, entry.word.length) * 0.7));
    const meaning = social && entry.meaning ? wrap(entry.meaning).map((line, j) =>
      `<text x="${cellWidth / 2}" y="${193 + j * 18}" text-anchor="middle" font-size="14" fill="#475569">${escapeXml(line)}</text>`).join("") : "";
    return `<g transform="translate(${x} ${y})" data-entry="${escapeXml(entry.letter)}">
      <rect width="${cellWidth}" height="${cellHeight}" rx="16" fill="${shaded ? "url(#paper)" : palette[(i + variation) % palette.length]}" fill-opacity="${artwork.background ? ".92" : "1"}" stroke="#cbd5e1"/>
      <text x="${numbers ? cellWidth / 2 : 15}" y="${numbers ? 59 : 36}" ${numbers ? 'text-anchor="middle"' : ""} font-size="${numbers ? 44 : 30}" font-weight="700" fill="${color}">${escapeXml(labels[i])}</text>
      ${picture}<text x="${cellWidth / 2}" y="${numbers ? 88 : 173}" text-anchor="middle" font-size="${wordSize}" font-weight="600" fill="#0f172a">${escapeXml(entry.word)}</text>${meaning}</g>`;
  }).join("");
  const subtitle = social ? "Grade 4 starter vocabulary · Pictures represent ideas" : numbers ? "Read each number in order" : "Read the letter, say the word";
  const source = artwork.photographic
    ? "Software-set labels and order. Individually generated pictures are assigned to their requested entries, not certified by a dictionary or a second model; review them before teaching."
    : social
    ? "BrightBoard editorial starter vocabulary with explicit term-to-symbol associations; not an official national curriculum or factual map."
    : numbers ? "Inclusive integers and English number names computed locally." : "English A–Z with fixed, reviewed word-to-symbol associations.";
  const footer = artwork.photographic ? "Words and order set by software · Review generated pictures and local curriculum before teaching"
    : social ? "Teacher review: align terms with your local curriculum. Symbols are not photographs or country boundaries." : "Names, order and lettering rendered by software · Illustrations are learning symbols";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="paper" x2="0.2" y2="1"><stop stop-color="#ffffff"/><stop offset="1" stop-color="${palette[variation % palette.length]}"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="#f8fafc"/>${artwork.background ? `<image href="data:image/png;base64,${artwork.background}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice"/><rect width="${width}" height="137" fill="#fff" fill-opacity=".95"/><rect y="${height - 76}" width="${width}" height="76" fill="#fff" fill-opacity=".95"/>` : ""}<g font-family="DejaVu Sans, sans-serif"><text x="600" y="70" text-anchor="middle" font-size="43" font-weight="700" fill="#0f172a">${escapeXml(title)}</text>
    <text x="600" y="112" text-anchor="middle" font-size="21" fill="#475569">${escapeXml(subtitle)}</text>${body}
    <text x="600" y="${height - 45}" text-anchor="middle" font-size="15" fill="#475569">BrightBoard · ${escapeXml(footer)}</text></g></svg>`;
  return {spec, title, subtitle, entries: entries.map(e => ({letter: e.letter, word: e.word, meaning: e.meaning})), labels, source, svg, width, height};
}
export async function renderClassroomPoster(raw: unknown, variation = 0, options: {quality?: string; style?: string; maxEdge?: number; artwork?: PosterArtwork} = {}) {
  const resource = buildClassroomPoster(raw, variation, false, options.artwork);
  const edge = options.maxEdge ?? (options.quality === "4k" ? 3840 : options.quality === "hd" ? 2160 : Math.max(resource.width, resource.height));
  const png = await sharp(Buffer.from(resource.svg), {limitInputPixels: 20_000_000}).resize({width: edge, height: edge, fit: "inside"}).png().toBuffer();
  return {kind: "poster" as const, title: resource.title, lines: resource.entries.map(e => `${e.letter}: ${e.word}`),
    source: resource.source, spec: resource.spec, entries: resource.entries, computedAnswer: undefined,
    image: `data:image/png;base64,${png.toString("base64")}`};
}
