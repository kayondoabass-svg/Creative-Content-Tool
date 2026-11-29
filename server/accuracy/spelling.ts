import fs from "node:fs";
import path from "node:path";
// @ts-ignore nspell uses Hunspell dictionaries, loaded lazily once per process.
import nspell from "nspell";
let checker: any;
function dictionary() {
  return checker ||= nspell(fs.readFileSync(path.resolve("server/accuracy/data/en.aff")), fs.readFileSync(path.resolve("server/accuracy/data/en.dic")));
}
export function checkSpelling(texts: string[], locale: string, allowed: string[] = []) {
  if (!/^en(?:-|$)/i.test(locale)) return { supported: false, locale, warnings: ["Local dictionary checking is currently available for US English only. Other languages are preserved, not auto-corrected."], words: [] };
  if (!/^en(?:-US)?$/i.test(locale)) return { supported: false, locale, warnings: ["The installed dictionary is US English; regional spellings have not been marked as errors."], words: [] };
  const exceptions = new Set(allowed.map(s => s.normalize("NFC").toLocaleLowerCase("en-US")));
  const words = new Set<string>();
  const spell = dictionary();
  for (const block of texts) {
    for (const token of block.normalize("NFC").match(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu) || []) {
      if (words.size >= 30) break;
      if (token.length < 2 || token.length > 60 || exceptions.has(token.toLowerCase())) continue;
      // Non-Latin names and accented terms must never be mangled by an English dictionary.
      if (!/^[A-Za-z'’]+$/.test(token)) continue;
      if (!spell.correct(token.replace(/’/g, "'"))) words.add(token);
    }
  }
  return { supported: true, locale: "en-US", words: [...words], warnings: words.size ? ["Dictionary suggestions are review warnings, not proof of an error. Names, subject terms and valid variants may be absent. No text was automatically changed."] : [] };
}
