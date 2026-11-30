import type {ContentType, GeneratedContent} from "@shared/schema";
import {acceptGenerationResult} from "./generation-result";

export async function openRecentCreation(
  item: Pick<GeneratedContent, "id" | "userId" | "type">,
  ownerId: string,
  signal?: AbortSignal,
  request: typeof fetch = fetch,
): Promise<GeneratedContent> {
  if (!ownerId || item.userId !== ownerId) throw new Error("This creation does not belong to your account.");
  const response = await request(`/api/content/${item.id}`, {credentials: "include", cache: "no-store", signal});
  if (!response.ok) throw new Error(response.status === 401 ? "Your session expired. Please sign in again." : "This creation could not be opened. It may have expired or been deleted.");
  const saved: GeneratedContent = await response.json();
  acceptGenerationResult(saved, ownerId, item.type as ContentType);
  if (saved.id !== item.id) throw new Error("The saved creation did not match your selection.");
  return saved;
}
