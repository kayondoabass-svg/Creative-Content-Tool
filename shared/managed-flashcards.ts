import { z } from "zod";
import { FLASHCARD_CATALOG, publicFlashcard } from "./flashcard-catalog";

export const CATALOG_LIMITS = { fileBytes: 8 * 1024 * 1024, batchFiles: 20, batchBytes: 40 * 1024 * 1024, cards: 200, frames: 60, pixels: 32_000_000 };
export const catalogId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/);
// Only this application's managed assets or the legacy allowlisted image route.
export const catalogImage = z.string().max(220).refine(value => {
  if (/^\/api\/catalog\/assets\/[a-f0-9]{64}\/(?:image|poster)$/.test(value)) return true;
  const legacy = /^\/flashcard-images\/([a-z]+)\/([a-z]+)\.png$/.exec(value);
  return !!legacy && publicFlashcard(legacy[1], legacy[2]);
}, "Choose a library upload.");
export const variantSchema = z.object({
  imageUrl: catalogImage, posterUrl: catalogImage, animated: z.boolean().default(false),
}).strict();
export const cardSchema = z.object({
  id: catalogId, label: z.string().trim().min(1).max(100),
  variants: z.object({ cartoon: variantSchema.optional(), photo: variantSchema.optional() }).strict(),
}).strict();
export const setSchema = z.object({
  id: catalogId, label: z.string().trim().min(1).max(120), description: z.string().max(1000).default(""),
  sortOrder: z.number().finite().min(-1000000).max(1000000).default(0),
  icon: z.string().max(24).default(""), iconImage: catalogImage.optional(),
  cards: z.array(cardSchema).max(CATALOG_LIMITS.cards),
}).strict().superRefine((set, ctx) => {
  if (new Set(set.cards.map(c => c.id)).size !== set.cards.length) ctx.addIssue({ code: "custom", message: "Card IDs must be unique." });
});
export type FlashcardSet = z.infer<typeof setSchema>;
export type FlashcardVariant = z.infer<typeof variantSchema>;
export type ManagedSet = FlashcardSet & { revision: number; published: boolean; archived: boolean; updatedBy: string; updatedAt: string };
export type CatalogPermissions = { edit: boolean; publish: boolean; delete: boolean };
export type CatalogAccess = { isOwner: boolean; permissions: CatalogPermissions; pendingInvite: boolean; storageReady: boolean };
export type FlashcardSnapshot = { type: "flashcards"; version: 1; setId: string; setName: string; description: string; icon: string; iconImage?: string; layout: 1 | 2 | 4; orientation: "portrait" | "landscape"; style: "cartoon" | "photo"; words: { id: string; word: string; imageUrl?: string; posterUrl?: string; animated: boolean }[] };

const labels: Record<string, [string, string]> = {
  animals: ["Animals", "🦁"], numbers: ["Numbers 1–10", "🔢"], colors: ["Colors", "🎨"],
  shapes: ["Shapes", "🔷"], fruits: ["Fruits", "🍎"], vegetables: ["Vegetables", "🥦"],
  weather: ["Weather", "☀️"], body: ["Body Parts", "🤸"], classroom: ["Classroom", "📚"],
  transport: ["Transport", "🚗"], clothes: ["Clothes", "👕"], actions: ["Action Words", "🏃"],
  days: ["Days of the Week", "📅"], food: ["Food & Drinks", "🍕"],
};
export function builtinSets(): FlashcardSet[] {
  return Object.entries(FLASHCARD_CATALOG).map(([id, words], sortOrder) => ({
    id, label: labels[id][0], icon: labels[id][1], description: "", sortOrder,
    cards: words.map(word => ({ id: word, label: id === "days" ? word[0].toUpperCase() + word.slice(1) : word,
      variants: { cartoon: { imageUrl: `/flashcard-images/${id}/${word}.png`, posterUrl: `/flashcard-images/${id}/${word}.png`, animated: false } } })),
  }));
}
export function flashcardSnapshot(set: FlashcardSet, layout: 1 | 2 | 4, orientation: "portrait" | "landscape", style: "cartoon" | "photo"): FlashcardSnapshot {
  return { type: "flashcards", version: 1, setId: set.id, setName: set.label, description: set.description,
    icon: set.icon, ...(set.iconImage ? { iconImage: set.iconImage } : {}), layout, orientation, style,
    words: set.cards.map(card => {
      const media = card.variants[style];
      return { id: card.id, word: card.label, ...(media || {}), animated: media?.animated || false };
    }) };
}
export function setImages(set: FlashcardSet): string[] {
  return [...new Set([set.iconImage, ...set.cards.flatMap(c => Object.values(c.variants).flatMap(v => v ? [v.imageUrl, v.posterUrl] : []))].filter((s): s is string => !!s))];
}
