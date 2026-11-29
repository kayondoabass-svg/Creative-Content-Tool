import sharp from "sharp";
import { createHash } from "node:crypto";
import { CATALOG_LIMITS } from "../shared/managed-flashcards";
import { CatalogFailure } from "./catalog-store";
export async function normalizeCatalogImage(input: Buffer, claimedMime: string) {
  if (!input.length || input.length > CATALOG_LIMITS.fileBytes) throw new CatalogFailure(413, "Each image must be at most 8 MB.");
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(claimedMime)) throw new CatalogFailure(400, "Choose a PNG, JPEG, WebP or GIF image.");
  // Reject SVG/PDF/other containers before even asking a native decoder to
  // inspect metadata. Extensions and the browser's MIME are not evidence.
  const magic = input.subarray(0, 12);
  const sniffed = magic.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) ? "image/png"
    : magic.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) ? "image/jpeg"
      : /^GIF8[79]a/.test(magic.toString("ascii")) ? "image/gif"
        : magic.subarray(0, 4).toString("ascii") === "RIFF" && magic.subarray(8, 12).toString("ascii") === "WEBP" ? "image/webp" : "";
  if (sniffed !== claimedMime) throw new CatalogFailure(400, "Image type does not match its content. Use PNG, JPEG, WebP or GIF.");
  try {
    const source = sharp(input, { animated: true, limitInputPixels: CATALOG_LIMITS.pixels, failOn: "warning" });
    const metadata = await source.metadata();
    const actualMime: Record<string, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };
    if (!metadata.format || actualMime[metadata.format] !== claimedMime) throw new Error("Image type does not match its content.");
    const frames = metadata.pages || 1;
    if (frames > CATALOG_LIMITS.frames || !metadata.width || !metadata.height || metadata.width > 8000 || (metadata.pageHeight || metadata.height) > 8000) throw new Error("Image dimensions or animation frame count exceeds the limit.");
    const animated = frames > 1;
    // Fresh encodes intentionally strip EXIF (including GPS), comments and ICC.
    const image = animated
      ? await source.resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: true }).webp({ quality: 82, effort: 2 }).toBuffer()
      : await source.rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 7 }).toBuffer();
    const poster = await sharp(input, { page: 0, pages: 1, limitInputPixels: CATALOG_LIMITS.pixels }).rotate()
      .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 7 }).toBuffer();
    if (image.length > CATALOG_LIMITS.fileBytes || poster.length > CATALOG_LIMITS.fileBytes || image.length + poster.length > 10 * 1024 * 1024) throw new Error("Normalized image/poster exceeds the storage request limit. Resize the original and retry.");
    return { id: createHash("sha256").update(image).digest("hex"), image, poster, animated, mime: animated ? "image/webp" : "image/png" };
  } catch (e: any) { throw new CatalogFailure(400, e instanceof CatalogFailure ? e.message : `This image could not be safely processed. ${/limit|dimensions|type|8 MB/.test(e.message) ? e.message : "It may be damaged or too large."}`); }
}
