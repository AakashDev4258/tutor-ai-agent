export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ATTACHMENTS_PER_MESSAGE = 6;

export interface ValidatedAttachment {
  name: string;
  mimeType: string;
  kind: 'image' | 'pdf' | 'document';
  dataBase64?: string;
  textContent?: string;
  storageUrl?: string;
}

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png']);

function detectBinarySignature(buffer: Buffer): 'jpeg' | 'png' | 'pdf' | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return 'pdf';
  }
  return null;
}

export function sanitizeFilename(name: string): string {
  const base = name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);
  return base || 'upload';
}

export function validateIncomingAttachment(raw: unknown): {
  ok: true;
  attachment: ValidatedAttachment;
} | {
  ok: false;
  error: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Malformed attachment payload.' };
  }

  const obj = raw as Record<string, unknown>;
  const name = sanitizeFilename(typeof obj.name === 'string' ? obj.name : 'file');
  const declaredMime = typeof obj.mimeType === 'string' ? obj.mimeType.toLowerCase() : '';
  const rawStorageUrl = typeof obj.storageUrl === 'string' ? obj.storageUrl.trim() : '';
  const storageUrl =
    (rawStorageUrl.startsWith('https://') || rawStorageUrl.startsWith('sb://')) &&
    !/\s/.test(rawStorageUrl)
      ? rawStorageUrl.slice(0, 2048)
      : undefined;

  if (typeof obj.dataBase64 === 'string' && obj.dataBase64.length > 0) {
    const buffer = Buffer.from(obj.dataBase64, 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_FILE_BYTES) {
      return { ok: false, error: `File "${name}" exceeds the 10 MB limit or is empty.` };
    }

    const sig = detectBinarySignature(buffer);
    if (sig === 'jpeg' && (ALLOWED_IMAGE_MIME.has(declaredMime) || declaredMime === '')) {
      return {
        ok: true,
        attachment: {
          name,
          mimeType: 'image/jpeg',
          kind: 'image',
          dataBase64: obj.dataBase64,
          storageUrl,
        },
      };
    }
    if (sig === 'png' && (ALLOWED_IMAGE_MIME.has(declaredMime) || declaredMime === '')) {
      return {
        ok: true,
        attachment: {
          name,
          mimeType: 'image/png',
          kind: 'image',
          dataBase64: obj.dataBase64,
          storageUrl,
        },
      };
    }
    if (sig === 'pdf') {
      return {
        ok: true,
        attachment: {
          name,
          mimeType: 'application/pdf',
          kind: 'pdf',
          dataBase64: obj.dataBase64,
          storageUrl,
        },
      };
    }

    return {
      ok: false,
      error: `File "${name}" failed signature verification. Allowed binary types: JPG, JPEG, PNG, PDF.`,
    };
  }

  if (typeof obj.textContent === 'string') {
    const allowedTextExts = new Set([
      'txt', 'md', 'py', 'js', 'ts', 'tsx', 'jsx', 'json', 'csv', 'html', 'css', 'sql', 'c', 'cpp', 'java',
    ]);
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    const isAllowedMime =
      declaredMime === '' ||
      declaredMime.startsWith('text/') ||
      declaredMime === 'application/json' ||
      declaredMime === 'application/javascript' ||
      declaredMime === 'application/typescript';

    if (!isAllowedMime || (ext && !allowedTextExts.has(ext))) {
      return {
        ok: false,
        error: `Unsupported document type for "${name}". Allowed: TXT, MD, CSV, JSON, code files, JPG, PNG, PDF.`,
      };
    }

    const byteLen = Buffer.byteLength(obj.textContent, 'utf-8');
    if (byteLen > MAX_FILE_BYTES) {
      return { ok: false, error: `Document "${name}" exceeds the 10 MB size limit.` };
    }
    return {
      ok: true,
      attachment: {
        name,
        mimeType: declaredMime || 'text/plain',
        kind: 'document',
        textContent: obj.textContent.slice(0, 50000),
        storageUrl,
      },
    };
  }

  return { ok: false, error: `Attachment "${name}" has no valid content.` };
}

const ALLOWED_AUDIO_MIME = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
]);

export const MAX_VOICE_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB

export function validateIncomingAudioPayload(raw: unknown):
  | { ok: true; mimeType: string; dataBase64: string }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Malformed audio payload.' };
  }
  const obj = raw as Record<string, unknown>;
  const rawMime = typeof obj.mimeType === 'string' ? obj.mimeType.split(';')[0].trim().toLowerCase() : '';
  const dataBase64 = typeof obj.dataBase64 === 'string' ? obj.dataBase64.trim() : '';

  if (!ALLOWED_AUDIO_MIME.has(rawMime)) {
    return { ok: false, error: 'Unsupported audio format for voice transcription.' };
  }
  if (!dataBase64) {
    return { ok: false, error: 'Recorded audio is empty.' };
  }

  const buffer = Buffer.from(dataBase64, 'base64');
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_VOICE_AUDIO_BYTES) {
    return { ok: false, error: 'Voice recording exceeds the 5 MB limit or is empty.' };
  }

  return {
    ok: true,
    mimeType: rawMime,
    dataBase64,
  };
}

export const ALLOWED_FEEDBACK_CATEGORIES = new Set([
  'Inaccurate or misleading',
  'Incomplete explanation',
  'Formatting or display issue',
  'Off-topic or unhelpful',
  'Harmful or inappropriate',
  'Other',
]);

export interface ValidatedFeedbackPayload {
  messageId: string;
  conversationId: string;
  category: string;
  description: string;
  messageExcerpt: string;
  subject: string;
}

export function validateIncomingFeedbackPayload(raw: unknown):
  | { ok: true; feedback: ValidatedFeedbackPayload }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Malformed feedback payload.' };
  }

  const obj = raw as Record<string, unknown>;
  const category = typeof obj.category === 'string' ? obj.category.trim() : '';
  if (!ALLOWED_FEEDBACK_CATEGORIES.has(category)) {
    return { ok: false, error: 'Please select a valid feedback category.' };
  }

  const description = typeof obj.description === 'string' ? obj.description.trim() : '';
  if (category === 'Other' && description.length < 3) {
    return { ok: false, error: 'Please provide a brief description when selecting "Other".' };
  }
  if (description.length > 1000) {
    return { ok: false, error: 'Feedback description must be 1,000 characters or fewer.' };
  }

  const messageId = typeof obj.messageId === 'string' ? obj.messageId.trim().slice(0, 160) : '';
  if (!messageId) {
    return { ok: false, error: 'Message identifier is required.' };
  }

  const conversationId =
    typeof obj.conversationId === 'string' ? obj.conversationId.trim().slice(0, 160) : '';
  const messageExcerpt =
    typeof obj.messageExcerpt === 'string' ? obj.messageExcerpt.trim().slice(0, 400) : '';
  const subject = typeof obj.subject === 'string' ? obj.subject.trim().slice(0, 120) : '';

  return {
    ok: true,
    feedback: {
      messageId,
      conversationId,
      category,
      description,
      messageExcerpt,
      subject,
    },
  };
}

export interface ValidatedTitleAttachment {
  name: string;
  kind: 'image' | 'pdf' | 'document';
  mimeType: string;
  textExcerpt?: string;
  dataBase64?: string;
}

export interface ValidatedTitlePayload {
  firstMessage: string;
  subject: string;
  attachments: ValidatedTitleAttachment[];
}

export function validateIncomingTitlePayload(raw: unknown):
  | { ok: true; payload: ValidatedTitlePayload }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Malformed title generation payload.' };
  }

  const obj = raw as Record<string, unknown>;
  const firstMessage =
    typeof obj.firstMessage === 'string' ? obj.firstMessage.trim().slice(0, 2000) : '';
  const subject =
    typeof obj.subject === 'string' && obj.subject.trim()
      ? obj.subject.trim().slice(0, 100)
      : 'General Studies';

  const rawAtts = Array.isArray(obj.attachments) ? obj.attachments.slice(0, 3) : [];
  const attachments: ValidatedTitleAttachment[] = [];

  for (const item of rawAtts) {
    if (!item || typeof item !== 'object') continue;
    const att = item as Record<string, unknown>;
    const name = sanitizeFilename(typeof att.name === 'string' ? att.name : 'upload');
    const kind: 'image' | 'pdf' | 'document' =
      att.kind === 'image' ? 'image' : att.kind === 'pdf' ? 'pdf' : 'document';
    const mimeType =
      typeof att.mimeType === 'string' ? att.mimeType.slice(0, 80).toLowerCase() : '';
    const textExcerpt =
      typeof att.textExcerpt === 'string' && att.textExcerpt.trim()
        ? att.textExcerpt.trim().slice(0, 800)
        : undefined;

    let validatedImageBase64: string | undefined;
    let validatedMime = mimeType || (kind === 'pdf' ? 'application/pdf' : 'text/plain');

    if (kind === 'image' && typeof att.dataBase64 === 'string' && att.dataBase64.length > 0) {
      const buf = Buffer.from(att.dataBase64, 'base64');
      if (buf.byteLength > 0 && buf.byteLength <= 4 * 1024 * 1024) {
        const sig = detectBinarySignature(buf);
        if (sig === 'jpeg') {
          validatedImageBase64 = att.dataBase64;
          validatedMime = 'image/jpeg';
        } else if (sig === 'png') {
          validatedImageBase64 = att.dataBase64;
          validatedMime = 'image/png';
        }
      }
    }

    attachments.push({
      name,
      kind,
      mimeType: validatedMime,
      textExcerpt,
      dataBase64: validatedImageBase64,
    });
  }

  if (!firstMessage && attachments.length === 0) {
    return {
      ok: false,
      error: 'Either firstMessage or an attachment is required to generate a title.',
    };
  }

  return {
    ok: true,
    payload: {
      firstMessage,
      subject,
      attachments,
    },
  };
}

export function validateIncomingQuizPayload(raw: unknown):
  | { ok: true; topic: string; context: string }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Malformed quiz payload.' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.topic !== undefined && typeof obj.topic !== 'string') {
    return { ok: false, error: 'Quiz topic must be a text string.' };
  }
  if (obj.context !== undefined && typeof obj.context !== 'string') {
    return { ok: false, error: 'Quiz context must be a text string.' };
  }
  const topic =
    typeof obj.topic === 'string' && obj.topic.trim()
      ? obj.topic.trim().slice(0, 120)
      : 'General Studies';
  const context = typeof obj.context === 'string' ? obj.context.trim().slice(0, 4000) : '';
  return { ok: true, topic, context };
}

export interface SanitizedDiagnosticQuestion {
  id: string;
  topic: string;
  difficulty: 'foundational' | 'intermediate' | 'advanced';
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export function validateDiagnosticEvaluationPayload(raw: unknown):
  | {
      ok: true;
      subject: string;
      questions: SanitizedDiagnosticQuestion[];
      answers: number[];
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Malformed assessment payload.' };
  }
  const obj = raw as Record<string, unknown>;
  const subject =
    typeof obj.subject === 'string' && obj.subject.trim()
      ? obj.subject.trim().slice(0, 100)
      : 'General Studies';
  const rawQuestions = Array.isArray(obj.questions) ? obj.questions.slice(0, 20) : [];
  if (rawQuestions.length === 0) {
    return { ok: false, error: 'Assessment questions are required.' };
  }

  const questions: SanitizedDiagnosticQuestion[] = [];
  for (let i = 0; i < rawQuestions.length; i += 1) {
    const q = rawQuestions[i];
    if (!q || typeof q !== 'object') {
      return { ok: false, error: `Invalid diagnostic question at index ${i}.` };
    }
    const qObj = q as Record<string, unknown>;
    const options = Array.isArray(qObj.options)
      ? qObj.options.filter((o): o is string => typeof o === 'string').slice(0, 8)
      : [];
    const questionText = typeof qObj.question === 'string' ? qObj.question.trim().slice(0, 1000) : '';
    if (!questionText || options.length < 2) {
      return { ok: false, error: `Diagnostic question ${i + 1} is missing text or options.` };
    }
    const rawCorrect = typeof qObj.correctIndex === 'number' && Number.isFinite(qObj.correctIndex)
      ? Math.trunc(qObj.correctIndex)
      : 0;
    const correctIndex = Math.max(0, Math.min(options.length - 1, rawCorrect));
    const difficulty =
      qObj.difficulty === 'foundational' || qObj.difficulty === 'advanced'
        ? qObj.difficulty
        : 'intermediate';

    questions.push({
      id: typeof qObj.id === 'string' && qObj.id.trim() ? qObj.id.trim().slice(0, 80) : `diag-${i + 1}`,
      topic: typeof qObj.topic === 'string' && qObj.topic.trim() ? qObj.topic.trim().slice(0, 120) : subject,
      difficulty,
      question: questionText,
      options: options.map((o) => o.slice(0, 400)),
      correctIndex,
      explanation: typeof qObj.explanation === 'string' ? qObj.explanation.slice(0, 1000) : '',
    });
  }

  const rawAnswers = Array.isArray(obj.answers) ? obj.answers : [];
  const answers = questions.map((_, idx) => {
    const val = rawAnswers[idx];
    return typeof val === 'number' && Number.isFinite(val) ? Math.trunc(val) : -1;
  });

  return { ok: true, subject, questions, answers };
}

export interface SanitizedExamQuestion {
  id: string;
  type: 'mcq' | 'short-answer' | 'long-answer';
  topic: string;
  points: number;
  question: string;
  options?: string[];
  correctIndex?: number;
  modelAnswer: string;
  explanation: string;
}

export function validateExamEvaluationPayload(raw: unknown):
  | {
      ok: true;
      subject: string;
      questions: SanitizedExamQuestion[];
      answers: Array<number | string>;
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Malformed exam payload.' };
  }
  const obj = raw as Record<string, unknown>;
  const subject =
    typeof obj.subject === 'string' && obj.subject.trim()
      ? obj.subject.trim().slice(0, 100)
      : 'General Studies';
  const rawQuestions = Array.isArray(obj.questions) ? obj.questions.slice(0, 25) : [];
  if (rawQuestions.length === 0) {
    return { ok: false, error: 'Exam questions are required for grading.' };
  }

  const questions: SanitizedExamQuestion[] = [];
  for (let i = 0; i < rawQuestions.length; i += 1) {
    const q = rawQuestions[i];
    if (!q || typeof q !== 'object') {
      return { ok: false, error: `Invalid exam question at index ${i}.` };
    }
    const qObj = q as Record<string, unknown>;
    const type: SanitizedExamQuestion['type'] =
      qObj.type === 'short-answer' || qObj.type === 'long-answer' ? qObj.type : 'mcq';
    const questionText = typeof qObj.question === 'string' ? qObj.question.trim().slice(0, 1500) : '';
    if (!questionText) {
      return { ok: false, error: `Exam question ${i + 1} is missing question text.` };
    }
    const options = Array.isArray(qObj.options)
      ? qObj.options.filter((o): o is string => typeof o === 'string').slice(0, 8).map((o) => o.slice(0, 400))
      : [];
    const points =
      typeof qObj.points === 'number' && Number.isFinite(qObj.points)
        ? Math.max(1, Math.min(100, Math.round(qObj.points)))
        : type === 'long-answer'
          ? 10
          : type === 'short-answer'
            ? 5
            : 2;
    const rawCorrect = typeof qObj.correctIndex === 'number' && Number.isFinite(qObj.correctIndex)
      ? Math.trunc(qObj.correctIndex)
      : 0;
    const correctIndex = options.length > 0 ? Math.max(0, Math.min(options.length - 1, rawCorrect)) : 0;

    questions.push({
      id: typeof qObj.id === 'string' && qObj.id.trim() ? qObj.id.trim().slice(0, 80) : `exam-q-${i + 1}`,
      type,
      topic: typeof qObj.topic === 'string' && qObj.topic.trim() ? qObj.topic.trim().slice(0, 120) : subject,
      points,
      question: questionText,
      options,
      correctIndex,
      modelAnswer: typeof qObj.modelAnswer === 'string' ? qObj.modelAnswer.slice(0, 4000) : '',
      explanation: typeof qObj.explanation === 'string' ? qObj.explanation.slice(0, 1500) : '',
    });
  }

  const rawAnswers = Array.isArray(obj.answers) ? obj.answers : [];
  const answers = questions.map((q, idx) => {
    const val = rawAnswers[idx];
    if (q.type === 'mcq') {
      return typeof val === 'number' && Number.isFinite(val) ? Math.trunc(val) : -1;
    }
    return typeof val === 'string' ? val.slice(0, 8000) : '';
  });

  return { ok: true, subject, questions, answers };
}

export interface SanitizedProgressAttempt {
  subject: string;
  score: number;
  weakTopics: string[];
  createdAt?: string;
}

export function sanitizeProgressAttemptsInput(raw: unknown): SanitizedProgressAttempt[] {
  if (!Array.isArray(raw)) return [];
  const out: SanitizedProgressAttempt[] = [];
  for (const item of raw.slice(0, 50)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const subject = typeof obj.subject === 'string' ? obj.subject.trim().slice(0, 100) : '';
    const score = typeof obj.score === 'number' && Number.isFinite(obj.score)
      ? Math.max(0, Math.min(100, Math.round(obj.score)))
      : null;
    if (!subject || score === null) continue;
    const weakTopics = Array.isArray(obj.weakTopics)
      ? obj.weakTopics
          .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
          .map((w) => w.trim().slice(0, 100))
          .slice(0, 10)
      : [];
    out.push({
      subject,
      score,
      weakTopics,
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt.slice(0, 60) : undefined,
    });
  }
  return out;
}


