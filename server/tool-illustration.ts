import type {ImageOptions} from "../shared/schema";
import {generateGeminiImage} from "./geminiImageService";
import {generationDeadline} from "./generation-budget";
import {imageProviderSettings} from "./image-settings";
import {needsPrecisionIllustration} from "./accuracy/calendar-sequence";
import {verifyImageResult} from "./reference-input";
import sharp from "sharp";
import {withIllustrationSlot} from "./image-jobs";
import {CLASSROOM_THEME} from "../shared/lesson-quality";

export async function formatToolIllustration(image: string, options: ImageOptions) {
  const original = Buffer.from(image, "base64");
  const metadata = await sharp(original).metadata();
  if (!["png", "jpeg", "webp"].includes(metadata.format || "")) throw new Error("The illustration has an unsupported file encoding.");
  // A real 4K photo can be 32 MB as PNG. Save photographs efficiently at the
  // SAME pixel dimensions, rather than exhausting the VPS on a multi-slide deck.
  if (options.quality === "hd" || options.quality === "4k") {
    if (metadata.hasAlpha) return `data:image/${metadata.format};base64,${image}`;
    const jpeg = await sharp(original).jpeg({quality: 94, chromaSubsampling: "4:4:4"}).toBuffer();
    if (jpeg.length < original.length) return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  }
  return `data:image/${metadata.format};base64,${image}`;
}

export async function generateToolIllustration(
  prompt: string,
  options: ImageOptions,
  precision?: () => Promise<{b64_json: string}>,
  generate = generateGeminiImage,
) {
  return withIllustrationSlot(async () => {
  if (precision && needsPrecisionIllustration(prompt)) {
    const image = (await precision()).b64_json;
    if (!image) throw new Error("The checked illustration could not be created.");
    return `data:image/png;base64,${image}`;
  }
  const direction = options.quality === "3d"
    ? `${options.style === "reallife" ? "Photorealistic" : "Animated"} three-dimensional rendered artwork with real volume, materials, depth and lighting.`
    : options.style === "reallife" ? "A genuine real-life photographic image with natural surfaces, realistic proportions and camera lighting. Not a cartoon, icon or drawing. Do not turn subjects into toy replicas; actual requested toys may be photographed normally."
    : "A clear animated educational illustration.";
  const result = await generate(
    `Illustrate the requested subjects: ${prompt}\n${CLASSROOM_THEME.instruction}\nSELECTED STYLE (takes priority over conflicting incidental style words above): ${direction} Audience-appropriate does not mean cartoon. This is an illustration alongside software-rendered lesson text: do NOT paint any letters, numbers, words, captions, alphabet charts, logos or labels.`,
    undefined, Math.min(generationDeadline(), Date.now() + 150_000), imageProviderSettings(options));
  const image = result.data[0]?.b64_json;
  if (!image) throw new Error("The selected illustration style or quality could not be created. No substitute was saved.");
  await verifyImageResult(image);
  return formatToolIllustration(image, options);
  });
}
