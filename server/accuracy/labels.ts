import sharp from "sharp";
import { escapeXml } from "./geography";
import type {ImageOptions} from "../../shared/schema";
import {softwareImageEdge} from "../image-settings";
export async function overlayCaption(base64: string, headline: string, caption: string, options: Pick<ImageOptions, "quality" | "layout"> = {}) {
  if (headline.length > 120 || caption.length > 500) throw new Error("Image labels exceed the supported length.");
  const text = `${headline}\n${caption}`;
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      if (word.length > 65) throw new Error("A label word is too long to render without clipping.");
      if ((line + " " + word).length > 65) { lines.push(line); line = ""; }
      line += (line ? " " : "") + word;
    }
    if (line) lines.push(line);
  }
  const original = Buffer.from(base64, "base64");
  const originalSize = await sharp(original, {limitInputPixels: 40_000_000}).metadata();
  const targetEdge = softwareImageEdge(options) ?? Math.max(originalSize.width!, originalSize.height!);
  const labelHeight = 50 + lines.length * 30;
  const artHeight = Math.round(1000 * originalSize.height! / originalSize.width!);
  if (!Number.isFinite(artHeight) || artHeight < 100 || artHeight > 6000) throw new Error("This artwork's aspect ratio cannot fit a readable caption safely.");
  const image = await sharp(original, {limitInputPixels: 40_000_000}).resize({width: Math.max(1, Math.round(1000 * targetEdge / Math.max(1000, artHeight + labelHeight))), withoutEnlargement: true}).png().toBuffer();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${artHeight + labelHeight}"><rect width="100%" height="100%" fill="white"/><image href="data:image/png;base64,${image.toString("base64")}" width="1000" height="${artHeight}"/><g font-family="DejaVu Sans, sans-serif" font-size="24" fill="#0f172a">${lines.map((line, i) => `<text x="25" y="${artHeight + 35 + i * 30}">${escapeXml(line)}</text>`).join("")}</g></svg>`;
  return (await sharp(Buffer.from(svg), {limitInputPixels: 40_000_000}).resize({width: targetEdge, height: targetEdge, fit: "inside"}).png().toBuffer()).toString("base64");
}
