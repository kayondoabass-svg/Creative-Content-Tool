import { PDFDocument, rgb } from "pdf-lib";
import sharp from "sharp";
import type { FlashcardSet } from "../shared/managed-flashcards";
import { CatalogFailure } from "./catalog-store";
const escape = (s: string) => s.replace(/[<>&"']/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]!));
export async function catalogPdf(set: FlashcardSet, options: { layout: 1 | 2 | 4; orientation: "portrait" | "landscape"; style: "cartoon" | "photo" }, image: (url: string) => Promise<Buffer>) {
  if (!set.cards.length) throw new CatalogFailure(400, "This set has no cards.");
  const pdf = await PDFDocument.create();
  const width = options.orientation === "landscape" ? 841.89 : 595.28, height = options.orientation === "landscape" ? 595.28 : 841.89;
  const columns = options.layout === 4 || (options.layout === 2 && width > height) ? 2 : 1;
  const rows = options.layout / columns, margin = 24, gap = 14;
  const cw = (width - margin * 2 - gap * (columns - 1)) / columns, ch = (height - margin * 2 - gap * (rows - 1)) / rows;
  let totalBytes = 0;
  for (let start = 0; start < set.cards.length; start += options.layout) {
    const page = pdf.addPage([width, height]);
    for (const [i, card] of set.cards.slice(start, start + options.layout).entries()) {
      const variant = card.variants[options.style];
      if (!variant) throw new CatalogFailure(400, `“${card.label}” has no ${options.style} image. Choose another style or upload this variant.`);
      const x = margin + (i % columns) * (cw + gap), y = height - margin - (Math.floor(i / columns) + 1) * ch - Math.floor(i / columns) * gap;
      page.drawRectangle({ x, y, width: cw, height: ch, color: rgb(.95, .97, 1), borderColor: rgb(.72, .8, .9), borderWidth: 1 });
      const original = await image(variant.posterUrl);
      const normalized = await sharp(original, { limitInputPixels: 32_000_000, pages: 1 }).resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: true }).png().toBuffer();
      totalBytes += normalized.length;
      if (totalBytes > 40 * 1024 * 1024) throw new CatalogFailure(413, "This PDF is too large. Use smaller images or split the set.");
      const embedded = await pdf.embedPng(normalized), space = { w: cw - 20, h: ch - 90 };
      const factor = Math.min(space.w / embedded.width, space.h / embedded.height);
      page.drawImage(embedded, { x: x + (cw - embedded.width * factor) / 2, y: y + 74 + (space.h - embedded.height * factor) / 2, width: embedded.width * factor, height: embedded.height * factor });
      const lines = card.label.match(/.{1,25}(?:\s|$)|.{1,25}/gu)?.map(s => s.trim()).slice(0, 4) || [card.label];
      const label = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="230"><rect width="100%" height="100%" fill="#1769c2"/><g font-family="sans-serif" font-size="44" font-weight="bold" text-anchor="middle" fill="white">${lines.map((s, n) => `<text x="500" y="${52 + n * 51}">${escape(s)}</text>`).join("")}</g></svg>`)).png().toBuffer();
      const text = await pdf.embedPng(label);
      page.drawImage(text, { x, y, width: cw, height: 66 });
    }
  }
  return Buffer.from(await pdf.save());
}
