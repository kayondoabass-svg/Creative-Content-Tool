import { z } from "zod";
import sharp from "sharp";
import { escapeXml } from "./geography";
import { classroomPosterFromPrompt } from "../../shared/classroom-poster";

export const sequenceSchema = z.object({
  kind: z.literal("sequence"),
  sequence: z.enum(["weekdays", "months"]),
  layout: z.enum(["wheel", "list"]).default("list"),
  weekStartsOn: z.union([z.literal(0), z.literal(1)]).default(1),
  locale: z.string().max(35).default("en-US"),
}).strict();

/** Calendar vocabulary is rendered as text, never requested as painted lettering. */
export function sequenceSpecFromPrompt(prompt: string) {
  const days = /\b(?:days?\s+of\s+(?:the\s+)?week|seven\s+days|7\s+days|weekly\s+(?:wheel|chart)|(?:image|poster|chart|wheel)\s+(?:about|of|for|showing)\s+(?:the\s+)?days)\b/i.test(prompt);
  const months = /\b(?:months?\s+of\s+(?:the\s+)?year|names?\s+of\s+(?:the\s+)?months|(?:image|poster|chart|wheel)\s+(?:about|of|for|showing)\s+(?:the\s+)?months)\b/i.test(prompt);
  if (!days && !months) return null;
  if (days && months) throw new Error("Create days of the week and months of the year as separate resources so neither list is omitted.");
  // Do not silently turn an explicit working-week/weekend subset into seven days.
  if (/\b(?:weekends?\s+only|working\s+days|business\s+days|weekdays\s+only)\b/i.test(prompt))
    throw new Error("This renderer supports the full seven-day week. Specify 'days of the week' for a complete classroom chart.");
  const languages: Array<[RegExp, string]> = [
    [/\bVietnamese\b/i, "vi-VN"], [/\bFrench\b/i, "fr-FR"], [/\bSpanish\b/i, "es-ES"],
    [/\bGerman\b/i, "de-DE"], [/\bSwahili\b/i, "sw-KE"], [/\bChinese\b/i, "zh-CN"],
    [/\bJapanese\b/i, "ja-JP"], [/\bPortuguese\b/i, "pt-PT"], [/\bArabic\b/i, "ar"],
  ];
  const locale = languages.find(([pattern]) => pattern.test(prompt))?.[1] ?? "en-US";
  return sequenceSchema.parse({
    kind: "sequence", sequence: days ? "weekdays" : "months",
    layout: /\b(?:wheel|circle|circular|clock)\b/i.test(prompt) ? "wheel" : "list",
    weekStartsOn: /\b(?:start(?:s|ing)?|begin(?:s|ning)?)\s+(?:on|with|from)?\s*Sunday\b/i.test(prompt) ? 0 : 1,
    locale,
  });
}

export function buildCalendarSequence(raw: unknown, variation = 0, background?: string) {
  const spec = sequenceSchema.parse(raw);
  const days = spec.sequence === "weekdays";
  const count = days ? 7 : 12;
  const formatter = new Intl.DateTimeFormat(spec.locale, { [days ? "weekday" : "month"]: "long", timeZone: "UTC" });
  const labels = Array.from({ length: count }, (_, i) => formatter.format(days
    ? new Date(Date.UTC(2024, 0, 7 + (i + spec.weekStartsOn) % 7))
    : new Date(Date.UTC(2024, i, 1))));
  const title = days ? "Days of the Week" : "Months of the Year";
  const palette = ["#dbeafe", "#ccfbf1", "#fef3c7", "#fce7f3", "#e0e7ff", "#dcfce7", "#ffedd5"];
  let body: string;
  if (spec.layout === "wheel") {
    const radius = days ? 300 : 350;
    body = `<circle cx="500" cy="530" r="${radius}" fill="none" stroke="#cbd5e1" stroke-width="10"/>`;
    body += labels.map((label, i) => {
      const a = -Math.PI / 2 + 2 * Math.PI * i / count;
      const x = 500 + radius * Math.cos(a), y = 530 + radius * Math.sin(a);
      const width = days ? 238 : 166, height = days ? 82 : 65;
      return `<g><rect x="${x - width / 2}" y="${y - height / 2}" width="${width}" height="${height}" rx="18" fill="${palette[(i + variation) % palette.length]}" stroke="#94a3b8"/>
        <text x="${x}" y="${y - 7}" text-anchor="middle" font-size="15" fill="#475569">${i + 1}</text>
        <text x="${x}" y="${y + 23}" text-anchor="middle" font-size="${days ? 28 : 22}" font-weight="700">${escapeXml(label)}</text></g>`;
    }).join("");
    body += `<circle cx="500" cy="530" r="102" fill="#1d4ed8"/><text x="500" y="527" text-anchor="middle" fill="white" font-size="42" font-weight="700">${count}</text><text x="500" y="563" text-anchor="middle" fill="white" font-size="24">${days ? "days" : "months"}</text>`;
  } else {
    body = labels.map((label, i) => {
      const columns = days ? 1 : 3, width = days ? 780 : 290;
      const x = days ? 110 : 45 + i % 3 * 310, y = 170 + Math.floor(i / columns) * (days ? 104 : 185);
      return `<g><rect x="${x}" y="${y}" width="${width}" height="${days ? 84 : 140}" rx="18" fill="${palette[(i + variation) % palette.length]}"/><text x="${x + width / 2}" y="${y + (days ? 53 : 82)}" text-anchor="middle" font-size="${days ? 32 : 25}" font-weight="700">${escapeXml(label)}</text></g>`;
    }).join("");
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000"><rect width="1000" height="1000" rx="28" fill="#f8fafc"/>${background ? `<image href="data:image/png;base64,${background}" width="1000" height="1000" preserveAspectRatio="xMidYMid slice"/><rect width="1000" height="1000" fill="white" fill-opacity=".3"/><rect y="30" width="1000" height="85" fill="white" fill-opacity=".95"/><rect y="938" width="1000" height="62" fill="white" fill-opacity=".95"/>` : ""}<g font-family="DejaVu Sans, sans-serif" fill="#0f172a"><text x="500" y="90" text-anchor="middle" font-size="42" font-weight="700">${title}</text>${body}<text x="500" y="970" text-anchor="middle" font-size="17" fill="#475569">BrightBoard · ${spec.layout === "wheel" ? "Read clockwise from 1" : "In calendar order"} · ${escapeXml(spec.locale)}</text></g></svg>`;
  return { spec, title, labels, svg, source: "Full calendar names from the installed Intl/CLDR locale data; ordered and typeset by software, not painted by an image model." };
}

export async function renderCalendarSequence(raw: unknown, variation = 0, options: {quality?: string; maxEdge?: number; background?: string} = {}) {
  const resource = buildCalendarSequence(raw, variation, options.background);
  const edge = options.maxEdge ?? (options.quality === "4k" ? 3840 : options.quality === "hd" ? 2160 : 1000);
  const png = await sharp(Buffer.from(resource.svg), { limitInputPixels: 2_000_000 }).resize(edge, edge).png().toBuffer();
  return { kind: "sequence" as const, spec: resource.spec, title: resource.title, lines: resource.labels, source: resource.source,
    image: `data:image/png;base64,${png.toString("base64")}` };
}

export function requiresPrecisionImage(prompt: string) {
  const countryMap = /\bmaps?\b/i.test(prompt) && !/\b(?:mind|concept)\s+maps?\b/i.test(prompt);
  return !!classroomPosterFromPrompt(prompt) || !!sequenceSpecFromPrompt(prompt) || countryMap ||
    /\b(calendars?|multiplication|addition|subtraction|division|arithmetic|maths?|fractions?|times tables?)\b/i.test(prompt) ||
    /\d\s*[+×÷*/−-]\s*\d/.test(prompt);
}

export function needsPrecisionImage(prompt: string) {
  return requiresPrecisionImage(prompt) || /\b(label(?:led|ed)?|caption)\b/i.test(prompt);
}

/** A slide's object illustration is not a request to replace it with a full A–Z chart. */
export function needsPrecisionIllustration(prompt: string) {
  if (/\b(?:alphabet|abc|letters?)\b/i.test(prompt) &&
      !/\b(?:chart|poster|wheel|complete|full|a\s*(?:-|–|to)\s*z)\b/i.test(prompt)) return false;
  return needsPrecisionImage(prompt);
}
