import { classifyCreditFailure, type AccessReason, type CreditReason } from "./service-alerts";

export type GeminiFailureKind =
  | "access_denied"
  | "credit_exhausted"
  | "model_unavailable"
  | "rate_limited"
  | "transient"
  | "invalid_request"
  | "unknown";

export type GeminiFailureClassification = {
  kind: GeminiFailureKind;
  status?: number;
  accessReason?: AccessReason;
  creditReason?: CreditReason;
  failFast: boolean;
  retryable: boolean;
  fallbackModel: boolean;
};

const API_KEY_INVALID_REASONS = new Set([
  "api_key_invalid",
  "api_key_expired",
]);

const API_KEY_RESTRICTED_REASONS = new Set([
  "api_key_service_blocked",
  "api_key_http_referrer_blocked",
  "api_key_ip_address_blocked",
  "api_key_android_app_blocked",
  "api_key_ios_app_blocked",
]);

const SERVICE_DISABLED_REASONS = new Set([
  "service_disabled",
  "access_token_scope_insufficient",
]);

/**
 * Classify a non-OK Gemini HTTP response using only structured error fields and
 * bounded pattern checks. Never returns or retains raw provider error strings.
 */
export function classifyGeminiResponse(status: number, body: unknown): GeminiFailureClassification {
  const creditReason = classifyCreditFailure(status, body);
  if (creditReason) {
    return {
      kind: "credit_exhausted",
      status,
      creditReason,
      failFast: true,
      retryable: false,
      fallbackModel: false,
    };
  }

  const error = body && typeof body === "object" ? (body as any).error : undefined;
  const errorStatus = typeof error?.status === "string" ? error.status.toLowerCase() : "";
  const reasons = (
    error && typeof error === "object"
      ? [
          error.status,
          error.code,
          error.type,
          ...(Array.isArray(error.details)
            ? error.details.flatMap((d: any) => [d?.reason, d?.metadata?.service])
            : []),
        ]
      : []
  )
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.toLowerCase());

  const message =
    typeof error?.message === "string"
      ? error.message.slice(0, 4000).toLowerCase()
      : "";

  if (
    reasons.some((r) => API_KEY_INVALID_REASONS.has(r)) ||
    /\bapi key (?:not valid|is not valid|invalid|expired|revoked)\b/.test(message)
  ) {
    return {
      kind: "access_denied",
      status,
      accessReason: "api_key_invalid",
      failFast: true,
      retryable: false,
      fallbackModel: false,
    };
  }

  if (
    reasons.some((r) => API_KEY_RESTRICTED_REASONS.has(r)) ||
    /\brequests (?:to this api|from referer|from ip) .* blocked\b|\bapi key .* restricted\b/.test(message)
  ) {
    return {
      kind: "access_denied",
      status,
      accessReason: "api_key_restricted",
      failFast: true,
      retryable: false,
      fallbackModel: false,
    };
  }

  if (
    reasons.some((r) => SERVICE_DISABLED_REASONS.has(r)) ||
    /\b(?:has not been used in project|service is disabled|api is not enabled|generative language api .* disabled)\b/.test(message)
  ) {
    return {
      kind: "access_denied",
      status,
      accessReason: "service_disabled",
      failFast: true,
      retryable: false,
      fallbackModel: false,
    };
  }

  if (
    status === 404 ||
    errorStatus === "not_found" ||
    /\bmodels\/[^\s]+ is not found\b|\bnot supported for (?:generatecontent|predict)\b|\bmodel [a-z0-9._-]+ (?:is )?(?:not found|unavailable|deprecated)\b/.test(message)
  ) {
    return {
      kind: "model_unavailable",
      status,
      failFast: false,
      retryable: false,
      fallbackModel: true,
    };
  }

  if (status === 403) {
    const mentionsSpecificModel =
      /\b(?:models\/[a-z0-9._-]+|access to (?:this )?model|model [a-z0-9._-]+)\b/.test(message);
    const mentionsGlobalDenial =
      /\b(?:on the service|api key|project|billing|service is disabled|credential|consumer)\b/.test(message);
    if (mentionsSpecificModel && !mentionsGlobalDenial) {
      return {
        kind: "model_unavailable",
        status,
        failFast: false,
        retryable: false,
        fallbackModel: true,
      };
    }
    return {
      kind: "access_denied",
      status,
      accessReason: "permission_denied",
      failFast: true,
      retryable: false,
      fallbackModel: false,
    };
  }

  if (status === 401) {
    return {
      kind: "access_denied",
      status,
      accessReason: "api_key_invalid",
      failFast: true,
      retryable: false,
      fallbackModel: false,
    };
  }

  if (status === 429) {
    return {
      kind: "rate_limited",
      status,
      failFast: false,
      retryable: true,
      fallbackModel: true,
    };
  }

  if ([408, 500, 502, 503, 504].includes(status)) {
    return {
      kind: "transient",
      status,
      failFast: false,
      retryable: true,
      fallbackModel: true,
    };
  }

  if (status === 400) {
    return {
      kind: "invalid_request",
      status,
      failFast: true,
      retryable: false,
      fallbackModel: false,
    };
  }

  return {
    kind: "unknown",
    status,
    failFast: false,
    retryable: false,
    fallbackModel: true,
  };
}

export function formatSupportRef(ref?: string): string | undefined {
  if (!ref || typeof ref !== "string") return undefined;
  const trimmed = ref.trim();
  if (/^[a-f0-9-]{36}$/i.test(trimmed)) return trimmed.slice(0, 8).toUpperCase();
  if (/^[A-Za-z0-9_-]{4,24}$/.test(trimmed)) return trimmed.toUpperCase();
  return undefined;
}

export function teacherMessageForKind(kind: GeminiFailureKind, supportRef?: string): string {
  const shortRef = formatSupportRef(supportRef);
  const suffix = shortRef ? ` (Reference: ${shortRef})` : "";
  if (kind === "rate_limited") {
    return `The AI service is busy right now. Your prompt, settings, and attachments are still intact — please wait a moment and try again.${suffix}`;
  }
  if (kind === "invalid_request") {
    return `This request could not be processed by the AI service. Your prompt, settings, and attachments are still intact — please review them and try again.${suffix}`;
  }
  return `AI generation is temporarily unavailable right now. Your prompt, settings, and attachments are still intact — please try again shortly.${suffix}`;
}

export class GeminiProviderError extends Error {
  readonly kind: GeminiFailureKind;
  readonly status?: number;
  readonly accessReason?: AccessReason;
  readonly creditReason?: CreditReason;
  readonly failFast: boolean;
  readonly retryable: boolean;
  readonly fallbackModel: boolean;
  readonly supportRef?: string;

  constructor(classification: GeminiFailureClassification, supportRef?: string) {
    super(teacherMessageForKind(classification.kind, supportRef));
    this.name = "GeminiProviderError";
    this.kind = classification.kind;
    this.status = classification.status;
    this.accessReason = classification.accessReason;
    this.creditReason = classification.creditReason;
    this.failFast = classification.failFast;
    this.retryable = classification.retryable;
    this.fallbackModel = classification.fallbackModel;
    this.supportRef = supportRef;
  }
}

const RAW_PROVIDER_OR_INTERNAL_PATTERN =
  /\bGemini\s+\d{3}\b|generativelanguage|googleapis\.com|PERMISSION_DENIED|RESOURCE_EXHAUSTED|UNAUTHENTICATED|API_KEY|SERVICE_DISABLED|BILLING_DISABLED|insufficient_quota|\bkey=|\bHTTP\s+[45]\d{2}\b|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|Unexpected token|JSON\.parse|\n\s*at\s+/i;

/**
 * Convert any generation error into a calm, teacher-safe message that never
 * exposes raw Google/provider errors, keys, URLs, or internal stack traces.
 */
export function sanitizeTeacherError(error: unknown, supportRef?: string): string {
  if (error instanceof GeminiProviderError) {
    return teacherMessageForKind(error.kind, supportRef || error.supportRef);
  }
  const raw =
    typeof error === "string"
      ? error.trim()
      : error instanceof Error
        ? error.message.trim()
        : "";
  if (!raw || raw.length > 400 || RAW_PROVIDER_OR_INTERNAL_PATTERN.test(raw)) {
    return teacherMessageForKind("transient", supportRef);
  }
  return raw;
}
