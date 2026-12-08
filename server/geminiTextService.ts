import { currentGenerationInfo, generationAbortSignal, generationDeadline } from "./generation-budget";
import { generationFetch } from "./generation-fetch";
import { classifyGeminiResponse, GeminiProviderError } from "./gemini-errors";
import { enqueueServiceAlert, type ServiceAlert } from "./service-alerts";

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export const TEXT_MODELS_PRIORITY = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-2.0-flash-lite",
];

export type GeminiTextOptions = {
  model?: string;
  precision?: boolean;
  messages: Array<{
    role: string;
    content: string | Array<{ type: string; text?: string; image_url?: { url: string; detail?: string } }>;
  }>;
  max_tokens?: number;
  temperature?: number;
  response_format?: { type: string };
};

export function createGeminiTextClient(dependencies: {
  getApiKey: () => string | undefined;
  request?: typeof fetch;
  report?: (event: ServiceAlert) => unknown;
  sleep?: (ms: number) => Promise<void>;
  clockContext?: () => string;
  accuracyInstructions?: string;
  now?: () => number;
}) {
  let workingTextModel: string | null = null;
  const request = dependencies.request ?? fetch;
  const report = dependencies.report ?? enqueueServiceAlert;
  const sleep = dependencies.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = dependencies.now ?? (() => Date.now());

  const geminiCreate = async function geminiCreate(opts: GeminiTextOptions) {
    const apiKey = dependencies.getApiKey() || "";
    if (!apiKey || apiKey === "missing-key") {
      const info = currentGenerationInfo();
      try {
        report({
          kind: "api-access",
          at: new Date(now()).toISOString(),
          provider: "Gemini",
          reason: "api_key_invalid",
          ...info,
        });
      } catch {
        console.error("[FounderAlerts] Could not save an API-access alert; private details suppressed.");
      }
      throw new GeminiProviderError({
        kind: "access_denied",
        accessReason: "api_key_invalid",
        failFast: true,
        retryable: false,
        fallbackModel: false,
      });
    }

    const systemMsg = opts.messages.find((m) => m.role === "system");
    const userMsgs = opts.messages.filter((m) => m.role !== "system");

    const contents = userMsgs.map((m: any) => {
      let parts: any[];
      if (typeof m.content === "string") {
        parts = [{ text: m.content }];
      } else {
        parts = (m.content as any[]).map((part: any) => {
          if (part.type === "text") return { text: part.text };
          if (part.type === "image_url") {
            const url = part.image_url?.url || "";
            const dm = url.match(/^data:([^;]+);base64,(.+)$/);
            if (dm) return { inlineData: { mimeType: dm[1], data: dm[2] } };
            return { text: `[Image URL: ${url}]` };
          }
          return { text: JSON.stringify(part) };
        });
      }
      return { role: m.role === "assistant" ? "model" : "user", parts };
    });

    const generationConfig: any = {
      maxOutputTokens: opts.max_tokens || 4096,
      temperature: opts.temperature ?? 0.7,
    };
    if (opts.response_format?.type === "json_object") {
      generationConfig.responseMimeType = "application/json";
    }

    const clockText = dependencies.clockContext ? `\n${dependencies.clockContext()}` : "";
    const accuracyText =
      opts.precision && dependencies.accuracyInstructions
        ? `\n${dependencies.accuracyInstructions}`
        : "";
    const body: any = {
      contents,
      generationConfig,
      systemInstruction: {
        parts: [{ text: `${systemMsg?.content || ""}${clockText}${accuracyText}` }],
      },
    };

    const rawCandidates = [
      ...(opts.model ? [opts.model] : []),
      ...(workingTextModel ? [workingTextModel] : []),
      ...TEXT_MODELS_PRIORITY,
    ];
    const candidates = Array.from(new Set(rawCandidates));

    let lastErr: GeminiProviderError | undefined;
    const deadline = Math.min(generationDeadline(), now() + 90_000);
    const sharedSignal = generationAbortSignal();

    for (const model of candidates) {
      for (let attempt = 0; attempt <= 2; attempt++) {
        const remaining = deadline - now();
        if (remaining <= 0) {
          throw new Error("Content generation timed out. Please try again.");
        }
        try {
          const url = `${GEMINI_BASE}/${model}:generateContent`;
          const timeoutSignal = AbortSignal.timeout(Math.min(25_000, Math.max(1, remaining)));
          const signal = sharedSignal ? AbortSignal.any([timeoutSignal, sharedSignal]) : timeoutSignal;
          const resp = await generationFetch(
            url,
            {
              method: "POST",
              headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
              body: JSON.stringify(body),
              signal,
            },
            request,
            report,
            { stage: "text-planning" },
          );
          const json = (await resp.json().catch(() => null)) as any;
          if (!resp.ok) {
            const classified = classifyGeminiResponse(resp.status, json);
            const providerErr = new GeminiProviderError(classified);
            if (classified.failFast) {
              throw providerErr;
            }
            if (classified.kind === "model_unavailable") {
              if (workingTextModel === model) workingTextModel = null;
              console.warn(`[Gemini] ${model} unavailable (HTTP ${resp.status}), trying next model`);
              lastErr = providerErr;
              break;
            }
            lastErr = providerErr;
            if (classified.retryable && attempt < 2) {
              const wait = Math.min(2000 * (attempt + 1), Math.max(0, deadline - now() - 500));
              if (wait > 0) {
                console.log(`[Gemini] ${classified.kind} on ${model} — retrying in ${wait}ms`);
                await sleep(wait);
                continue;
              }
            }
            break;
          }
          const text = json?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") ?? "";
          if (workingTextModel !== model) {
            console.log(`[Gemini] Using model: ${model}`);
            workingTextModel = model;
          }
          return { choices: [{ message: { content: text } }] };
        } catch (err: any) {
          if (err instanceof GeminiProviderError && err.failFast) {
            throw err;
          }
          if (err instanceof Error && err.message === "Content generation timed out. Please try again.") {
            throw err;
          }
          lastErr = new GeminiProviderError({
            kind: "transient",
            failFast: false,
            retryable: true,
            fallbackModel: true,
          });
          if (attempt < 2) {
            const wait = Math.min(2000 * (attempt + 1), Math.max(0, deadline - now() - 500));
            if (wait > 0) {
              await sleep(wait);
              continue;
            }
          }
          break;
        }
      }
    }

    console.error(`[Gemini] All text models failed (${lastErr?.kind || "unknown"})`);
    throw (
      lastErr ||
      new GeminiProviderError({
        kind: "transient",
        failFast: false,
        retryable: true,
        fallbackModel: true,
      })
    );
  };

  return Object.assign(geminiCreate, {
    getWorkingModel: () => workingTextModel,
  });
}
