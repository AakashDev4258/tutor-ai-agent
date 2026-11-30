import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { GenerateContentResponse } from '@google/genai';

export const GEMINI_MODEL = 'gemini-4-hydrogen';
export const GEMINI_FAST_MODEL = 'gemini-3.1-flash-lite';
export const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

export type GeminiErrorCode =
  | 'INVALID_API_KEY'
  | 'RATE_LIMIT'
  | 'PROVIDER_TIMEOUT'
  | 'MODEL_UNAVAILABLE'
  | 'MALFORMED_RESPONSE'
  | 'USER_CANCELLED'
  | 'SERVER_ERROR';

const DEFAULT_PRIMARY_COOLDOWN_MS = 120_000;

let primaryUnhealthyUntilMs = 0;
let primaryUnhealthyReason = '';

export function markPrimaryStreamUnhealthy(
  reason: string,
  cooldownMs = DEFAULT_PRIMARY_COOLDOWN_MS,
  now = Date.now()
): void {
  primaryUnhealthyUntilMs = now + Math.max(5_000, cooldownMs);
  primaryUnhealthyReason = reason.slice(0, 160);
}

export function markPrimaryStreamHealthy(): void {
  primaryUnhealthyUntilMs = 0;
  primaryUnhealthyReason = '';
}

export function shouldBypassPrimaryStream(now = Date.now()): boolean {
  return now < primaryUnhealthyUntilMs;
}

export function getPrimaryStreamCircuitState(now = Date.now()): {
  unhealthy: boolean;
  reason: string;
  cooldownRemainingMs: number;
} {
  const remaining = Math.max(0, primaryUnhealthyUntilMs - now);
  return {
    unhealthy: remaining > 0,
    reason: remaining > 0 ? primaryUnhealthyReason : '',
    cooldownRemainingMs: remaining,
  };
}

export function resetPrimaryStreamHealth(): void {
  markPrimaryStreamHealthy();
}

let cachedClient: { apiKey: string; client: GoogleGenAI } | null = null;

export function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY || '').trim();
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in Settings > Secrets.');
  }
  if (cachedClient && cachedClient.apiKey === apiKey) {
    return cachedClient.client;
  }
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedClient = { apiKey, client };
  return client;
}

export function formatGeminiError(err: unknown): {
  status: number;
  code: GeminiErrorCode;
  message: string;
} {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('USER_CANCELLED')) {
    return {
      status: 499,
      code: 'USER_CANCELLED',
      message: 'Response generation was cancelled.',
    };
  }
  if (msg.includes('GEMINI_API_KEY')) {
    return {
      status: 500,
      code: 'INVALID_API_KEY',
      message: 'AI service configuration is missing. Please set GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('UNAUTHENTICATED') ||
    msg.includes('401') ||
    msg.includes('403')
  ) {
    return {
      status: 403,
      code: 'INVALID_API_KEY',
      message: 'AI service authorization failed. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      code: 'RATE_LIMIT',
      message: 'AI quota or rate limit reached. Please wait briefly and try again.',
    };
  }
  if (msg.includes('STREAM_TIMEOUT') || msg.includes('TIMEOUT') || msg.includes('ETIMEDOUT')) {
    return {
      status: 504,
      code: 'PROVIDER_TIMEOUT',
      message: 'The AI model took too long to respond. Please retry.',
    };
  }
  if (
    msg.includes('UNAVAILABLE') ||
    msg.includes('503') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ECONNREFUSED') ||
    msg.includes('fetch failed')
  ) {
    return {
      status: 503,
      code: 'MODEL_UNAVAILABLE',
      message: 'The AI model is experiencing temporary high demand. Please retry in a few seconds.',
    };
  }
  if (msg.includes('NOT_FOUND') || msg.includes('404')) {
    return {
      status: 404,
      code: 'MODEL_UNAVAILABLE',
      message: 'Configured Gemini model was not found.',
    };
  }
  if (
    err instanceof SyntaxError ||
    msg.includes('MALFORMED_RESPONSE') ||
    msg.includes('empty response') ||
    msg.includes('EMPTY_RESPONSE')
  ) {
    return {
      status: 502,
      code: 'MALFORMED_RESPONSE',
      message: 'The AI model returned an incomplete or malformed response. Please try again.',
    };
  }
  return {
    status: 500,
    code: 'SERVER_ERROR',
    message: 'The AI tutor encountered a temporary issue. Please try again.',
  };
}

export function isModelUnavailableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('STREAM_TIMEOUT') ||
    msg.includes('TIMEOUT') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('ECONNRESET')
  );
}

function isRetryableGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
}

export async function withGeminiRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt === maxAttempts || !isRetryableGeminiError(err)) {
        throw err;
      }
      const baseDelay = 500 * Math.pow(2.2, attempt - 1);
      const jitter = Math.floor(Math.random() * 220);
      await new Promise((resolve) => setTimeout(resolve, baseDelay + jitter));
    }
  }
  throw lastErr;
}

function parseJsonPayload<T>(rawText: string): T {
  let cleaned = (rawText || '{}').trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  }
  return JSON.parse(cleaned || '{}') as T;
}

export async function generateStructuredJson<T>(params: {
  systemInstruction: string;
  contents: string;
  responseSchema: Record<string, unknown>;
  thinkingLevel?: ThinkingLevel;
}): Promise<T> {
  const ai = getGeminiClient();
  const callWithModel = (model: string) =>
    withGeminiRetry(() =>
      ai.models.generateContent({
        model,
        contents: params.contents,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
          ...(model === GEMINI_MODEL
            ? {
                thinkingConfig: {
                  thinkingLevel: params.thinkingLevel ?? ThinkingLevel.LOW,
                },
              }
            : {}),
        },
      })
    );

  let response: GenerateContentResponse;
  try {
    response = await callWithModel(GEMINI_MODEL);
  } catch (err) {
    if (!isModelUnavailableError(err)) {
      throw err;
    }
    response = await callWithModel(GEMINI_FALLBACK_MODEL);
  }

  return parseJsonPayload<T>(response.text ?? '{}');
}
