export type TutorErrorCategory =
  | 'provider_timeout'
  | 'stream_interrupted'
  | 'rate_limit'
  | 'invalid_api_key'
  | 'model_unavailable'
  | 'network_error'
  | 'user_cancelled'
  | 'malformed_response'
  | 'server_error';

export type TutorAbortReason =
  | 'user_cancelled'
  | 'first_byte_timeout'
  | 'stream_idle_timeout'
  | 'hard_timeout';

export interface ClassifiedTutorError {
  category: TutorErrorCategory;
  message: string;
  retryable: boolean;
}

export function classifyTutorError(input: {
  status?: number;
  code?: string;
  message?: string;
  abortReason?: TutorAbortReason | string | null;
  hadPartialContent?: boolean;
}): ClassifiedTutorError {
  const status = input.status;
  const code = (input.code || '').toUpperCase();
  const rawMessage = (input.message || '').trim();
  const lower = rawMessage.toLowerCase();
  const hadPartial = Boolean(input.hadPartialContent);

  if (input.abortReason === 'user_cancelled' || code === 'USER_CANCELLED') {
    return {
      category: 'user_cancelled',
      message: hadPartial
        ? 'Response generation was stopped. The partial reply generated so far is preserved below.'
        : 'Response generation was stopped. You can edit your question or click Retry anytime.',
      retryable: true,
    };
  }

  if (
    input.abortReason === 'first_byte_timeout' ||
    input.abortReason === 'stream_idle_timeout' ||
    input.abortReason === 'hard_timeout' ||
    code === 'PROVIDER_TIMEOUT' ||
    status === 504 ||
    lower.includes('stream_timeout') ||
    lower.includes('took too long') ||
    lower.includes('timed out')
  ) {
    return {
      category: 'provider_timeout',
      message: hadPartial
        ? 'The response paused before finishing. Partial output is shown above — click Retry for a complete answer.'
        : input.abortReason === 'first_byte_timeout'
          ? 'The AI provider took too long to start responding. Please try again.'
          : 'The AI provider took too long to respond. Please try again.',
      retryable: true,
    };
  }

  if (code === 'RATE_LIMIT' || status === 429 || lower.includes('429') || lower.includes('rate limit') || lower.includes('quota')) {
    return {
      category: 'rate_limit',
      message: 'The AI tutor is receiving many requests right now (rate limit reached). Please wait a few seconds and retry.',
      retryable: true,
    };
  }

  if (
    code === 'INVALID_API_KEY' ||
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied') ||
    lower.includes('gemini_api_key') ||
    lower.includes('authorization failed')
  ) {
    return {
      category: 'invalid_api_key',
      message:
        status === 401 && lower.includes('signed in')
          ? 'Your study session expired. Please sign in again to continue.'
          : 'AI service credentials are invalid or missing on the server. Please verify GEMINI_API_KEY in Settings > Secrets.',
      retryable: false,
    };
  }

  if (
    code === 'MODEL_UNAVAILABLE' ||
    status === 503 ||
    status === 404 ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('not found')
  ) {
    return {
      category: 'model_unavailable',
      message: 'The AI model is temporarily unavailable or under heavy demand. Please retry in a few seconds.',
      retryable: true,
    };
  }

  if (
    code === 'MALFORMED_RESPONSE' ||
    status === 502 ||
    lower.includes('malformed') ||
    lower.includes('empty response') ||
    lower.includes('no response was received') ||
    lower.includes('unexpected token')
  ) {
    return {
      category: 'malformed_response',
      message: hadPartial
        ? 'The AI response ended unexpectedly before completing. Partial text was kept — click Retry to regenerate.'
        : 'The AI provider returned an empty or malformed response. Please retry.',
      retryable: true,
    };
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    lower.includes('load failed') ||
    lower.includes('err_network') ||
    lower.includes('connection') ||
    lower.includes('offline')
  ) {
    return {
      category: 'network_error',
      message: hadPartial
        ? 'Network connection was interrupted mid-stream. Partial text was preserved — click Retry once reconnected.'
        : 'Network connection was interrupted while contacting Tutor AI Agent. Check your connection and retry.',
      retryable: true,
    };
  }

  if (hadPartial || code === 'STREAM_INTERRUPTED' || lower.includes('stream interrupted') || lower.includes('ended unexpectedly')) {
    return {
      category: 'stream_interrupted',
      message: 'The response stream was interrupted before completion. Partial text was preserved — click Retry for a full answer.',
      retryable: true,
    };
  }

  if ((status && status >= 500) || code === 'SERVER_ERROR') {
    return {
      category: 'server_error',
      message: rawMessage || 'The server encountered a temporary error while generating your answer. Please try again.',
      retryable: true,
    };
  }

  return {
    category: 'server_error',
    message: rawMessage || 'Unable to reach Tutor AI Agent right now. Please try again.',
    retryable: true,
  };
}
