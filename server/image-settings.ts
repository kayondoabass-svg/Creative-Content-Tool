import type {ImageOptions, PresentationOptions} from "../shared/schema";
import type {ImageGenerationSettings} from "./geminiImageService";

/** Software renderers own panel sizing; callers retain the selected quality.
 * A four-panel canvas has two panels per edge, not two successive downgrades.
 */
export function softwareImageEdge(options: Pick<ImageOptions, "quality" | "layout">): number | undefined {
  const edge = options.quality === "4k" ? 3840 : options.quality === "hd" ? 2160 : undefined;
  return edge && options.layout === "grid" ? edge / 2 : edge;
}

export function imageProviderSettings(options: ImageOptions): ImageGenerationSettings {
  // A 4K four-panel canvas uses four native 2K panels, not four 4K panels.
  const imageSize = options.quality === "4k" ? options.layout === "grid" ? "2K" : "4K"
    : options.quality === "hd" ? "2K" : options.style === "reallife" || options.quality === "3d" ? "1K" : undefined;
  return {...(imageSize ? {imageSize} : {}), ...(options.layout === "grid" ? {aspectRatio: "1:1" as const} : {})};
}

export function requireImageQualityAccess(options: ImageOptions | undefined, isPremium: boolean) {
  if (!isPremium && options?.quality && ["3d", "hd", "4k"].includes(options.quality)) {
    throw new Error("Your account does not currently have access to this image quality. Check your Premium subscription or explicitly choose 2D; the selected quality was not downgraded.");
  }
}

export function presentationImageOptions(options?: PresentationOptions): ImageOptions {
  const noArtwork = options?.style === "textOnly" || options?.layout === "infographic";
  return {
    style: noArtwork ? "animation" : options?.imageStyle ?? "animation",
    quality: noArtwork && options?.imageQuality === "3d" ? "2d" : options?.imageQuality ?? "hd",
  };
}

export function worksheetImageOptions(includeImages: boolean, originalRequest: string): ImageOptions {
  return {style: includeImages && /\b(?:real[\s-]?life|photographs?|photorealistic|realistic\s+(?:photos?|images?))\b/i.test(originalRequest) ? "reallife" : "animation"};
}
