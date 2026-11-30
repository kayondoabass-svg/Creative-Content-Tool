import { z } from "zod";

export const classroomPosterSchema = z.object({
  kind: z.literal("poster"),
  topic: z.enum(["numbers", "alphabet", "social-studies"]),
  start: z.number().int().min(0).max(100).default(1),
  end: z.number().int().min(0).max(100).default(20),
  letterCase: z.enum(["both", "upper", "lower"]).default("both"),
  language: z.literal("en").default("en"),
  firstLetter: z.string().regex(/^[A-Z]$/).default("A"),
  lastLetter: z.string().regex(/^[A-Z]$/).default("Z"),
  includePhonics: z.boolean().default(false),
  countObjects: z.boolean().default(false),
  countUnit: z.enum(["Apple","Ball","Cat","Dog","Egg","Fish","Leaf","Orange","Pencil","Tree"]).default("Apple"),
}).strict();
export type ClassroomPosterSpec = z.infer<typeof classroomPosterSchema>;

/** Classroom ranges are not arithmetic expressions. Do not infer intent from '-' alone. */
export function classroomPosterFromPrompt(prompt: string, context = ""): ClassroomPosterSpec | null {
  const alphabet = /\balphabet\b|\babc(?:s)?\b|\ba\s*(?:[-–—]|\bto\b|\bthrough\b)\s*z\b|\bletters?\s+[a-z]\s*(?:[-–—]|\bto\b)\s*[a-z]\b/i.test(prompt);
  const numbers = /\b(?:numbers?|numerals?|counting)\b/i.test(prompt) && !/\b(?:subtract|minus|calculate|evaluate|solve|what is)\b/i.test(prompt);
  if (!alphabet && !numbers) return null;
  if (alphabet && numbers) throw new Error("Please create the alphabet and number chart as separate resources so both remain complete.");
  // Do not turn an incidental number mentioned in a story/scene into a chart.
  if (!alphabet && !/\b(?:chart|poster|image|picture|display|board|from|between|through|to)\b|\d\s*[-–—]\s*\d/i.test(prompt)) return null;
  // “Using photographs” and “in photorealistic style” are not language choices.
  const language = prompt.match(/\blanguage\s*[:=]\s*([a-z-]+)\b/i) ?? prompt.match(/\b(?:in|using)\s+(?:the\s+)?([a-z-]+)\s+language\b/i);
  const unsupportedLanguage = /\b(?:French|Spanish|German|Arabic|Swahili|Kiswahili|Luganda|Lusoga|Runyankole|Acholi|Zulu|Yoruba|Igbo|Amharic|Somali|Bengali|Tamil|Urdu|Persian|Indonesian|Vietnamese|Chinese|Japanese|Portuguese|Hindi|Russian|Korean|Cyrillic|Greek|Hebrew|Thai|Italian|Dutch|Turkish)\b/i.test(prompt);
   if (unsupportedLanguage || (/(?=[^\x00-\x7F])\p{L}/u.test(prompt) && !/\bEnglish\b/i.test(prompt)) || (language && !/^(?:english|en|en-us|en-gb)$/i.test(language[1])))
    throw new Error("These checked vocabulary posters currently support English only. Choose English, or use an explicit image edit without claiming its lettering is checked.");
  const subject = /\bsocial[\s-]+studies\b/i.test(`${prompt} ${context}`);
  const otherSubject = context.match(/\bSubject area:\s*([^.\n]+)/i)?.[1];
  if (alphabet && !subject && ((otherSubject && !/^(?:english(?:\s+language(?:\s+arts)?)?|language(?:\s+arts)?|literacy|reading|general)$/i.test(otherSubject.trim())) || /\b(?:alphabet|abc)(?:\s+(?:chart|poster|board|image|cards))?\s+(?:of|for|about)\s+(?!the\b|children\b|kids\b|kindergarten\b|nursery\b|preschool\b|grade\b|class\b|primary\b|young\b|english\b|reading\b|language\b|literacy\b)([a-z]+)/i.test(prompt)))
    throw new Error("This checked alphabet supports everyday English words or Social Studies. Please choose one; another subject needs a reviewed word list.");
  const lower = /\b(?:lowercase|lower.case|small letters)\b/i.test(prompt), upper = /\b(?:uppercase|upper.case|capital letters)\b/i.test(prompt);
  const letterCase = lower && !upper ? "lower" : upper && !lower ? "upper" : "both";
  if (alphabet) {
    const subset = prompt.match(/\b([a-z])\s*(?:[-–—]|\bto\b|\bthrough\b)\s*([a-z])\b/i);
    if (/\b(?:omit|exclude|without|missing|only\s+letters)\b/i.test(prompt) && !subset)
      throw new Error("Specify a consecutive letter range, such as letters A to D.");
    const firstLetter = subset?.[1].toUpperCase() ?? "A", lastLetter = subset?.[2].toUpperCase() ?? "Z";
    if (firstLetter > lastLetter) throw new Error("Use an ascending letter range, such as A to D.");
    return classroomPosterSchema.parse({kind: "poster", topic: subject ? "social-studies" : "alphabet", letterCase,
      firstLetter, lastLetter, includePhonics: /\b(?:phonic|phonics|phonetic|sounds?)\b/i.test(prompt)});
  }
  if (/(?:^|\s)(?:from\s+|between\s+)?-\d|\d\s*[./]\s*\d/.test(prompt))
    throw new Error("This chart supports whole numbers from 0 to 100, not negative numbers, decimals or fractions.");
  const ranges = Array.from(prompt.matchAll(/\b(?:from|between)?\s*(\d{1,4})\s*(?:[-–—]|\bto\b|\bthrough\b|\band\b)\s*(\d{1,4})\b/gi));
  if (ranges.length > 1) throw new Error("Please use one inclusive number range per chart.");
  const range = ranges[0];
  if (!range) throw new Error("Which numbers should the chart show? Include a range such as 'numbers from 1 to 20' (supported: 0 to 100).");
  if (/\b(?:backwards|descending|skip|even|odd|every\s+(?:second|third|\d)|multiples|count\s+by)\b/i.test(prompt))
    throw new Error("This chart currently lists every integer in ascending order. Use 'numbers from 1 to 20'; special counting patterns need a separate specification.");
  if (Number(range[1]) > Number(range[2])) throw new Error("Use an ascending number range, such as 1 to 20.");
  if (Number(range[1]) > 100 || Number(range[2]) > 100) throw new Error("This chart supports whole-number ranges from 0 to 100.");
  const countUnit = (["Apple","Ball","Cat","Dog","Egg","Fish","Leaf","Orange","Pencil","Tree"] as const)
    .find(unit => new RegExp(unit === "Leaf" ? "\\b(?:leaf|leaves)\\b" : `\\b${unit}s?\\b`, "i").test(prompt));
  return classroomPosterSchema.parse({kind: "poster", topic: "numbers", start: Number(range[1]), end: Number(range[2]),
    countObjects: !!countUnit || /\b(?:counting|count\s+(?:the\s+)?objects|objects)\b/i.test(prompt), countUnit});
}

export const CLASSROOM_POSTER_NOTICE = "Chart letters, number names and order are set by software. Real-life generates photo-style artwork, including a separate picture for each alphabet entry; 3D generates dimensional artwork. Review generated pictures before teaching: they are not certified by the dictionary. HD/4K applies to the completed chart download. Explicit reference edits are not certified.";
