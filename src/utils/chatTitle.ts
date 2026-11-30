import type { ChatAttachment, ChatSession } from '../types/tutor.ts';

export const DEFAULT_CHAT_TITLE = 'New Chat';

export interface TitleAttachmentSummary {
  name: string;
  kind: 'image' | 'pdf' | 'document';
  mimeType?: string;
  textExcerpt?: string;
  dataBase64?: string;
}

const PLACEHOLDER_TITLES = new Set([
  '',
  'new chat',
  'new study session',
  'untitled',
  'untitled chat',
]);

const BANNED_GENERIC_TITLES = new Set([
  'new chat',
  'new conversation',
  'new study session',
  'ai chat',
  'ai tutor',
  'ai tutor chat',
  'tutor chat',
  'general discussion',
  'general chat',
  'general studies',
  'study session',
  'chat session',
  'untitled',
  'untitled chat',
  'conversation',
  'help',
  'question',
]);

const ACRONYMS = new Set([
  'osi',
  'tcp',
  'udp',
  'http',
  'https',
  'dbms',
  'sql',
  'nosql',
  'api',
  'rest',
  'json',
  'html',
  'css',
  'js',
  'ts',
  'cpu',
  'gpu',
  'ram',
  'rom',
  'dns',
  'ip',
  'mac',
  'ssh',
  'tls',
  'ssl',
  'ai',
  'ml',
  'nlp',
  'llm',
  'dna',
  'rna',
  'atp',
  'ph',
  'oop',
  'bst',
  'dfs',
  'bfs',
  'dp',
  'sdlc',
  'acid',
  'er',
  'uml',
  'pdf',
]);

const SMALL_WORDS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'by',
  'for',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
  'vs',
  'with',
]);

const UNCLEAR_MESSAGES = new Set([
  'hi',
  'hello',
  'hey',
  'hii',
  'yo',
  'sup',
  'help',
  'help me',
  'test',
  'testing',
  'ok',
  'okay',
  'thanks',
  'thank you',
  'start',
  'go',
]);

const LEAD_IN_PATTERNS: RegExp[] = [
  /^(?:please\s+)?(?:can|could|would|will)\s+you\s+(?:please\s+)?/i,
  /^(?:please\s+)?(?:help\s+me\s+(?:to\s+)?(?:understand|learn|prepare\s+for|with)?)\s*/i,
  /^(?:please\s+)?(?:explain(?:\s+to\s+me)?|tell\s+me(?:\s+about)?|teach\s+me(?:\s+about)?|describe|summarize|define)\s+/i,
  /^(?:what\s+is\s+the\s+difference\s+between|difference\s+between|compare)\s+/i,
  /^(?:what\s+(?:is|are)|how\s+(?:does|do|to)|why\s+(?:does|do|is))\s+/i,
  /^(?:i\s+want\s+to\s+learn(?:\s+about)?|i\s+need\s+help\s+with)\s+/i,
];

const GENERIC_FILENAMES = new Set([
  'image',
  'img',
  'photo',
  'picture',
  'screenshot',
  'screen_shot',
  'capture',
  'upload',
  'file',
  'document',
  'doc',
  'scan',
  'untitled',
]);

export function isPlaceholderChatTitle(title?: string | null): boolean {
  const normalized = (title ?? '').trim().toLowerCase();
  return PLACEHOLDER_TITLES.has(normalized);
}

export function stripEmojis(text: string): string {
  return text
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isGenericBannedTitle(title: string, subject?: string): boolean {
  const normalized = title.trim().toLowerCase();
  if (!normalized) return true;
  if (BANNED_GENERIC_TITLES.has(normalized)) return true;
  const trimmedSubject = (subject ?? '').trim().toLowerCase();
  if (
    trimmedSubject &&
    (normalized === `${trimmedSubject} session` ||
      normalized === `${trimmedSubject} chat` ||
      normalized === `${trimmedSubject} focus`)
  ) {
    return true;
  }
  return false;
}

function toSmartTitleCase(words: string[]): string {
  return words
    .map((raw, idx) => {
      const clean = raw.trim();
      if (!clean) return '';
      const lower = clean.toLowerCase();
      if (lower === 'vs' || lower === 'vs.') {
        return 'vs';
      }
      if (ACRONYMS.has(lower)) {
        return lower.toUpperCase();
      }
      if (idx > 0 && idx < words.length - 1 && SMALL_WORDS.has(lower)) {
        return lower;
      }
      // Preserve intentional mixed casing like "PyTorch" or "JavaScript"
      if (/[a-z][A-Z]/.test(clean)) {
        return clean;
      }
      return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
    })
    .filter(Boolean)
    .join(' ');
}

export function sanitizeGeneratedTitle(raw: string, subject?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = stripEmojis(raw);
  text = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/["'`“”‘’*#_~[\]()]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:title|topic|chat title|conversation title|subject)\s*:\s*/i, '')
    .trim()
    .replace(/^[\s.,!?;:\-–—]+|[\s.,!?;:\-–—]+$/g, '')
    .trim();

  if (!text) return '';

  const rawWords = text.split(/\s+/).filter(Boolean);
  if (rawWords.length < 2) return '';

  const cappedWords = rawWords.slice(0, 7);
  let candidate = cappedWords.join(' ').trim();
  if (candidate.length > 64) {
    const trimmed = candidate.slice(0, 64);
    const lastSpace = trimmed.lastIndexOf(' ');
    candidate = (lastSpace >= 12 ? trimmed.slice(0, lastSpace) : trimmed).trim();
  }
  candidate = candidate.replace(/[\s.,!?;:\-–—]+$/g, '').trim();

  if (candidate.split(/\s+/).length < 2) return '';
  if (isGenericBannedTitle(candidate, subject)) return '';
  return candidate;
}

function cleanAttachmentBaseName(filename: string): string {
  const withoutExt = filename.replace(/\.[a-z0-9]{1,8}$/i, '');
  const spaced = stripEmojis(withoutExt)
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!spaced) return '';
  const lower = spaced.toLowerCase();
  if (GENERIC_FILENAMES.has(lower)) return '';
  if (/^(?:img|image|photo|screenshot|capture|pxl|dsc)\s*\d+/i.test(spaced)) return '';
  if (/^\d[\d\s]+$/.test(spaced)) return '';

  const words = spaced.split(/\s+/).filter(Boolean).slice(0, 5);
  return words.length >= 1 ? toSmartTitleCase(words) : '';
}

export function buildFallbackChatTitle(params: {
  firstMessage: string;
  subject?: string;
  attachments?: TitleAttachmentSummary[];
}): string {
  const subject = (params.subject ?? '').trim();
  const attachments = params.attachments ?? [];

  let cleaned = stripEmojis(params.firstMessage || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[`"'“”‘’*#_~<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const lowerCleaned = cleaned.toLowerCase().replace(/[.!?]+$/g, '').trim();
  const hasMeaningfulWords =
    cleaned.replace(/[^a-zA-Z0-9]/g, '').length >= 3 && !UNCLEAR_MESSAGES.has(lowerCleaned);

  if (hasMeaningfulWords) {
    const isComparison = /\b(?:difference between|vs\.?|versus|compare)\b/i.test(cleaned);
    const isExam = /\b(?:exam|test|midterm|final|quiz|prepare|preparation)\b/i.test(cleaned);
    const isPlan = /\b(?:timetable|schedule|study plan|roadmap)\b/i.test(cleaned);

    let stripped = cleaned;
    for (let pass = 0; pass < 2; pass++) {
      for (const pattern of LEAD_IN_PATTERNS) {
        stripped = stripped.replace(pattern, '').trim();
      }
      stripped = stripped.replace(/^(?:the|a|an|my|our|your)\s+/i, '').trim();
    }
    stripped = stripped.replace(/[?.!,;:]+$/g, '').trim();

    const stopSet = new Set([
      'me',
      'please',
      'with',
      'all',
      'example',
      'examples',
      'detail',
      'details',
      'simply',
      'clearly',
      'step',
      'for',
      'about',
    ]);

    let tokens = stripped
      .split(/\s+/)
      .map((t) => t.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9+-]+$/g, ''))
      .filter((t) => t.length > 0);

    // Trim trailing filler phrases like "with an example"
    while (tokens.length > 3 && stopSet.has(tokens[tokens.length - 1].toLowerCase())) {
      tokens.pop();
    }

    if (isComparison && tokens.length >= 2 && tokens.length <= 5) {
      const pairWords = tokens.filter((t) => !['and', 'with', 'to'].includes(t.toLowerCase()));
      if (pairWords.length === 2) {
        const candidate = toSmartTitleCase([pairWords[0], 'vs', pairWords[1], 'Explained']);
        if (!isGenericBannedTitle(candidate, subject)) return candidate;
      }
    }

    const coreWords = tokens.slice(0, 5);
    if (coreWords.length === 1) {
      const single = coreWords[0];
      const suffix = isExam ? 'Exam Prep' : isPlan ? 'Study Plan' : 'Explained';
      const candidate = toSmartTitleCase([single, suffix]);
      if (!isGenericBannedTitle(candidate, subject)) return candidate;
    }

    if (coreWords.length >= 2) {
      let candidate = toSmartTitleCase(coreWords);
      if (candidate.length > 56) {
        candidate = toSmartTitleCase(coreWords.slice(0, 4));
      }
      if (!isGenericBannedTitle(candidate, subject)) {
        return candidate;
      }
    }
  }

  // Fallback using attachment context when message is empty/short/unclear
  if (attachments.length > 0) {
    const primary = attachments[0];
    const cleanName = cleanAttachmentBaseName(primary.name);
    if (cleanName) {
      const suffix =
        primary.kind === 'image' ? 'Image' : primary.kind === 'pdf' ? 'Notes' : 'Review';
      const combined = cleanName.split(/\s+/).length >= 2 ? cleanName : `${cleanName} ${suffix}`;
      if (!isGenericBannedTitle(combined, subject)) {
        return combined.slice(0, 56);
      }
    }
    if (primary.kind === 'image') return 'Image Study Question';
    if (primary.kind === 'pdf') return 'PDF Document Study';
    return 'Document Study Review';
  }

  if (subject && subject.toLowerCase() !== 'general studies') {
    const subjectWords = subject.split(/\s+/).filter(Boolean).slice(0, 4);
    return `${toSmartTitleCase(subjectWords)} Questions`.slice(0, 56);
  }

  return 'Quick Study Question';
}

export function buildClientTitleRequestAttachments(
  attachments: ChatAttachment[],
  firstMessage: string
): TitleAttachmentSummary[] {
  const hasDescriptiveText = firstMessage.trim().length >= 8;
  return attachments.slice(0, 3).map((att, index) => {
    const summary: TitleAttachmentSummary = {
      name: att.name,
      kind: att.kind,
      mimeType: att.mimeType,
    };
    if (att.textContent) {
      summary.textExcerpt = att.textContent.slice(0, 700);
    }
    // Include one inline image ONLY when there is no descriptive text caption
    if (
      !hasDescriptiveText &&
      index === 0 &&
      att.kind === 'image' &&
      att.dataBase64 &&
      att.dataBase64.length <= 5_400_000
    ) {
      summary.dataBase64 = att.dataBase64;
    }
    return summary;
  });
}

export function shouldAutoGenerateChatTitle(params: {
  chatId: string;
  isFirstMessage: boolean;
  currentTitle?: string | null;
  attemptedChatIds: ReadonlySet<string>;
  hasInputContext: boolean;
}): boolean {
  if (!params.chatId || !params.isFirstMessage || !params.hasInputContext) {
    return false;
  }
  if (params.attemptedChatIds.has(params.chatId)) {
    return false;
  }
  return isPlaceholderChatTitle(params.currentTitle);
}

export function applyGeneratedTitleToChats(
  chats: ChatSession[],
  chatId: string,
  newTitle: string
): ChatSession[] {
  const cleanTitle = newTitle.trim();
  if (!cleanTitle) return chats;
  return chats.map((chat) => {
    if (chat.id !== chatId) return chat;
    if (!isPlaceholderChatTitle(chat.title)) {
      return chat;
    }
    return {
      ...chat,
      title: cleanTitle,
    };
  });
}
