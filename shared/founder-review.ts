export const FOUNDER_REVIEW_NOTICE = "founder-troubleshooting-2026-11-v2";
export const REVIEW_TYPES = ["image", "presentation", "worksheet", "text", "activity", "storyboard", "mindmap"] as const;
export type ReviewType = typeof REVIEW_TYPES[number];
export type ReviewState = "available" | "expired_or_deleted" | "invalid_reference" | "unsupported" | "too_large";
export interface ReviewAvailability {
  expenseId: number;
  status: ReviewState;
  type?: ReviewType;
  message: string;
}
export interface FounderReview {
  expenseId: number;
  type: ReviewType;
  title: string;
  prompt: string;
  content: string;
  contentHash: string;
  createdAt: string;
  expiresAt: string;
  warnings: string[];
  recordedOptions: Record<string, unknown>;
  noticeVersion: string;
}
