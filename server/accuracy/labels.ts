import sharp from "sharp";
import { escapeXml } from "./geography";
export async function overlayCaption(base64: string, headline: string, caption: string) {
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
  const image = await sharp(Buffer.from(base64, "base64"), { limitInputPixels: 25_000_000 }).resize({ width: 1000, height: 800, fit: "inside" }).png().toBuffer();
  const metadata = await sharp(image).metadata();
  const height = metadata.height!;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${height + 50 + lines.length * 30}"><rect width="100%" height="100%" fill="white"/><image href="data:image/png;base64,${image.toString("base64")}" width="${metadata.width}" height="${height}"/><g font-family="DejaVu Sans, sans-serif" font-size="24" fill="#0f172a">${lines.map((line, i) => `<text x="25" y="${height + 35 + i * 30}">${escapeXml(line)}</text>`).join("")}</g></svg>`;
  return (await sharp(Buffer.from(svg)).png().toBuffer()).toString("base64");
}
