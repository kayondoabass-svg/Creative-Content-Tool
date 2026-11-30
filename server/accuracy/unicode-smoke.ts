import assert from "node:assert/strict";
import {PDFDocument} from "pdf-lib";
import {checkedPdfText, embedUnicodeFont, PdfTextError} from "../unicode-pdf";

async function smoke() {
  const text = "École · Nguyễn · /æ/ · Ω";
  assert.equal(checkedPdfText(text), text);
  assert.throws(() => checkedPdfText("مرحبا"), PdfTextError);
  const pdf = await PDFDocument.create(), font = await embedUnicodeFont(pdf);
  pdf.addPage().drawText(text, {font, size: 16, x: 30, y: 700});
  assert((await pdf.save()).length > 500);
  console.log("PASS: Bundled Unicode PDF font embedding passed. Supported glyphs are not a guarantee of every script or layout.");
}
smoke().catch(() => {console.error("FAIL: Unicode PDF runtime or font asset is missing; do not restart the website."); process.exitCode = 1;});
