import { jsPDF } from "jspdf";
import { catalogImage } from "@shared/managed-flashcards";
import type { FlashcardSnapshot } from "@shared/managed-flashcards";

type EmbeddedPng = { data: string; width: number; height: number };
const imageDataPattern = /^data:image\/(?:png|jpeg|webp|gif);base64,/i;
const imageMimePattern = /^image\/(?:png|jpeg|webp|gif)$/i;

async function safePosterData(source?: string): Promise<string | null> {
  if (!source) return null;
  if (imageDataPattern.test(source)) return source;
  if (/^https?:\/\//i.test(source)) throw new Error("Shared PDF export does not fetch remote artwork. Embed the poster in the snapshot first.");
  if (!catalogImage.safeParse(source).success) return null;
  const url = new URL(source, window.location.origin);
  if (url.origin !== window.location.origin) throw new Error("Only same-origin, allowlisted BrightBoard artwork can be added to a shared PDF.");
  const response = await fetch(url.href, { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new Error("An allowlisted poster could not be loaded for this PDF.");
  const blob = await response.blob();
  if (!imageMimePattern.test(blob.type) || blob.size > 12 * 1024 * 1024) {
    throw new Error("This poster is not a supported raster image or exceeds the PDF image limit.");
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("An allowlisted poster could not be read for this PDF."));
    reader.onabort = () => reject(new Error("Reading the poster was cancelled."));
    reader.readAsDataURL(blob);
  });
}

async function decodePoster(source?: string): Promise<EmbeddedPng | null> {
  const dataUrl = await safePosterData(source);
  if (!dataUrl) return null;
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas is unavailable.");
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve({ data: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height });
      } catch { reject(new Error("An embedded card poster could not be prepared for the PDF.")); }
    };
    image.onerror = () => reject(new Error("An embedded card poster could not be decoded. No PDF was downloaded."));
    image.src = dataUrl;
  });
}

function wrapCanvasText(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const lines: string[] = [];
  let line = "";
  for (const glyph of Array.from(text)) {
    if (glyph === "\n") { lines.push(line); line = ""; continue; }
    const candidate = line + glyph;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line.trimEnd());
      line = glyph === " " ? "" : glyph;
    } else line = candidate;
  }
  if (line || !lines.length) lines.push(line.trimEnd());
  return lines;
}

function rasterizeText(text: string, widthPt: number, heightPt: number, baseFontPt: number, color: string, bold = true) {
  const scale = 3;
  const widthPx = Math.max(1, Math.ceil(widthPt * scale));
  const maxHeightPx = Math.max(1, Math.ceil(heightPt * scale));
  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas text rendering is unavailable for this PDF.");
  let fontPt = baseFontPt;
  let lines: string[] = [];
  let linePx = 0;
  for (; fontPt >= 7; fontPt -= 0.5) {
    const fontPx = fontPt * scale;
    context.font = `${bold ? "700" : "400"} ${fontPx}px system-ui, "Noto Sans", sans-serif`;
    lines = wrapCanvasText(context, text, widthPx - scale * 2);
    linePx = fontPx * 1.2;
    if (lines.length * linePx <= maxHeightPx) break;
  }
  const fontPx = fontPt * scale;
  context.font = `${bold ? "700" : "400"} ${fontPx}px system-ui, "Noto Sans", sans-serif`;
  lines = wrapCanvasText(context, text, widthPx - scale * 2);
  linePx = fontPx * 1.2;
  canvas.height = Math.min(maxHeightPx, Math.max(1, Math.ceil(lines.length * linePx)));
  context.font = `${bold ? "700" : "400"} ${fontPx}px system-ui, "Noto Sans", sans-serif`;
  context.fillStyle = color;
  context.textBaseline = "top";
  lines.forEach((line, index) => context.fillText(line, scale, index * linePx, widthPx - scale * 2));
  return { data: canvas.toDataURL("image/png"), widthPt, heightPt: canvas.height / scale };
}

export async function downloadFlashcardPdf(snapshot: FlashcardSnapshot) {
  const orientation = snapshot.orientation;
  const pdf = new jsPDF({ orientation, unit: "pt", format: "a4", compress: true });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 28, header = 50, footer = 24, gap = 16;
  const columns = snapshot.layout === 1 ? 1 : snapshot.layout === 2 && orientation === "portrait" ? 1 : 2;
  const rows = Math.ceil(snapshot.layout / columns);
  const cellWidth = (pageWidth - margin * 2 - gap * (columns - 1)) / columns;
  const cellHeight = (pageHeight - header - footer - gap * (rows - 1)) / rows;
  const posters: Array<EmbeddedPng | null> = [];
  let embeddedBytes = 0;
  for (const word of snapshot.words) {
    const source = word.posterUrl || word.imageUrl;
    const poster = await decodePoster(source);
    if (poster) embeddedBytes += new Blob([poster.data]).size;
    if (embeddedBytes > 16 * 1024 * 1024) throw new Error("Embedded flashcard artwork exceeds the 16 MB snapshot limit. Reduce the number or size of images.");
    posters.push(poster);
  }
  const title = snapshot.setName.trim() || "Flashcards";
  const perPage = snapshot.layout;
  for (let index = 0; index < snapshot.words.length; index++) {
    const position = index % perPage;
    if (index > 0 && position === 0) pdf.addPage(orientation);
    if (position === 0) {
      const heading = rasterizeText(title, pageWidth - margin * 2, 25, 13, "#1c3e70");
      pdf.addImage(heading.data, "PNG", margin, 7, heading.widthPt, heading.heightPt);
      pdf.setDrawColor(196, 217, 240);
      pdf.line(margin, 39, pageWidth - margin, 39);
    }
    const col = position % columns;
    const row = Math.floor(position / columns);
    const x = margin + col * (cellWidth + gap);
    const y = header + row * (cellHeight + gap);
    pdf.setFillColor(245, 249, 253);
    pdf.setDrawColor(178, 204, 232);
    pdf.roundedRect(x, y, cellWidth, cellHeight, 8, 8, "FD");
    const labelHeight = Math.max(42, Math.min(58, cellHeight * 0.19));
    const imageX = x + 12, imageY = y + 12, imageW = cellWidth - 24, imageH = cellHeight - labelHeight - 24;
    const poster = posters[index];
    if (poster) {
      const scale = Math.min(imageW / poster.width, imageH / poster.height);
      const width = poster.width * scale, height = poster.height * scale;
      pdf.addImage(poster.data, "PNG", imageX + (imageW - width) / 2, imageY + (imageH - height) / 2, width, height);
    } else {
      pdf.setTextColor(96, 117, 140);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(10);
      pdf.text("Poster not embedded", x + cellWidth / 2, imageY + imageH / 2, { align: "center", maxWidth: imageW });
    }
    pdf.setDrawColor(206, 222, 239);
    pdf.line(x + 10, y + cellHeight - labelHeight, x + cellWidth - 10, y + cellHeight - labelHeight);
    const label = rasterizeText(snapshot.words[index].word, cellWidth - 24, labelHeight - 8, snapshot.layout === 1 ? 18 : 13, "#192d46");
    pdf.addImage(label.data, "PNG", x + (cellWidth - label.widthPt) / 2, y + cellHeight - labelHeight + (labelHeight - label.heightPt) / 2, label.widthPt, label.heightPt);
  }
  const filename = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "flashcards";
  pdf.save(`${filename}.pdf`);
}
