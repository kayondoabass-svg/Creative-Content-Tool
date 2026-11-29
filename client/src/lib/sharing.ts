export type ShareKind = "editor" | "tv" | "image" | "text" | "presentation" | "worksheet" | "activity" | "storyboard" | "mindmap" | "studio" | "file";
import { catalogImage } from "@shared/managed-flashcards";
export type ShareOptions = { audience: "invited" | "link"; allowRequests: boolean; allowDownload: boolean; includePrivate: boolean; expiresAt: string | null };
export function withShareRequests(options: ShareOptions, allowRequests: boolean): ShareOptions {
  // Asking to edit must never change who can view the document.
  return { ...options, allowRequests };
}
export type SharedDocument = { id: string; title: string; kind: ShareKind; revision: string; updatedAt: string; role: "owner" | "editor" | "viewer"; pendingRequests: number };
export type SharedDetail = SharedDocument & ShareOptions & {
  content: any; latestRevision: string; enabled: boolean;
  versions: { revision: string; createdAt: string; authorName?: string }[];
  members?: { id: string; email: string; role: "viewer" | "editor" }[];
  requests?: { userId: string; name: string; message: string; status: string }[];
  activity: { action: string; createdAt: string; actorName: string }[];
};

export class SharingError extends Error {
  constructor(message: string, public status: number, public canRequest = false) { super(message); }
}

export async function sharingRequest<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(path, {
      credentials: "include", cache: "no-store", ...init,
      signal: init.signal ?? AbortSignal.timeout(60_000), headers,
    });
  } catch {
    throw new SharingError("The sharing server did not respond. Your work is unchanged. Reopen Share and check existing shares before publishing again.", 503);
  }
  if (response.status === 401) {
    const returnTo = window.location.pathname + window.location.search + window.location.hash;
    window.location.assign(`/login?redirect=${encodeURIComponent(returnTo)}`);
    throw new SharingError("Sign in to continue.", 401);
  }
  let body: any = null;
  try { body = response.status === 204 ? null : await response.json(); } catch { /* non-JSON response */ }
  if (!response.ok) {
    const message = response.status === 413
      ? "This snapshot exceeds the 16 MB document limit or remaining account storage (128 MB total). Remove large media and try again."
      : body?.error || `Sharing request failed (${response.status}).`;
    throw new SharingError(message, response.status, body?.canRequest === true);
  }
  return body as T;
}

/**
 * Embed every generated image URL before publishing. External hosts must permit
 * CORS; failing that, sharing stops rather than publishing fragile URLs.
 */
const SHAREABLE_FILE_MIME = /^(?:image\/(?!svg\+xml$)[a-z0-9.+-]+|application\/pdf|application\/vnd\.openxmlformats-officedocument\.(?:wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+)$/i;
const SHAREABLE_FILE_NAME = /\.(?:png|jpe?g|webp|gif|bmp|avif|tiff?|pdf|docx|xlsx|pptx|mp3|wav|m4a|aac|ogg|opus|flac|aiff|wma|mp4|webm|mov|m4v|avi|mkv|mpeg|mpg|3gp)$/i;
function shareImageKey(key: string) {
  const normalized = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();
  return /^(?:image|images|image_url|image_urls|imageurl|image_data|image_base64|photo|photos|picture|pictures|thumbnail|thumbnails|src|background|b64_json|icon_image|poster_url)$/.test(normalized) ||
    /^(?:cover|profile|slide|card|background|thumbnail)_image(?:_url)?$/.test(normalized);
}
function shareImagePayloadKey(key: string, parentIsImage: boolean) {
  return shareImageKey(key) || (parentIsImage && /^(?:url|href|data|base64)$/i.test(key));
}
import { isPrivateShareKey } from "@shared/share-privacy";
export { isPrivateShareKey };

export async function prepareShareSnapshot(value: any, kind?: string, includePrivate = true): Promise<any> {
  const preparationSignal = AbortSignal.timeout(30_000);
  let bytes = 0;
  const bounded = (text: string) => {
    bytes += new Blob([text]).size;
    if (bytes > 16 * 1024 * 1024) throw new Error("This snapshot exceeds the 16 MB sharing limit. Download a backup and reduce large media before sharing.");
    return text;
  };
  if (kind === "file") {
    const data = value?.data;
    const match = typeof data === "string" ? data.match(/^data:([^;,]+);base64,/i) : null;
    const mime = String(value?.mime || match?.[1] || "").toLowerCase();
    if (!match || mime !== match[1].toLowerCase() || !SHAREABLE_FILE_MIME.test(mime) || !SHAREABLE_FILE_NAME.test(String(value?.name || ""))) {
      throw new Error("This file type cannot be shared. Use an image, PDF, DOCX, XLSX, PPTX, audio, or video file; SVG, HTML, and environment files are not supported.");
    }
    if (Math.ceil((data.length - match[0].length) * 0.75) > 16 * 1024 * 1024) {
      throw new Error("This file exceeds the 16 MB per-document sharing limit.");
    }
  }
  const isFlashcardRoot = (item: any) => !!item && typeof item === "object" &&
    (item.type === "flashcards" || (Array.isArray(item.words) && (typeof item.setId === "string" || typeof item.setName === "string")));
  const visit = async (item: any, key = "", imageContext = false, flashcardMode = false): Promise<any> => {
    if (preparationSignal.aborted) throw new Error("Preparing images took too long. Your work was not shared; save a backup and retry.");
    if (Array.isArray(item)) return Promise.all(item.map(v => visit(v, key, imageContext, flashcardMode)));
    if (item && typeof item === "object") {
      const result: Record<string, any> = {};
      const isFlashcards = flashcardMode || isFlashcardRoot(item);
      for (const [k, v] of Object.entries(item)) {
        if (!includePrivate && isPrivateShareKey(k)) continue;
        const fieldIsImage = shareImagePayloadKey(k, imageContext);
        result[k] = await visit(v, k, fieldIsImage, isFlashcards);
      }
      return result;
    }
    if (typeof item !== "string") return item;
    if (flashcardMode && imageContext) {
      if (/^data:image\/svg\+xml(?:[;,])/i.test(item)) throw new Error("SVG flashcard artwork cannot be shared. Use PNG, JPEG, WebP, or GIF.");
      if (/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(item)) return bounded(item);
      if (!catalogImage.safeParse(item).success) throw new Error("Flashcard artwork must use an embedded raster image or an allowlisted BrightBoard library asset. Remote images are not accepted.");
    }
    if (kind === "tv" && key === "src" && /^\/tv-assets\/models\/[a-z0-9-]+\.glb$/.test(item)) {
      const response = await fetch(item, { credentials: "include", signal: AbortSignal.any([preparationSignal, AbortSignal.timeout(20_000)]) });
      if (!response.ok) throw new Error("The complete 3D model could not be embedded. Nothing was shared.");
      const data = await response.arrayBuffer();
      if (data.byteLength > 11 * 1024 * 1024) throw new Error("This 3D model is too large for a 16 MB shared snapshot.");
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => { try { resolve(bounded(String(reader.result))); } catch (error) { reject(error); } };
        reader.onerror = () => reject(new Error("Could not embed the 3D model."));
        reader.onabort = () => reject(new Error("3D embedding was cancelled."));
        reader.readAsDataURL(new Blob([data], { type: "model/gltf-binary" }));
      });
    }
    // Generated-content snapshots store structured JSON as a string in `body`.
    // Inspect and rewrite its image fields without changing the public payload
    // shape expected by existing BrightBoard renderers.
    if (key === "body" && /^[\s]*(\{|\[)/.test(item)) {
      if (new Blob([item]).size > 16 * 1024 * 1024) throw new Error("This snapshot exceeds the 16 MB sharing limit. Download a backup and reduce large media before sharing.");
      try {
        const parsed = JSON.parse(item);
        return JSON.stringify(await visit(parsed, "", imageContext || kind === "image", flashcardMode || isFlashcardRoot(parsed)));
      } catch (error) {
        if (error instanceof Error && /image|embed|host|share/i.test(error.message)) throw error;
      }
    }
    if (/^data:image\/svg\+xml(?:[;,])/i.test(item)) throw new Error("SVG images cannot be shared. Export the logo as PNG, JPEG, WebP, or GIF first.");
    if (/^data:image\//i.test(item)) return bounded(item);
    const isImageBody = kind === "image" && key === "body";
    const isKnownRelativeImagePath = /^(?:\.\/)?\/?(?:generated-images?|uploads?|api)\/[^?#]+/i.test(item);
    const isRelativeImageFilename = /^(?:\.\/)?[\w./-]+\.(?:png|jpe?g|webp|gif|bmp|avif|tiff?)(?:[?#].*)?$/i.test(item);
    const isRemoteImage = /^https?:\/\//i.test(item) && (imageContext || isImageBody);
    const isRelativeImage = (item.startsWith("/") || isKnownRelativeImagePath || isRelativeImageFilename) &&
      (imageContext || isImageBody) && (isKnownRelativeImagePath || isRelativeImageFilename || item.startsWith("/"));
    if (/^blob:/i.test(item)) {
      throw new Error("Temporary image links cannot be shared. Save the image and try again.");
    }
    if (isRemoteImage || isRelativeImage) {
      let url: URL;
      try { url = new URL(item, window.location.origin); } catch { throw new Error(`Could not prepare image in “${key}”.`); }
      if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Temporary image links cannot be shared. Save the image and try again.");
      try {
        const response = await fetch(url.href, { mode: "cors", credentials: url.origin === window.location.origin ? "include" : "omit", signal: AbortSignal.any([preparationSignal, AbortSignal.timeout(20_000)]) });
        if (!response.ok) throw new Error();
        if (Number(response.headers.get("content-length") || 0) > 12 * 1024 * 1024) throw new Error("Image exceeds the sharing size limit.");
        const blob = await response.blob();
        if (blob.size > 12 * 1024 * 1024) throw new Error("Image exceeds the sharing size limit.");
        if (!blob.type.startsWith("image/") || blob.type.toLowerCase() === "image/svg+xml") throw new Error();
        return await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => { try { resolve(bounded(String(reader.result))); } catch (error) { reject(error); } };
          reader.onerror = () => reject(new Error());
          reader.onabort = () => reject(new Error());
          reader.readAsDataURL(blob);
        });
      } catch { throw new Error("An image could not be embedded (the image host may block access). Nothing was shared."); }
    }
    return bounded(item);
  };
  const prepared = await visit(value);
  const serialized = JSON.stringify(prepared);
  if (serialized !== undefined && new Blob([serialized]).size > 16 * 1024 * 1024) {
    throw new Error("This complete shared snapshot exceeds the 16 MB limit after embedding its images. Remove or reduce artwork and try again.");
  }
  return prepared;
}

export function stableShareUrl(id: string, revision?: string) {
  const url = new URL(`/share/${id}`, window.location.origin);
  if (revision) url.searchParams.set("revision", revision);
  return url.href;
}
