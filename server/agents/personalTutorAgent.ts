import { ThinkingLevel, Type } from '@google/genai';
import type { GenerateContentResponse } from '@google/genai';
import {
  GEMINI_FALLBACK_MODEL,
  GEMINI_FAST_MODEL,
  GEMINI_MODEL,
  getGeminiApiKey,
  getGeminiClient,
  isModelUnavailableError,
  markPrimaryStreamHealthy,
  markPrimaryStreamUnhealthy,
  shouldBypassPrimaryStream,
  withGeminiRetry,
} from '../geminiClient.ts';
import {
  buildConciseTutorSystemPrompt,
  optimizeChatHistory,
} from '../utils/chatContextOptimizer.ts';
import type { OptimizableChatMessage } from '../utils/chatContextOptimizer.ts';
import {
  buildChatCacheKey,
  buildTitleCacheKey,
  TtlCache,
} from '../utils/responseCache.ts';
import {
  buildFallbackChatTitle,
  sanitizeGeneratedTitle,
} from '../../src/utils/chatTitle.ts';
import type { TitleAttachmentSummary } from '../../src/utils/chatTitle.ts';
import { classifyTutorIntent } from '../../src/utils/tutorIntent.ts';
import type { TutorIntentType } from '../../src/types/tutor.ts';
import type { ValidatedAttachment } from '../validation.ts';
import type { StudentContext } from './types.ts';

export interface TutorChatMessageInput {
  role: 'user' | 'assistant';
  content: string;
  attachments?: ValidatedAttachment[];
}

export interface TutorChatResponseResult {
  text: string;
  model: string;
  usedFallback?: boolean;
  intent: TutorIntentType;
  cached: boolean;
  geminiMs: number;
  historyOriginal: number;
  historySent: number;
}

export interface TutorStreamResult {
  text: string;
  model: string;
  usedFallback: boolean;
  intent: TutorIntentType;
  cached: boolean;
  ttftMs: number;
  geminiMs: number;
  historyOriginal: number;
  historySent: number;
}

export function selectTutorModels(params: {
  complexity: 'simple' | 'moderate' | 'deep';
  hasAttachments: boolean;
  bypassPrimary: boolean;
}): { primaryModel: string; fallbackModel: string | null } {
  if (params.complexity === 'simple' && !params.hasAttachments) {
    return {
      primaryModel: GEMINI_FAST_MODEL,
      fallbackModel: params.bypassPrimary ? null : GEMINI_MODEL,
    };
  }
  if (params.bypassPrimary) {
    return {
      primaryModel: GEMINI_FALLBACK_MODEL,
      fallbackModel: null,
    };
  }
  return {
    primaryModel: GEMINI_MODEL,
    fallbackModel: GEMINI_FALLBACK_MODEL,
  };
}

const tutorResponseCache = new TtlCache<{ text: string; model: string; intent: TutorIntentType }>({
  maxEntries: 200,
  defaultTtlMs: 5 * 60_000,
});

const titleCache = new TtlCache<string>({
  maxEntries: 500,
  defaultTtlMs: 60 * 60_000,
});

function buildGeminiContents(messages: OptimizableChatMessage[]) {
  return messages
    .map((msg) => {
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

      if (msg.attachments && msg.attachments.length > 0) {
        for (const att of msg.attachments) {
          if ((att.kind === 'image' || att.kind === 'pdf') && att.dataBase64) {
            parts.push({
              inlineData: {
                mimeType: att.mimeType,
                data: att.dataBase64,
              },
            });
          } else if (att.kind === 'document' && att.textContent) {
            parts.push({
              text: `[Attached document: ${att.name}]\n\`\`\`\n${att.textContent.slice(0, 16000)}\n\`\`\``,
            });
          }
        }
      }

      if (msg.content) {
        parts.push({ text: msg.content });
      }

      if (parts.length === 0) return null;

      return {
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
}

export async function generatePersonalTutorResponse(params: {
  student: StudentContext;
  subject: string;
  projectContext?: string;
  activePlugins: string[];
  messages: TutorChatMessageInput[];
}): Promise<TutorChatResponseResult> {
  const latestRawUserText =
    [...params.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const classifiedIntent = classifyTutorIntent(latestRawUserText, params.subject);
  const optimized = optimizeChatHistory(
    params.messages,
    classifiedIntent.complexity === 'simple'
      ? { maxMessages: 6, maxTotalChars: 4_500, maxHistoricalMessageChars: 800 }
      : undefined
  );
  const canUseCache = !optimized.hasAttachments;
  const cacheKey = canUseCache
    ? buildChatCacheKey({
        uid: params.student.uid,
        subject: params.subject,
        persona: params.student.persona,
        preferredStyle: params.student.preferredStyle,
        preferredLanguage: params.student.preferredLanguage,
        educationLevel: params.student.educationLevel,
        projectContext: params.projectContext ?? '',
        activePlugins: params.activePlugins,
        messages: optimized.messages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      })
    : '';

  if (canUseCache && cacheKey) {
    const cached = tutorResponseCache.get(cacheKey);
    if (cached) {
      return {
        text: cached.text,
        model: cached.model,
        usedFallback: false,
        intent: cached.intent || classifiedIntent.primaryIntent,
        cached: true,
        geminiMs: 0,
        historyOriginal: optimized.originalCount,
        historySent: optimized.keptCount,
      };
    }
  }

  const ai = getGeminiClient();
  const systemInstruction = buildConciseTutorSystemPrompt({
    student: params.student,
    subject: params.subject,
    projectContext: params.projectContext,
    activePlugins: params.activePlugins,
    intent: classifiedIntent,
  });
  const contents = buildGeminiContents(optimized.messages);

  const { primaryModel, fallbackModel } = selectTutorModels({
    complexity: classifiedIntent.complexity,
    hasAttachments: optimized.hasAttachments,
    bypassPrimary: shouldBypassPrimaryStream(),
  });

  const geminiStartedAt = performance.now();
  let usedModel = primaryModel;
  let usedFallback = primaryModel !== GEMINI_MODEL && classifiedIntent.complexity !== 'simple';
  let response: GenerateContentResponse;

  try {
    response = await withGeminiRetry(
      () =>
        ai.models.generateContent({
          model: primaryModel,
          contents,
          config: {
            systemInstruction,
            ...(primaryModel === GEMINI_MODEL
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        }),
      fallbackModel ? 1 : 2
    );
    if (primaryModel === GEMINI_MODEL) {
      markPrimaryStreamHealthy();
    }
  } catch (err) {
    if (!fallbackModel || !isModelUnavailableError(err)) {
      throw err;
    }
    if (primaryModel === GEMINI_MODEL) {
      markPrimaryStreamUnhealthy(err instanceof Error ? err.message : String(err));
    }
    usedModel = fallbackModel;
    usedFallback = true;
    response = await withGeminiRetry(
      () =>
        ai.models.generateContent({
          model: fallbackModel,
          contents,
          config: {
            systemInstruction,
            ...(fallbackModel === GEMINI_MODEL
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        }),
      2
    );
  }

  const geminiMs = Math.round(performance.now() - geminiStartedAt);
  const text = (response.text ?? '').trim();

  if (canUseCache && cacheKey && text) {
    tutorResponseCache.set(cacheKey, {
      text,
      model: usedModel,
      intent: classifiedIntent.primaryIntent,
    });
  }

  return {
    text,
    model: usedModel,
    usedFallback,
    intent: classifiedIntent.primaryIntent,
    cached: false,
    geminiMs,
    historyOriginal: optimized.originalCount,
    historySent: optimized.keptCount,
  };
}

export async function streamPersonalTutorResponse(params: {
  student: StudentContext;
  subject: string;
  projectContext?: string;
  activePlugins: string[];
  messages: TutorChatMessageInput[];
  requestId?: string;
  signal?: AbortSignal;
  onIntent?: (intent: TutorIntentType) => void;
  onChunk: (text: string) => void;
}): Promise<TutorStreamResult> {
  const latestRawUserText =
    [...params.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const classifiedIntent = classifyTutorIntent(latestRawUserText, params.subject);
  params.onIntent?.(classifiedIntent.primaryIntent);

  const optimized = optimizeChatHistory(
    params.messages,
    classifiedIntent.complexity === 'simple'
      ? { maxMessages: 6, maxTotalChars: 4_500, maxHistoricalMessageChars: 800 }
      : undefined
  );
  const canUseCache = !optimized.hasAttachments;
  const cacheKey = canUseCache
    ? buildChatCacheKey({
        uid: params.student.uid,
        subject: params.subject,
        persona: params.student.persona,
        preferredStyle: params.student.preferredStyle,
        preferredLanguage: params.student.preferredLanguage,
        educationLevel: params.student.educationLevel,
        projectContext: params.projectContext ?? '',
        activePlugins: params.activePlugins,
        messages: optimized.messages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      })
    : '';

  if (canUseCache && cacheKey) {
    const cached = tutorResponseCache.get(cacheKey);
    if (cached) {
      params.onChunk(cached.text);
      return {
        text: cached.text,
        model: cached.model,
        usedFallback: false,
        intent: cached.intent || classifiedIntent.primaryIntent,
        cached: true,
        ttftMs: 0,
        geminiMs: 0,
        historyOriginal: optimized.originalCount,
        historySent: optimized.keptCount,
      };
    }
  }

  if (params.signal?.aborted) {
    throw new Error('USER_CANCELLED');
  }

  const ai = getGeminiClient();
  const systemInstruction = buildConciseTutorSystemPrompt({
    student: params.student,
    subject: params.subject,
    projectContext: params.projectContext,
    activePlugins: params.activePlugins,
    intent: classifiedIntent,
  });
  const contents = buildGeminiContents(optimized.messages);

  const PRIMARY_FIRST_CHUNK_TIMEOUT_MS = 5_500;
  const FAST_FIRST_CHUNK_TIMEOUT_MS = 12_000;
  const STREAM_IDLE_CHUNK_TIMEOUT_MS = 15_000;

  function raceWithAbortAndDeadline<T>(
    promise: Promise<T>,
    deadlineMs: number,
    label: string
  ): Promise<T> {
    if (params.signal?.aborted) {
      return Promise.reject(new Error('USER_CANCELLED'));
    }
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        params.signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('USER_CANCELLED'));
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error(`STREAM_TIMEOUT: ${label}`));
      }, Math.max(250, deadlineMs));

      params.signal?.addEventListener('abort', onAbort, { once: true });

      promise.then(
        (val) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(val);
        },
        (err) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        }
      );
    });
  }

  const { primaryModel, fallbackModel } = selectTutorModels({
    complexity: classifiedIntent.complexity,
    hasAttachments: optimized.hasAttachments,
    bypassPrimary: shouldBypassPrimaryStream(),
  });

  const startedAt = performance.now();
  let ttftMs: number | null = null;
  let usedModel = primaryModel;
  let usedFallback =
    primaryModel !== GEMINI_MODEL && classifiedIntent.complexity !== 'simple';
  let fullText = '';

  const consumeModelStream = async (model: string, retryAttempts: number) => {
    const firstChunkTimeoutMs =
      model === GEMINI_MODEL && fallbackModel !== null
        ? PRIMARY_FIRST_CHUNK_TIMEOUT_MS
        : FAST_FIRST_CHUNK_TIMEOUT_MS;
    const openStartedAt = performance.now();

    const stream = await raceWithAbortAndDeadline(
      withGeminiRetry(
        () =>
          ai.models.generateContentStream({
            model,
            contents,
            config: {
              systemInstruction,
              ...(model === GEMINI_MODEL
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            },
          }),
        retryAttempts
      ),
      firstChunkTimeoutMs,
      `openStream(${model})`
    );

    const iterator = stream[Symbol.asyncIterator]();
    let gotAnyChunk = false;
    try {
      while (true) {
        if (params.signal?.aborted) {
          throw new Error('USER_CANCELLED');
        }
        const elapsedSinceOpen = performance.now() - openStartedAt;
        const remainingFirstChunkMs = Math.max(600, firstChunkTimeoutMs - elapsedSinceOpen);
        const timeoutMs = gotAnyChunk ? STREAM_IDLE_CHUNK_TIMEOUT_MS : remainingFirstChunkMs;
        const step = await raceWithAbortAndDeadline(
          iterator.next(),
          timeoutMs,
          `streamChunk(${model})`
        );
        if (step.done) break;
        const c = step.value as GenerateContentResponse;
        if (c.text) {
          if (ttftMs === null) {
            ttftMs = Math.round(performance.now() - startedAt);
          }
          gotAnyChunk = true;
          fullText += c.text;
          params.onChunk(c.text);
        }
      }
      if (model === GEMINI_MODEL && gotAnyChunk) {
        markPrimaryStreamHealthy();
      }
    } finally {
      if (typeof iterator.return === 'function') {
        void iterator.return(undefined).catch(() => {});
      }
    }
  };

  try {
    // Only 1 attempt on primary when a fast fallback exists so stalls fail over immediately
    await consumeModelStream(primaryModel, fallbackModel ? 1 : 2);
  } catch (primaryErr) {
    if (params.signal?.aborted || fullText.length > 0 || !isModelUnavailableError(primaryErr)) {
      throw primaryErr;
    }

    if (primaryModel === GEMINI_MODEL) {
      markPrimaryStreamUnhealthy(
        primaryErr instanceof Error ? primaryErr.message : String(primaryErr)
      );
    }

    const secondaryModel = fallbackModel || primaryModel;
    usedModel = secondaryModel;
    usedFallback = true;

    try {
      await consumeModelStream(secondaryModel, 2);
    } catch (fallbackStreamErr) {
      if (
        params.signal?.aborted ||
        fullText.length > 0 ||
        !isModelUnavailableError(fallbackStreamErr)
      ) {
        throw fallbackStreamErr;
      }

      // Single bounded non-stream recovery attempt if streaming itself stalls on fallback
      const nonStreamFallback = await raceWithAbortAndDeadline(
        withGeminiRetry(
          () =>
            ai.models.generateContent({
              model: secondaryModel,
              contents,
              config: {
                systemInstruction,
                ...(secondaryModel === GEMINI_MODEL
                  ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                  : {}),
              },
            }),
          2
        ),
        14_000,
        `nonStreamFallback(${secondaryModel})`
      );
      const recoveredText = (nonStreamFallback.text ?? '').trim();
      if (!recoveredText) {
        throw fallbackStreamErr;
      }
      if (ttftMs === null) {
        ttftMs = Math.round(performance.now() - startedAt);
      }
      fullText = recoveredText;
      params.onChunk(recoveredText);
    }
  }

  let trimmed = fullText.trim();
  if (!trimmed) {
    if (params.signal?.aborted) {
      throw new Error('USER_CANCELLED');
    }
    const recoveryModel =
      usedModel === GEMINI_MODEL ? GEMINI_FALLBACK_MODEL : usedModel;
    const nonStreamResp = await raceWithAbortAndDeadline(
      withGeminiRetry(
        () =>
          ai.models.generateContent({
            model: recoveryModel,
            contents,
            config: {
              systemInstruction,
            },
          }),
        2
      ),
      14_000,
      `emptyRecovery(${recoveryModel})`
    );
    const recovered = (nonStreamResp.text ?? '').trim();
    if (!recovered) {
      throw new Error('EMPTY_RESPONSE: The AI model returned an empty response. Please try again.');
    }
    if (ttftMs === null) {
      ttftMs = Math.round(performance.now() - startedAt);
    }
    usedModel = recoveryModel;
    fullText = recovered;
    trimmed = recovered;
    params.onChunk(recovered);
  }

  const geminiMs = Math.round(performance.now() - startedAt);
  if (canUseCache && cacheKey && trimmed) {
    tutorResponseCache.set(cacheKey, {
      text: trimmed,
      model: usedModel,
      intent: classifiedIntent.primaryIntent,
    });
  }

  return {
    text: fullText,
    model: usedModel,
    usedFallback,
    intent: classifiedIntent.primaryIntent,
    cached: false,
    ttftMs: ttftMs ?? geminiMs,
    geminiMs,
    historyOriginal: optimized.originalCount,
    historySent: optimized.keptCount,
  };
}

export async function generateConversationTitle(params: {
  firstMessage: string;
  subject: string;
  attachments?: TitleAttachmentSummary[];
}): Promise<string> {
  const attachments = params.attachments ?? [];
  const hasImageData = attachments.some((a) => a.kind === 'image' && Boolean(a.dataBase64));
  const attachmentSignature = attachments
    .map((a) => `${a.kind}:${a.name}:${(a.textExcerpt ?? '').slice(0, 60)}`)
    .join('|');

  const cacheKey = !hasImageData
    ? buildTitleCacheKey({
        firstMessage: params.firstMessage,
        subject: params.subject,
        attachmentSignature,
      })
    : '';

  if (cacheKey) {
    const cachedTitle = titleCache.get(cacheKey);
    if (cachedTitle) return cachedTitle;
  }

  const contextSections = [
    params.firstMessage.trim()
      ? `First student message:\n${params.firstMessage.trim().slice(0, 800)}`
      : '',
    attachments.length > 0
      ? `Attached files:\n${attachments
          .map(
            (a) =>
              `- ${a.name} (${a.kind})${a.textExcerpt ? `\nExcerpt:\n${a.textExcerpt.slice(0, 450)}` : ''}`
          )
          .join('\n')}`
      : '',
    params.subject && params.subject.toLowerCase() !== 'general studies'
      ? `Active subject (secondary hint only — prioritize the actual message topic): ${params.subject}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  for (const att of attachments) {
    if (att.kind === 'image' && att.dataBase64) {
      parts.push({
        inlineData: {
          mimeType: att.mimeType || 'image/png',
          data: att.dataBase64,
        },
      });
      break;
    }
  }
  parts.push({
    text: `Create a short, natural 3 to 7 word topic title for this tutoring conversation:\n\n${contextSections}`,
  });

  const systemInstruction =
    'You generate concise 3 to 7 word titles for student tutoring conversations based primarily on the student first message and any attached file or image. ' +
    'Use simple, natural Title Case. ' +
    'Do NOT include quotation marks, emojis, markdown, trailing punctuation, or generic labels such as "New Conversation", "AI Chat", "General Discussion", "New Chat", or "Study Session". ' +
    'Do NOT force an unrelated subject name if the student asks about a different topic. ' +
    'Return ONLY the title text.';

  const ai = getGeminiClient();
  let response: GenerateContentResponse;
  try {
    response = await withGeminiRetry(() =>
      ai.models.generateContent({
        model: GEMINI_FAST_MODEL,
        contents: parts.length === 1 && 'text' in parts[0] ? parts[0].text : { parts },
        config: {
          systemInstruction,
        },
      })
    );
  } catch {
    response = await withGeminiRetry(() =>
      ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: parts.length === 1 && 'text' in parts[0] ? parts[0].text : { parts },
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      })
    );
  }

  const sanitized = sanitizeGeneratedTitle(response.text ?? '', params.subject);
  const title =
    sanitized ||
    buildFallbackChatTitle({
      firstMessage: params.firstMessage,
      subject: params.subject,
      attachments,
    });

  if (cacheKey && title) {
    titleCache.set(cacheKey, title);
  }
  return title;
}

export interface VisualIntentPlan {
  shouldFetchReferenceImages: boolean;
  imageQueries: string[];
}

const VISUAL_SECONDARY_CHECK_RE =
  /\b(image|images|picture|pictures|photo|photos|illustration|visual|structure|anatomy|organ|topolog|cycle|system|hardware|circuit|molecule|chromosome|galaxy|planet|volcano|how\s+does\s+.+\s+look)\b/i;

const visualIntentCache = new TtlCache<VisualIntentPlan>({
  maxEntries: 300,
  defaultTtlMs: 30 * 60_000,
});

export async function analyzeVisualIntentWithGemini(params: {
  prompt: string;
  subject: string;
  deterministicIntent: ReturnType<typeof classifyTutorIntent>;
}): Promise<VisualIntentPlan> {
  const { prompt, subject, deterministicIntent } = params;
  const trimmed = (prompt || '').trim();
  const fallbackQueries = deterministicIntent.imageQuery ? [deterministicIntent.imageQuery] : [];

  // Skip LLM classification for non-visual, simple Q&A, pure Mermaid diagrams,
  // or text/code/math queries that do not suggest physical/visual entities.
  if (
    trimmed.length < 5 ||
    (deterministicIntent.shouldGenerateDiagram && !deterministicIntent.shouldFetchReferenceImages) ||
    (!deterministicIntent.shouldFetchReferenceImages && !VISUAL_SECONDARY_CHECK_RE.test(trimmed)) ||
    (deterministicIntent.primaryIntent === 'simple_qa' &&
      !deterministicIntent.shouldFetchReferenceImages)
  ) {
    return {
      shouldFetchReferenceImages: false,
      imageQueries: [],
    };
  }

  const cacheKey = `${subject.trim().toLowerCase()}::${trimmed.toLowerCase()}`;
  const cached = visualIntentCache.get(cacheKey);
  if (cached) return cached;

  if (!getGeminiApiKey()) {
    return {
      shouldFetchReferenceImages: deterministicIntent.shouldFetchReferenceImages,
      imageQueries: fallbackQueries,
    };
  }

  try {
    const ai = getGeminiClient();
    const response = await Promise.race([
      ai.models.generateContent({
        model: GEMINI_FAST_MODEL,
        contents: `Student question (${subject || 'General Studies'}): "${trimmed.slice(0, 600)}"`,
        config: {
          systemInstruction:
            'Decide whether fetching real educational reference images/diagrams from Wikimedia Commons or Web Image Search helps answer this student query. ' +
            'Return needsReferenceImages=true when the user asks for an image/picture/visual/labelled illustration/structure OR when a concrete physical/biological/hardware/network-topology diagram adds major clarity. ' +
            'Return needsReferenceImages=false for short factual definitions ("What is TCP?"), pure code/math problems, or pure software flowcharts/layer models handled by inline Mermaid diagrams. ' +
            'When needsReferenceImages=true, output 1 to 2 clean, specific English search phrases ideal for Wikimedia Commons (e.g. "human heart anatomy labeled diagram", "photosynthesis chloroplast diagram", "computer network topologies diagram", "CPU block diagram architecture", "human digestive system diagram").',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              needsReferenceImages: { type: Type.BOOLEAN },
              imageSearchQueries: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['needsReferenceImages', 'imageSearchQueries'],
          },
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Visual intent timeout')), 3500)
      ),
    ]);

    const parsed = JSON.parse(response.text || '{}') as {
      needsReferenceImages?: boolean;
      imageSearchQueries?: unknown[];
    };

    const llmQueries = Array.isArray(parsed.imageSearchQueries)
      ? parsed.imageSearchQueries
          .filter((q): q is string => typeof q === 'string' && q.trim().length >= 2)
          .map((q) => q.trim().slice(0, 90))
          .slice(0, 2)
      : [];

    const shouldFetch =
      deterministicIntent.shouldFetchReferenceImages || Boolean(parsed.needsReferenceImages);
    const mergedQueries = shouldFetch
      ? Array.from(new Set([...llmQueries, ...fallbackQueries])).slice(0, 3)
      : [];

    const plan: VisualIntentPlan = {
      shouldFetchReferenceImages: shouldFetch && mergedQueries.length > 0,
      imageQueries: mergedQueries,
    };
    visualIntentCache.set(cacheKey, plan);
    return plan;
  } catch {
    return {
      shouldFetchReferenceImages: deterministicIntent.shouldFetchReferenceImages,
      imageQueries: fallbackQueries,
    };
  }
}

