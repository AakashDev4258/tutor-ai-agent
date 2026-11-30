import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { ThinkingLevel, Type } from '@google/genai';
import { AgentOrchestrator } from './server/agents/orchestrator.ts';
import type { StudentContext } from './server/agents/types.ts';
import {
  fetchEducationalReferenceImages,
  getImageProvidersStatus,
} from './server/services/referenceImageService.ts';
import {
  aiRateLimiter,
  getSupabaseAdminClient,
  getSupabaseConfigSummary,
  getSupabaseEnv,
  isSupabaseServerConfigured,
  requireSupabaseAuth,
} from './server/supabaseAuthMiddleware.ts';
import type { AuthenticatedRequest } from './server/supabaseAuthMiddleware.ts';
import {
  ALLOWED_STORAGE_BUCKETS,
  isAllowedStorageBucket,
  isSafeOwnedObjectPath,
  parseStorageRef,
} from './server/storageHelpers.ts';
import {
  formatGeminiError,
  GEMINI_FALLBACK_MODEL,
  GEMINI_FAST_MODEL,
  GEMINI_MODEL,
  generateStructuredJson,
  getGeminiApiKey,
  getGeminiClient,
  getPrimaryStreamCircuitState,
  isModelUnavailableError,
  markPrimaryStreamHealthy,
  markPrimaryStreamUnhealthy,
  shouldBypassPrimaryStream,
  withGeminiRetry,
} from './server/geminiClient.ts';
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  sanitizeProgressAttemptsInput,
  validateDiagnosticEvaluationPayload,
  validateExamEvaluationPayload,
  validateIncomingAttachment,
  validateIncomingAudioPayload,
  validateIncomingFeedbackPayload,
  validateIncomingQuizPayload,
  validateIncomingTitlePayload,
} from './server/validation.ts';
import type { ValidatedAttachment } from './server/validation.ts';
import { classifyTutorIntent } from './src/utils/tutorIntent.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

let lastGeminiProbeAt = 0;
let cachedSupabaseProbe: { at: number; data: Record<string, unknown> } | null = null;
const SUPABASE_PROBE_CACHE_MS = 10_000;

const BUCKET_MIME_TYPES: Record<(typeof ALLOWED_STORAGE_BUCKETS)[number], string[]> = {
  'student-uploads': [
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'text/plain',
    'text/markdown',
    'text/csv',
    'text/html',
    'text/css',
    'text/javascript',
    'application/json',
  ],
  'chat-wallpapers': ['image/jpeg', 'image/png', 'image/webp'],
  'profile-avatars': ['image/jpeg', 'image/png', 'image/webp'],
};

const REQUIRED_TABLES = [
  'profiles',
  'conversations',
  'messages',
  'assessments',
  'study_plans',
  'exam_attempts',
  'student_progress',
  'user_preferences',
  'study_projects',
  'study_artifacts',
  'code_snippets',
] as const;

async function ensurePrivateStorageBuckets(): Promise<void> {
  const { url, serviceRoleKey } = getSupabaseEnv();
  if (!url || !serviceRoleKey) return;
  try {
    const admin = getSupabaseAdminClient();
    const { data: buckets, error } = await admin.storage.listBuckets();
    if (error) {
      console.warn('Supabase bucket check skipped:', error.message);
      return;
    }
    const existing = new Set((buckets ?? []).map((b) => b.id || b.name));
    for (const bucketId of ALLOWED_STORAGE_BUCKETS) {
      if (!existing.has(bucketId)) {
        const { error: createErr } = await admin.storage.createBucket(bucketId, {
          public: false,
          fileSizeLimit: 10 * 1024 * 1024,
          allowedMimeTypes: BUCKET_MIME_TYPES[bucketId],
        });
        if (createErr) {
          console.warn(`Could not auto-create bucket ${bucketId}:`, createErr.message);
        } else {
          console.log(`Created private Supabase Storage bucket: ${bucketId}`);
        }
      }
    }
  } catch (err) {
    console.warn('Supabase storage bucket initialization warning:', err instanceof Error ? err.message : err);
  }
}

function normalizeStudentContext(
  raw: unknown,
  authUid: string,
  authName: string
): StudentContext {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    uid: authUid,
    name: typeof s.name === 'string' && s.name.trim() ? s.name.trim().slice(0, 100) : authName || 'Student',
    educationLevel: typeof s.educationLevel === 'string' ? s.educationLevel.slice(0, 80) : 'University',
    preferredStyle: typeof s.preferredStyle === 'string' ? s.preferredStyle.slice(0, 80) : 'Step-by-step & clear',
    preferredLanguage: typeof s.preferredLanguage === 'string' ? s.preferredLanguage.slice(0, 60) : 'English',
    persona: typeof s.persona === 'string' ? s.persona.slice(0, 60) : 'Adaptive Tutor',
    subjects: Array.isArray(s.subjects) ? s.subjects.filter((x): x is string => typeof x === 'string').slice(0, 20) : [],
    learningGoals: typeof s.learningGoals === 'string' ? s.learningGoals.slice(0, 1000) : '',
    strengths: Array.isArray(s.strengths) ? s.strengths.filter((x): x is string => typeof x === 'string').slice(0, 20) : [],
    weaknesses: Array.isArray(s.weaknesses) ? s.weaknesses.filter((x): x is string => typeof x === 'string').slice(0, 20) : [],
    recommendedFocus: typeof s.recommendedFocus === 'string' ? s.recommendedFocus.slice(0, 1000) : undefined,
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20mb' }));

  // Baseline security headers (preserve iframe embeddability for AI Studio preview)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');

    const origin = req.headers.origin;
    if (origin && req.path.startsWith('/api/')) {
      const allowedHost = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host || '';
      const configuredAppUrl = (process.env.APP_URL || '').trim();
      let isAllowedOrigin = false;
      try {
        const parsedOrigin = new URL(origin);
        if (allowedHost && parsedOrigin.host === allowedHost) {
          isAllowedOrigin = true;
        } else if (configuredAppUrl && configuredAppUrl !== 'MY_APP_URL') {
          const parsedAppUrl = new URL(configuredAppUrl);
          isAllowedOrigin = parsedOrigin.origin === parsedAppUrl.origin;
        }
      } catch {
        isAllowedOrigin = false;
      }

      if (isAllowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Request-Id');
        res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id');
      }
      if (req.method === 'OPTIONS') {
        res.status(isAllowedOrigin ? 204 : 403).end();
        return;
      }
    }
    next();
  });

  void ensurePrivateStorageBuckets();

  app.get('/api/health', async (req, res) => {
    const supabaseDetails = getSupabaseConfigSummary();
    const probeMode = typeof req.query.probe === 'string' ? req.query.probe : '';
    const base = {
      ok: true,
      auth: 'supabase',
      agents: 5,
      geminiModel: GEMINI_MODEL,
      geminiConfigured: Boolean(getGeminiApiKey()),
      supabaseConfigured: isSupabaseServerConfigured(),
      authProviders: {
        supabase: isSupabaseServerConfigured(),
      },
      imageProviders: getImageProvidersStatus(),
      supabaseDetails,
    };

    if (!probeMode) {
      res.json(base);
      return;
    }

    const probeResult: Record<string, unknown> = {};

    if ((probeMode === '1' || probeMode === 'all') && isSupabaseServerConfigured()) {
      if (cachedSupabaseProbe && Date.now() - cachedSupabaseProbe.at < SUPABASE_PROBE_CACHE_MS) {
        Object.assign(probeResult, cachedSupabaseProbe.data);
      } else {
        const admin = getSupabaseAdminClient();
        const tableStatus: Record<string, { exists: boolean; error?: string }> = {};
        for (const table of REQUIRED_TABLES) {
          const { error } = await admin.from(table).select('id').limit(1);
          tableStatus[table] = error ? { exists: false, error: error.message } : { exists: true };
        }

        const { error: feedbackTableErr } = await admin.from('message_feedback').select('id').limit(1);

        const { data: buckets, error: bucketErr } = await admin.storage.listBuckets();
        const bucketNames = new Set((buckets ?? []).map((b) => b.id || b.name));
        const bucketStatus: Record<string, boolean> = {};
        for (const b of ALLOWED_STORAGE_BUCKETS) {
          bucketStatus[b] = bucketNames.has(b);
        }

        let authAdminOk = false;
        let authAdminError: string | undefined;
        if (supabaseDetails.hasServiceRoleKey) {
          const { error: listErr } = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
          if (listErr) {
            authAdminError = listErr.message;
          } else {
            authAdminOk = true;
          }
        }

        const freshSupabaseProbe = {
          tables: tableStatus,
          optionalTables: {
            message_feedback: feedbackTableErr
              ? { exists: false, error: feedbackTableErr.message }
              : { exists: true },
          },
          storage: {
            ok: !bucketErr,
            error: bucketErr?.message,
            buckets: bucketStatus,
            totalBuckets: (buckets ?? []).length,
          },
          authAdmin: {
            ok: authAdminOk,
            error: authAdminError,
          },
        };
        cachedSupabaseProbe = { at: Date.now(), data: freshSupabaseProbe };
        Object.assign(probeResult, freshSupabaseProbe);
      }
    }

    if (probeMode === 'gemini' || probeMode === 'stream' || probeMode === 'all') {
      if (!getGeminiApiKey()) {
        probeResult.gemini = {
          ok: false,
          model: GEMINI_MODEL,
          error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
        };
      } else if (Date.now() - lastGeminiProbeAt < 10_000) {
        probeResult.gemini = {
          ok: false,
          model: GEMINI_MODEL,
          error: 'Please wait 10 seconds between Gemini health probes.',
        };
      } else {
        lastGeminiProbeAt = Date.now();
        try {
          const ai = getGeminiClient();
          if (probeMode === 'stream') {
            const startedAt = performance.now();
            let chunkCount = 0;
            let textLen = 0;
            let firstChunkMs: number | null = null;
            const bypassedPrimary = shouldBypassPrimaryStream();
            let usedModel = bypassedPrimary ? GEMINI_FALLBACK_MODEL : GEMINI_FAST_MODEL;
            let fallbackUsed = false;

            const runStreamProbe = async (model: string, timeoutMs: number, question: string) => {
              const streamPromise = withGeminiRetry(
                () =>
                  ai.models.generateContentStream({
                    model,
                    contents: [{ role: 'user', parts: [{ text: question }] }],
                    config: {
                      systemInstruction: 'Answer directly from the first word.',
                      ...(model === GEMINI_MODEL
                        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                        : {}),
                    },
                  }),
                1
              );
              const stream = await Promise.race([
                streamPromise,
                new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error('STREAM_TIMEOUT')), timeoutMs)
                ),
              ]);
              const iter = stream[Symbol.asyncIterator]();
              while (true) {
                const step = await Promise.race([
                  iter.next(),
                  new Promise<never>((_, reject) =>
                    setTimeout(() => reject(new Error('STREAM_TIMEOUT')), timeoutMs)
                  ),
                ]);
                if (step.done) break;
                const chunk = step.value;
                if (chunk.text) {
                  chunkCount += 1;
                  textLen += chunk.text.length;
                  if (firstChunkMs === null) {
                    firstChunkMs = Math.round(performance.now() - startedAt);
                  }
                }
              }
            };

            const simpleStartedAt = performance.now();
            await runStreamProbe(GEMINI_FAST_MODEL, 10_000, 'What is SDLC?');
            const simpleTotalMs = Math.round(performance.now() - simpleStartedAt);

            probeResult.gemini = {
              ok: textLen > 0,
              mode: 'stream',
              model: usedModel,
              fallbackUsed,
              chunkCount,
              replyLength: textLen,
              firstChunkMs: firstChunkMs ?? simpleTotalMs,
              totalMs: simpleTotalMs,
              primaryStreamCircuit: getPrimaryStreamCircuitState(),
            };
          } else {
            try {
              const resp = await withGeminiRetry(() =>
                ai.models.generateContent({
                  model: GEMINI_MODEL,
                  contents: 'Reply with OK.',
                  config: {
                    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                  },
                })
              );
              probeResult.gemini = {
                ok: Boolean((resp.text ?? '').trim()),
                model: GEMINI_MODEL,
                primaryModel: GEMINI_MODEL,
                fallbackUsed: false,
                replyLength: (resp.text ?? '').trim().length,
              };
            } catch (primaryErr) {
              if (!isModelUnavailableError(primaryErr)) {
                throw primaryErr;
              }
              const fallbackResp = await withGeminiRetry(() =>
                ai.models.generateContent({
                  model: GEMINI_FALLBACK_MODEL,
                  contents: 'Reply with OK.',
                })
              );
              probeResult.gemini = {
                ok: Boolean((fallbackResp.text ?? '').trim()),
                model: GEMINI_FALLBACK_MODEL,
                primaryModel: GEMINI_MODEL,
                primaryStatus: 503,
                fallbackUsed: true,
                replyLength: (fallbackResp.text ?? '').trim().length,
              };
            }
          }
        } catch (err) {
          const formatted = formatGeminiError(err);
          const rawMsg = (err instanceof Error ? err.message : String(err)).replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]');
          probeResult.gemini = {
            ok: false,
            model: GEMINI_MODEL,
            status: formatted.status,
            error: formatted.message,
            detail: rawMsg.slice(0, 200),
          };
        }
      }
    }

    res.json({
      ...base,
      probe: probeResult,
    });
  });

  // Public Supabase client configuration (URL + anon/publishable key only — never expose service_role or Gemini keys)
  app.get('/api/config/public', (_req, res) => {
    const { url, anonKey } = getSupabaseEnv();
    res.json({
      supabaseUrl: url,
      supabaseAnonKey: anonKey,
    });
  });

  // Protected: Generate signed URL for private Supabase Storage objects owned by the authenticated user
  app.post('/api/storage/signed-url', requireSupabaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!isSupabaseServerConfigured()) {
      res.status(503).json({ error: 'Supabase storage is not configured.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const parsed =
      typeof body.storageRef === 'string'
        ? parseStorageRef(body.storageRef)
        : typeof body.bucket === 'string' && typeof body.path === 'string' && isAllowedStorageBucket(body.bucket)
          ? { bucket: body.bucket, path: body.path }
          : null;

    if (!parsed) {
      res.status(400).json({ error: 'Invalid storage reference or bucket.' });
      return;
    }

    if (!isSafeOwnedObjectPath(parsed.path, req.authUser!.uid)) {
      res.status(403).json({ error: 'Forbidden: you do not own this storage object.' });
      return;
    }

    try {
      const supabase = getSupabaseAdminClient();
      const { data, error } = await supabase.storage
        .from(parsed.bucket)
        .createSignedUrl(parsed.path, 3600);
      if (error || !data?.signedUrl) {
        res.status(404).json({ error: error?.message || 'Unable to generate signed URL.' });
        return;
      }
      res.json({ signedUrl: data.signedUrl });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to create signed URL.',
      });
    }
  });

  // Protected: Delete a private Supabase Storage object owned by the authenticated user
  app.post('/api/storage/delete', requireSupabaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!isSupabaseServerConfigured()) {
      res.status(503).json({ error: 'Supabase storage is not configured.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const parsed =
      typeof body.storageRef === 'string'
        ? parseStorageRef(body.storageRef)
        : typeof body.bucket === 'string' && typeof body.path === 'string' && isAllowedStorageBucket(body.bucket)
          ? { bucket: body.bucket, path: body.path }
          : null;

    if (!parsed) {
      res.status(400).json({ error: 'Invalid storage reference or bucket.' });
      return;
    }

    if (!isSafeOwnedObjectPath(parsed.path, req.authUser!.uid)) {
      res.status(403).json({ error: 'Forbidden: you do not own this storage object.' });
      return;
    }

    try {
      const supabase = getSupabaseAdminClient();
      const { error } = await supabase.storage.from(parsed.bucket).remove([parsed.path]);
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to delete storage object.',
      });
    }
  });

  // Protected: Server-side file validation (magic bytes + size limits)
  app.post('/api/files/validate', requireSupabaseAuth, (req: AuthenticatedRequest, res) => {
    const result = validateIncomingAttachment(req.body);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({
      valid: true,
      name: result.attachment.name,
      mimeType: result.attachment.mimeType,
      kind: result.attachment.kind,
    });
  });

  // Protected: Retrieve verified educational reference images via official APIs (Wikimedia Commons / Google CSE / Unsplash / Pexels)
  app.post(
    '/api/media/reference-images',
    requireSupabaseAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const queryList: string[] = [];
      if (Array.isArray(body.queries)) {
        for (const q of body.queries) {
          if (typeof q === 'string' && q.trim().length >= 2) {
            queryList.push(q.trim().slice(0, 100));
          }
        }
      }
      if (typeof body.query === 'string' && body.query.trim().length >= 2) {
        queryList.push(body.query.trim().slice(0, 100));
      }
      const uniqueQueries = Array.from(new Set(queryList)).slice(0, 3);
      if (uniqueQueries.length === 0) {
        res.status(400).json({ error: 'A descriptive search query (at least 2 characters) is required.' });
        return;
      }
      const limit =
        typeof body.limit === 'number' && Number.isFinite(body.limit)
          ? Math.max(1, Math.min(4, Math.round(body.limit)))
          : 3;

      try {
        const images = await fetchEducationalReferenceImages(uniqueQueries, limit);
        res.json({ images });
      } catch {
        res.json({ images: [] });
      }
    }
  );

  // Protected: Agent 2 (Personal Tutor Agent) Low-Latency Chat (SSE streaming with fast JSON option)
  app.post(
    '/api/tutor/chat',
    requireSupabaseAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      const requestStartedAt = performance.now();
      const incomingRequestId = req.headers['x-request-id'];
      const requestId =
        typeof incomingRequestId === 'string' && incomingRequestId.trim().length > 0
          ? incomingRequestId.trim().slice(0, 64)
          : crypto.randomUUID();
      res.setHeader('X-Request-Id', requestId);

      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawMessages = Array.isArray(body.messages) ? body.messages : [];
      if (rawMessages.length === 0) {
        res.status(400).json({ error: 'Messages array is required.', code: 'BAD_REQUEST', requestId });
        return;
      }

      const validatedMessages: Array<{
        role: 'user' | 'assistant';
        content: string;
        attachments?: ValidatedAttachment[];
      }> = [];

      for (const m of rawMessages.slice(-16)) {
        if (!m || typeof m !== 'object') continue;
        const msgObj = m as Record<string, unknown>;
        const role = msgObj.role === 'assistant' ? 'assistant' : 'user';
        const content = typeof msgObj.content === 'string' ? msgObj.content.slice(0, 20000) : '';
        const rawAtts = Array.isArray(msgObj.attachments)
          ? msgObj.attachments.slice(0, MAX_ATTACHMENTS_PER_MESSAGE)
          : [];

        const validAtts: ValidatedAttachment[] = [];
        for (const att of rawAtts) {
          const check = validateIncomingAttachment(att);
          if (!check.ok) {
            res.status(400).json({ error: check.error, code: 'BAD_REQUEST', requestId });
            return;
          }
          validAtts.push(check.attachment);
        }

        if (content || validAtts.length > 0) {
          validatedMessages.push({
            role,
            content,
            attachments: validAtts.length > 0 ? validAtts : undefined,
          });
        }
      }

      if (validatedMessages.length === 0) {
        res.status(400).json({ error: 'No valid message content provided.', code: 'BAD_REQUEST', requestId });
        return;
      }

      const student = normalizeStudentContext(
        body.studentContext,
        req.authUser!.uid,
        req.authUser!.name
      );
      const subject = typeof body.subject === 'string' ? body.subject.slice(0, 100) : 'General Studies';
      const projectContext = typeof body.projectContext === 'string' ? body.projectContext.slice(0, 2000) : '';
      const activePlugins = Array.isArray(body.activePlugins)
        ? body.activePlugins.filter((p): p is string => typeof p === 'string').slice(0, 10)
        : [];
      const useStream = body.stream === true;
      const latestUserText =
        [...validatedMessages].reverse().find((m) => m.role === 'user')?.content ?? '';
      const intent = classifyTutorIntent(latestUserText, subject);

      const shouldRunVisualCheck =
        intent.shouldFetchReferenceImages ||
        (!intent.shouldGenerateDiagram &&
          intent.primaryIntent !== 'simple_qa' &&
          /\b(image|images|picture|pictures|photo|photos|illustration|visual|structure|anatomy|organ|topolog|cycle|system|hardware|circuit|molecule|chromosome|galaxy|planet|volcano)\b/i.test(
            latestUserText
          ));

      const visualPlanPromise = shouldRunVisualCheck
        ? AgentOrchestrator.analyzeVisualIntent({
            prompt: latestUserText,
            subject,
            deterministicIntent: intent,
          }).catch(() => ({
            shouldFetchReferenceImages: intent.shouldFetchReferenceImages,
            imageQueries: intent.imageQuery ? [intent.imageQuery] : [],
          }))
        : Promise.resolve({
            shouldFetchReferenceImages: false,
            imageQueries: [] as string[],
          });

      const imagePromise = shouldRunVisualCheck
        ? visualPlanPromise.then((plan) =>
            plan.shouldFetchReferenceImages && plan.imageQueries.length > 0
              ? fetchEducationalReferenceImages(plan.imageQueries, 3).catch(() => [])
              : []
          )
        : Promise.resolve([]);

      if (!useStream) {
        try {
          const [result, referenceImages] = await Promise.all([
            AgentOrchestrator.generateTutorChat({
              student,
              subject,
              projectContext,
              activePlugins,
              messages: validatedMessages,
            }),
            imagePromise,
          ]);
          const totalMs = Math.round((req.authMs ?? 0) + (performance.now() - requestStartedAt));
          console.info(
            `[perf][req=${requestId}] /api/tutor/chat authMs=${req.authMs ?? 0} authCache=${Boolean(req.authCacheHit)} geminiMs=${result.geminiMs} totalMs=${totalMs} model=${result.model} fallback=${Boolean(result.usedFallback)} intent=${result.intent} images=${referenceImages.length} cacheHit=${result.cached} history=${result.historySent}/${result.historyOriginal}`
          );
          res.json({
            requestId,
            text: result.text,
            model: result.model,
            usedFallback: Boolean(result.usedFallback),
            intent: result.intent,
            referenceImages,
            cached: result.cached,
            timings: {
              authMs: req.authMs ?? 0,
              geminiMs: result.geminiMs,
              totalMs,
              historyOriginal: result.historyOriginal,
              historySent: result.historySent,
            },
          });
        } catch (err) {
          const formatted = formatGeminiError(err);
          const totalMs = Math.round((req.authMs ?? 0) + (performance.now() - requestStartedAt));
          console.warn(
            `[perf][req=${requestId}] /api/tutor/chat error code=${formatted.code} status=${formatted.status} totalMs=${totalMs}`
          );
          res.status(formatted.status).json({
            error: formatted.message,
            code: formatted.code,
            requestId,
          });
        }
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const abortController = new AbortController();
      let streamClosed = false;

      const onConnectionClose = () => {
        if (!streamClosed) {
          abortController.abort();
        }
      };
      req.on('close', onConnectionClose);
      res.on('close', onConnectionClose);

      const heartbeatId = setInterval(() => {
        if (!streamClosed && !res.writableEnded) {
          res.write(': ping\n\n');
        }
      }, 7_000);

      // Emit initial intent & loading expectation immediately without blocking text stream
      if (!res.writableEnded) {
        res.write(
          `data: ${JSON.stringify({
            requestId,
            intent: intent.primaryIntent,
            expectingImages: intent.shouldFetchReferenceImages,
            ...(intent.imageQuery ? { imageQueries: [intent.imageQuery] } : {}),
          })}\n\n`
        );
      }

      if (shouldRunVisualCheck) {
        void visualPlanPromise.then((plan) => {
          if (
            !streamClosed &&
            !res.writableEnded &&
            plan.shouldFetchReferenceImages &&
            !intent.shouldFetchReferenceImages
          ) {
            res.write(
              `data: ${JSON.stringify({
                expectingImages: true,
                imageQueries: plan.imageQueries,
              })}\n\n`
            );
          }
        });
      }

      let firstChunkMs: number | null = null;
      try {
        const agentStartedAt = performance.now();
        const streamResult = await AgentOrchestrator.streamTutorChat({
          student,
          subject,
          projectContext,
          activePlugins,
          messages: validatedMessages,
          requestId,
          signal: abortController.signal,
          onChunk: (text) => {
            if (firstChunkMs === null) {
              firstChunkMs = Math.round(performance.now() - requestStartedAt);
            }
            if (!res.writableEnded && !abortController.signal.aborted) {
              res.write(`data: ${JSON.stringify({ text })}\n\n`);
            }
          },
        });

        if (abortController.signal.aborted || res.writableEnded) {
          return;
        }

        let referenceImages: Awaited<typeof imagePromise> = [];
        let imagesPendingAsync = false;
        let resolvedImageQueries: string[] = [];

        if (shouldRunVisualCheck) {
          const plan = await visualPlanPromise;
          if (plan.shouldFetchReferenceImages && plan.imageQueries.length > 0) {
            resolvedImageQueries = plan.imageQueries;
            const raced = await Promise.race([
              imagePromise.then((imgs) => ({ timedOut: false as const, imgs })),
              new Promise<{ timedOut: true }>((resolve) =>
                setTimeout(() => resolve({ timedOut: true }), 2200)
              ),
            ]);
            if (raced.timedOut) {
              imagesPendingAsync = true;
            } else {
              referenceImages = raced.imgs;
            }
          }
        }

        const effectiveIntent =
          referenceImages.length > 0 && intent.primaryIntent === 'detailed_explanation'
            ? 'reference_image'
            : streamResult.intent;

        const agentDispatchMs = Math.round(agentStartedAt - requestStartedAt);
        const totalMs = Math.round((req.authMs ?? 0) + (performance.now() - requestStartedAt));
        console.info(
          `[perf][req=${requestId}] /api/tutor/chat(sse) authMs=${req.authMs ?? 0} authCache=${Boolean(req.authCacheHit)} agentDispatchMs=${agentDispatchMs} ttftMs=${firstChunkMs ?? streamResult.ttftMs} geminiMs=${streamResult.geminiMs} totalMs=${totalMs} model=${streamResult.model} fallback=${streamResult.usedFallback} cached=${streamResult.cached} intent=${effectiveIntent} images=${referenceImages.length} asyncPending=${imagesPendingAsync} history=${streamResult.historySent}/${streamResult.historyOriginal}`
        );

        streamClosed = true;
        if (!res.writableEnded) {
          res.write(
            `data: ${JSON.stringify({
              requestId,
              intent: effectiveIntent,
              model: streamResult.model,
              usedFallback: streamResult.usedFallback,
              expectingImages: imagesPendingAsync,
              ...(imagesPendingAsync ? { imageQueries: resolvedImageQueries } : {}),
              ...(referenceImages.length > 0 ? { referenceImages } : {}),
            })}\n\n`
          );
          res.write(
            `data: ${JSON.stringify({
              done: true,
              requestId,
              model: streamResult.model,
              usedFallback: streamResult.usedFallback,
            })}\n\n`
          );
          res.end();
        }
      } catch (err) {
        streamClosed = true;
        const formatted = formatGeminiError(err);
        const rawDetail = (err instanceof Error ? err.message : String(err)).replace(
          /AIza[0-9A-Za-z_-]+/g,
          '[REDACTED]'
        );
        const totalMs = Math.round((req.authMs ?? 0) + (performance.now() - requestStartedAt));
        if (formatted.code === 'USER_CANCELLED') {
          console.info(`[perf][req=${requestId}] /api/tutor/chat(sse) cancelled totalMs=${totalMs}`);
        } else {
          console.error(
            `[perf][req=${requestId}] /api/tutor/chat(sse) error code=${formatted.code} status=${formatted.status} totalMs=${totalMs} detail=${rawDetail.slice(0, 300)}`
          );
        }
        if (!res.writableEnded) {
          res.write(
            `data: ${JSON.stringify({
              requestId,
              error: formatted.message,
              code: formatted.code,
            })}\n\n`
          );
          res.end();
        }
      } finally {
        streamClosed = true;
        clearInterval(heartbeatId);
        req.off('close', onConnectionClose);
        res.off('close', onConnectionClose);
      }
    }
  );

  // Protected: Transcribe recorded student voice query via gemini-3.5-transcribe fallback
  app.post(
    '/api/tutor/transcribe',
    requireSupabaseAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      const check = validateIncomingAudioPayload(req.body);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      try {
        const ai = getGeminiClient();
        const response = await withGeminiRetry(() =>
          ai.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: check.mimeType,
                    data: check.dataBase64,
                  },
                },
                {
                  text: 'Transcribe the spoken student question accurately into plain text. Return only the spoken words without commentary.',
                },
              ],
            },
          })
        );
        const transcript = (response.text ?? '').trim();
        res.json({ transcript });
      } catch (err) {
        const formatted = formatGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // Protected: Auto-generate meaningful conversation title
  app.post(
    '/api/tutor/title',
    requireSupabaseAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      const startedAt = performance.now();
      const check = validateIncomingTitlePayload(req.body);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      try {
        const title = await AgentOrchestrator.createChatTitle(check.payload);
        console.info(
          `[perf] /api/tutor/title authMs=${req.authMs ?? 0} totalMs=${Math.round(performance.now() - startedAt)}`
        );
        res.json({ title });
      } catch (err) {
        const formatted = formatGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // Protected: Quick inline chat quiz
  app.post(
    '/api/tutor/quiz',
    requireSupabaseAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      const startedAt = performance.now();
      const check = validateIncomingQuizPayload(req.body ?? {});
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      const { topic, context } = check;
      try {
        const quiz = await generateStructuredJson<{
          title: string;
          questions: Array<{
            question: string;
            options: string[];
            correctIndex: number;
            explanation: string;
          }>;
        }>({
          systemInstruction:
            'Create 3 accurate, concise active-recall multiple-choice questions for learners.',
          contents: `Topic: "${topic}".\n${context ? `Context:\n${context}` : ''}`,
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctIndex: { type: Type.INTEGER },
                    explanation: { type: Type.STRING },
                  },
                  required: ['question', 'options', 'correctIndex', 'explanation'],
                },
              },
            },
            required: ['title', 'questions'],
          },
        });
        console.info(
          `[perf] /api/tutor/quiz authMs=${req.authMs ?? 0} totalMs=${Math.round(performance.now() - startedAt)}`
        );
        res.json(quiz);
      } catch (err) {
        const formatted = formatGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // Protected: Agent 1 - Generate Diagnostic Assessment
  app.post(
    '/api/agents/assessment/generate',
    requireSupabaseAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const subject = typeof body.subject === 'string' && body.subject.trim()
        ? body.subject.trim().slice(0, 100)
        : 'Computer Networks';
      const questionCount = typeof body.questionCount === 'number' ? body.questionCount : 5;
      const student = normalizeStudentContext(
        body.studentContext,
        req.authUser!.uid,
        req.authUser!.name
      );

      try {
        const data = await AgentOrchestrator.generateAssessment({
          student,
          subject,
          questionCount,
        });
        res.json(data);
      } catch (err) {
        const formatted = formatGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // Protected: Orchestrated Assessment -> Progress -> Learning Path Planner
  app.post(
    '/api/agents/assessment/evaluate',
    requireSupabaseAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const check = validateDiagnosticEvaluationPayload(body);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }

      const student = normalizeStudentContext(
        body.studentContext,
        req.authUser!.uid,
        req.authUser!.name
      );

      try {
        const result = await AgentOrchestrator.completeAssessmentAndAdaptPlan({
          student,
          subject: check.subject,
          questions: check.questions,
          answers: check.answers,
          existingAttempts: sanitizeProgressAttemptsInput(body.existingAttempts),
          completedTopics: Array.isArray(body.completedTopics)
            ? body.completedTopics.filter((t): t is string => typeof t === 'string').slice(0, 100)
            : [],
          activeStudyPlan: body.activeStudyPlan as Parameters<typeof AgentOrchestrator.completeAssessmentAndAdaptPlan>[0]['activeStudyPlan'],
        });
        res.json(result);
      } catch (err) {
        const formatted = formatGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // Protected: Agent 3 - Learning Path Planner
  app.post(
    '/api/agents/planner/generate',
    requireSupabaseAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const subjects = Array.isArray(body.subjects)
        ? body.subjects.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 15)
        : [];
      if (subjects.length === 0) {
        res.status(400).json({ error: 'At least one subject is required to generate a study plan.' });
        return;
      }

      const topics = Array.isArray(body.topics)
        ? body.topics.filter((t): t is string => typeof t === 'string').slice(0, 30)
        : [];
      const examinationDate = typeof body.examinationDate === 'string' ? body.examinationDate.slice(0, 40) : '';
      const dailyMinutes = typeof body.dailyMinutes === 'number'
        ? Math.max(15, Math.min(720, body.dailyMinutes))
        : 90;
      const weakTopics = Array.isArray(body.weakTopics)
        ? body.weakTopics.filter((w): w is string => typeof w === 'string').slice(0, 20)
        : [];

      const student = normalizeStudentContext(
        body.studentContext,
        req.authUser!.uid,
        req.authUser!.name
      );

      try {
        const plan = await AgentOrchestrator.createStudyPlan({
          student,
          subjects,
          topics,
          examinationDate,
          dailyMinutes,
          weakTopics,
          existingTasks: Array.isArray(body.existingTasks)
            ? (body.existingTasks as Parameters<typeof AgentOrchestrator.createStudyPlan>[0]['existingTasks'])
            : undefined,
        });
        res.json(plan);
      } catch (err) {
        const formatted = formatGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // Protected: Agent 4 - Exam Preparation Generator
  app.post(
    '/api/agents/exam/generate',
    requireSupabaseAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const subject = typeof body.subject === 'string' && body.subject.trim()
        ? body.subject.trim().slice(0, 100)
        : 'Computer Networks';
      const topic = typeof body.topic === 'string' ? body.topic.slice(0, 160) : '';
      const mode = body.mode === 'mock-exam' ? 'mock-exam' : 'quiz';
      const durationMinutes = typeof body.durationMinutes === 'number'
        ? Math.max(5, Math.min(180, body.durationMinutes))
        : undefined;

      const student = normalizeStudentContext(
        body.studentContext,
        req.authUser!.uid,
        req.authUser!.name
      );

      try {
        const exam = await AgentOrchestrator.generateExam({
          student,
          subject,
          topic,
          mode,
          durationMinutes,
        });
        res.json(exam);
      } catch (err) {
        const formatted = formatGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // Protected: Orchestrated Exam Evaluation -> Progress -> Learning Path Planner
  app.post(
    '/api/agents/exam/evaluate',
    requireSupabaseAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const check = validateExamEvaluationPayload(body);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }

      const student = normalizeStudentContext(
        body.studentContext,
        req.authUser!.uid,
        req.authUser!.name
      );

      try {
        const result = await AgentOrchestrator.submitExamAndOrchestrate({
          student,
          subject: check.subject,
          questions: check.questions,
          answers: check.answers,
          existingAttempts: sanitizeProgressAttemptsInput(body.existingAttempts),
          completedTopics: Array.isArray(body.completedTopics)
            ? body.completedTopics.filter((t): t is string => typeof t === 'string').slice(0, 100)
            : [],
          activeStudyPlan: body.activeStudyPlan as Parameters<typeof AgentOrchestrator.submitExamAndOrchestrate>[0]['activeStudyPlan'],
        });
        res.json(result);
      } catch (err) {
        const formatted = formatGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // Protected: Agent 5 - Progress Evaluation
  app.post(
    '/api/agents/progress/evaluate',
    requireSupabaseAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const student = normalizeStudentContext(
        body.studentContext,
        req.authUser!.uid,
        req.authUser!.name
      );
      const completedTopics = Array.isArray(body.completedTopics)
        ? body.completedTopics.filter((t): t is string => typeof t === 'string').slice(0, 100)
        : [];
      const attempts = sanitizeProgressAttemptsInput(body.attempts);
      const rawPct = body.studyPlanCompletionPct;
      const studyPlanCompletionPct =
        typeof rawPct === 'number' && Number.isFinite(rawPct)
          ? Math.max(0, Math.min(100, Math.round(rawPct)))
          : 0;

      try {
        const result = await AgentOrchestrator.syncProgressAndRecommend({
          student,
          completedTopics,
          attempts,
          studyPlanCompletionPct,
        });
        res.json(result);
      } catch (err) {
        const formatted = formatGeminiError(err);
        res.status(formatted.status).json({ error: formatted.message });
      }
    }
  );

  // Protected: Persist student feedback on an AI tutor message
  app.post(
    '/api/tutor/feedback',
    requireSupabaseAuth,
    aiRateLimiter,
    async (req: AuthenticatedRequest, res) => {
      const check = validateIncomingFeedbackPayload(req.body);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }

      const uid = req.authUser!.uid;
      const { messageId, conversationId, category, description, messageExcerpt, subject } =
        check.feedback;
      const feedbackId = `fb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      if (!isSupabaseServerConfigured()) {
        res.status(503).json({ error: 'Feedback storage is not configured.' });
        return;
      }

      try {
        const admin = getSupabaseAdminClient();
        const { error: insertErr } = await admin.from('message_feedback').insert({
          id: feedbackId,
          user_id: uid,
          conversation_id: conversationId || null,
          message_id: messageId,
          category,
          description,
          message_excerpt: messageExcerpt,
        });

        if (!insertErr) {
          res.status(201).json({ ok: true, id: feedbackId });
          return;
        }

        // Graceful fallback if 002_message_feedback.sql migration has not been applied yet
        const errCode = (insertErr as { code?: string }).code;
        if (errCode === '42P01' || errCode === 'PGRST205') {
          const { data: profData, error: profFetchErr } = await admin
            .from('profiles')
            .select('learning_preferences')
            .eq('id', uid)
            .maybeSingle();
          if (profFetchErr) {
            res.status(500).json({ error: 'Failed to store feedback.' });
            return;
          }
          const existingPrefs =
            profData &&
            typeof profData.learning_preferences === 'object' &&
            profData.learning_preferences !== null
              ? { ...(profData.learning_preferences as Record<string, unknown>) }
              : {};
          const existingHistory = Array.isArray(existingPrefs.feedbackHistory)
            ? existingPrefs.feedbackHistory
            : [];
          const nextEntry = {
            id: feedbackId,
            messageId,
            conversationId,
            subject,
            category,
            description,
            messageExcerpt,
            createdAt: new Date().toISOString(),
          };
          existingPrefs.feedbackHistory = [nextEntry, ...existingHistory].slice(0, 50);

          const { error: profUpdateErr } = await admin
            .from('profiles')
            .update({ learning_preferences: existingPrefs })
            .eq('id', uid);
          if (profUpdateErr) {
            res.status(500).json({ error: 'Failed to store feedback.' });
            return;
          }
          res.status(201).json({ ok: true, id: feedbackId, fallbackStored: true });
          return;
        }

        res.status(500).json({ error: insertErr.message || 'Failed to save feedback.' });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to submit feedback right now.',
        });
      }
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tutor AI Agent server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
