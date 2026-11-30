import {runGeneration} from "./generation-budget";
import {generateGeminiImage} from "./geminiImageService";
import {generateToolIllustration} from "./tool-illustration";

export class FlashcardInputError extends Error {}

/** Extend the existing flashcard endpoint; keep its word-to-base64 response. */
export async function generateFlashcardArtwork(words: unknown, generate = generateGeminiImage) {
  if (!Array.isArray(words) || !words.length || words.length > 16 ||
      words.some(word => typeof word !== "string" || !word.trim() || word.trim().length > 80))
    throw new FlashcardInputError("Provide 1–16 words or short phrases, each at most 80 characters. Split larger sets explicitly.");
  const requested = [...new Set((words as string[]).map(word => word.trim()))];
  return runGeneration(async () => {
    const images: Record<string, string> = Object.create(null), failedWords: string[] = [];
    await Promise.all(requested.map(async word => {
      try {
        const data = await generateToolIllustration(`One clear educational flashcard picture representing ${JSON.stringify(word)}. Plain white background.`,
          {style: "animation", quality: "2d"}, undefined, generate);
        images[word] = data.split(",")[1];
      } catch {failedWords.push(word);}
    }));
    return {images, status: failedWords.length ? "partial" : "complete", failedWords,
      qualityReport: {version: "lesson-contract-1", status: "needs-review", requested: requested.length, rendered: Object.keys(images).length,
        scope: "Raster decoding was checked. The intended picture-to-word association is not visually certified; review before teaching.",
        ...(failedWords.length ? {message: "Some requested pictures could not be generated. They were not silently replaced; retry only the listed words."} : {})}};
  });
}
