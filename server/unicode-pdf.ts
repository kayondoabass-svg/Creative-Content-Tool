import {readFileSync} from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import type {PDFDocument} from "pdf-lib";

let bytes: Buffer | undefined;
let face: any;
function fontBytes() { return bytes ||= readFileSync("server/accuracy/data/DejaVuSans.ttf"); }
export class PdfTextError extends Error {}
export function checkedPdfText(value: string, max = 999): string {
  if (!value) return "";
  if (typeof value !== "string") throw new PdfTextError("A report field must contain text.");
  const text = value.normalize("NFC");
  if (text.length > max) throw new PdfTextError(`A report field exceeds ${max} characters. Shorten it or use a larger template; no text was truncated.`);
  // Glyph coverage alone does not establish correct bidirectional layout.
  if (/[\u0590-\u08ff]/u.test(text)) throw new PdfTextError("This PDF layout has not been verified for right-to-left text. Use an RTL-capable export; your text was not substituted.");
  face ||= fontkit.create(fontBytes());
  for (const char of text) {
    if (char === "\n" || char === "\r" || char === "\t") continue;
    if (!face.hasGlyphForCodePoint(char.codePointAt(0)!))
      throw new PdfTextError(`This PDF font does not support U+${char.codePointAt(0)!.toString(16).toUpperCase()}. Choose another export or supported text; no characters were replaced.`);
  }
  return text;
}
export async function embedUnicodeFont(document: PDFDocument) {
  document.registerFontkit(fontkit);
  return document.embedFont(fontBytes(), {subset: true});
}
