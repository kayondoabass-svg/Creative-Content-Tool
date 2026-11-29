import { catalogImage } from "@shared/managed-flashcards";
import type { CatalogAccess, FlashcardSet, FlashcardSnapshot, ManagedSet } from "@shared/managed-flashcards";

// Invitation is visible only when the server matched this verified account.
// Employment alone never grants access; the founder must assign library rights.
export function canEnterLibraryManagement(access: CatalogAccess | null | undefined): boolean {
  return access?.isOwner === true || access?.permissions.edit === true || access?.pendingInvite === true;
}

export function catalogUploadMime(file: { name: string; type: string }): string {
  // Some phone/desktop file pickers omit File.type. This is a request hint only:
  // the server independently verifies raster magic bytes and decodes safely.
  if (file.type) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  return ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", jfif: "image/jpeg", webp: "image/webp", gif: "image/gif" } as Record<string, string>)[extension] || "";
}

export async function catalogRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof Blob) && !(init.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { credentials: "include", cache: "no-store", ...init, headers });
  if (!response.ok) {
    let body: any;
    try { body = await response.json(); } catch { /* response may be empty */ }
    const error = new Error(body?.error || `Request failed (${response.status}).`);
    Object.assign(error, { status: response.status });
    throw error;
  }
  if (response.status === 204) return undefined as T;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/pdf") || contentType.startsWith("application/octet-stream")) return await response.blob() as T;
  return await response.json() as T;
}

export async function loadCatalogSets() {
  return catalogRequest<{ sets: FlashcardSet[]; managed: boolean }>("/api/catalog/sets");
}
export async function loadCatalogAccess() {
  return catalogRequest<CatalogAccess>("/api/catalog/access");
}
export async function loadManagedSets() {
  return catalogRequest<{ sets: ManagedSet[] }>("/api/catalog/manage/sets");
}

const allowedAsset = (value: unknown): value is string => typeof value === "string" &&
  (/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(value) ||
    catalogImage.safeParse(value).success);

export function normalizeFlashcardSnapshot(input: any): FlashcardSnapshot | null {
  let value = input;
  if (value && typeof value === "object" && typeof value.body === "string") {
    try { value = JSON.parse(value.body); } catch { return null; }
  } else if (typeof value === "string") {
    try { value = JSON.parse(value); } catch { return null; }
  }
  if (!value || typeof value !== "object") return null;
  const legacyFlashcards = Array.isArray(value.words) && (typeof value.setId === "string" || typeof value.setName === "string");
  if (value.type !== "flashcards" && !legacyFlashcards) return null;
  const layout = [1, 2, 4].includes(value.layout) ? value.layout : 4;
  const words = Array.isArray(value.words) ? value.words : [];
  const cleanWords = words.map((word: any, index: number) => ({
    id: String(word?.id || `card-${index + 1}`),
    word: String(word?.word || word?.label || `Card ${index + 1}`),
    ...(allowedAsset(word?.imageUrl) ? { imageUrl: word.imageUrl } : {}),
    ...(allowedAsset(word?.posterUrl) ? { posterUrl: word.posterUrl } : {}),
    animated: word?.animated === true,
  }));
  return {
    type: "flashcards", version: 1, setId: String(value.setId || "shared"), setName: String(value.setName || value.label || "Flashcards"),
    description: String(value.description || ""), icon: String(value.icon || "").slice(0, 24),
    ...(allowedAsset(value.iconImage) ? { iconImage: value.iconImage } : {}),
    layout, orientation: value.orientation === "portrait" ? "portrait" : "landscape",
    style: value.style === "photo" ? "photo" : "cartoon", words: cleanWords,
  };
}
