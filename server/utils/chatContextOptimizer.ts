import { buildIntentResponseGuidance } from '../../src/utils/tutorIntent.ts';
import type { TutorIntentClassification } from '../../src/utils/tutorIntent.ts';
import type { StudentContext } from '../agents/types.ts';
import type { ValidatedAttachment } from '../validation.ts';

export interface OptimizableChatMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: ValidatedAttachment[];
}

export interface OptimizeHistoryOptions {
  maxMessages?: number;
  maxTotalChars?: number;
  maxHistoricalMessageChars?: number;
  maxLatestMessageChars?: number;
}

export interface OptimizeHistoryResult {
  messages: OptimizableChatMessage[];
  originalCount: number;
  keptCount: number;
  trimmedCount: number;
  estimatedChars: number;
  hasAttachments: boolean;
}

const DEFAULT_MAX_MESSAGES = 8;
const DEFAULT_MAX_TOTAL_CHARS = 8_000;
const DEFAULT_MAX_HISTORICAL_CHARS = 1_200;
const DEFAULT_MAX_LATEST_CHARS = 16_000;

function truncateCleanly(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
}

/**
 * Keeps recent conversation turns bounded for low-latency LLM calls while preserving
 * the active user turn (and its attachments) and stripping redundant historical payloads.
 */
export function optimizeChatHistory(
  rawMessages: OptimizableChatMessage[],
  options: OptimizeHistoryOptions = {}
): OptimizeHistoryResult {
  const originalCount = rawMessages.length;
  // Pre-normalize raw messages, dropping empty turns and merging consecutive same-role turns
  const sanitizedRaw: OptimizableChatMessage[] = [];
  for (let i = 0; i < rawMessages.length; i += 1) {
    const msg = rawMessages[i];
    const isLastRaw = i === rawMessages.length - 1;
    const trimmed = (msg.content || '').trim();
    const hasAtts = Boolean(msg.attachments && msg.attachments.length > 0);
    if (!trimmed && !hasAtts) continue;

    const prev = sanitizedRaw[sanitizedRaw.length - 1];
    if (prev && prev.role === msg.role) {
      const mergedContent = [prev.content, trimmed].filter(Boolean).join('\n\n');
      const mergedAtts = isLastRaw && hasAtts ? msg.attachments : prev.attachments;
      sanitizedRaw[sanitizedRaw.length - 1] = {
        role: msg.role,
        content: mergedContent,
        attachments: mergedAtts,
      };
    } else {
      sanitizedRaw.push({
        role: msg.role,
        content: trimmed,
        attachments: hasAtts ? msg.attachments : undefined,
      });
    }
  }

  if (sanitizedRaw.length === 0) {
    return {
      messages: [],
      originalCount,
      keptCount: 0,
      trimmedCount: originalCount,
      estimatedChars: 0,
      hasAttachments: false,
    };
  }

  const maxMessages = Math.max(1, options.maxMessages ?? DEFAULT_MAX_MESSAGES);
  const maxTotalChars = Math.max(500, options.maxTotalChars ?? DEFAULT_MAX_TOTAL_CHARS);
  const maxHistoricalChars = Math.max(
    200,
    options.maxHistoricalMessageChars ?? DEFAULT_MAX_HISTORICAL_CHARS
  );
  const maxLatestChars = Math.max(
    500,
    options.maxLatestMessageChars ?? DEFAULT_MAX_LATEST_CHARS
  );

  const recentSlice = sanitizedRaw.slice(-maxMessages);
  const lastIdx = recentSlice.length - 1;

  // Normalize each turn: only preserve heavy attachments on the latest turn
  const normalized: OptimizableChatMessage[] = recentSlice.map((msg, idx) => {
    const isLatest = idx === lastIdx;
    const cap = isLatest ? maxLatestChars : maxHistoricalChars;
    let content = truncateCleanly(msg.content || '', cap);

    if (!isLatest && msg.attachments && msg.attachments.length > 0 && !content) {
      const names = msg.attachments.map((a) => a.name).join(', ');
      content = `[Previously shared: ${names}]`;
    }

    return {
      role: msg.role,
      content,
      attachments: isLatest && msg.attachments && msg.attachments.length > 0 ? msg.attachments : undefined,
    };
  });

  // Always retain the latest message; add older messages from newest -> oldest until budget is reached
  const latestMsg = normalized[normalized.length - 1];
  const keptReversed: OptimizableChatMessage[] = [latestMsg];
  let totalChars = latestMsg.content.length;

  for (let i = normalized.length - 2; i >= 0; i -= 1) {
    const candidate = normalized[i];
    if (!candidate.content && (!candidate.attachments || candidate.attachments.length === 0)) {
      continue;
    }
    if (totalChars + candidate.content.length > maxTotalChars) {
      break;
    }
    keptReversed.push(candidate);
    totalChars += candidate.content.length;
  }

  const messages = keptReversed.reverse();

  // Gemini multi-turn contents must begin with a user turn (never role: 'model')
  while (messages.length > 1 && messages[0].role === 'assistant') {
    const dropped = messages.shift();
    if (dropped) {
      totalChars = Math.max(0, totalChars - dropped.content.length);
    }
  }

  const hasAttachments = messages.some((m) => Boolean(m.attachments && m.attachments.length > 0));

  return {
    messages,
    originalCount,
    keptCount: messages.length,
    trimmedCount: originalCount - messages.length,
    estimatedChars: totalChars,
    hasAttachments,
  };
}

export function buildConciseTutorSystemPrompt(params: {
  student: StudentContext;
  subject: string;
  projectContext?: string;
  activePlugins: string[];
  intent?: TutorIntentClassification;
}): string {
  const modeHints: string[] = [];
  if (params.activePlugins.includes('socratic')) {
    modeHints.push('Socratic: end with 1 short check-for-understanding question.');
  }
  if (params.activePlugins.includes('planner')) {
    modeHints.push('Planner: format study blocks as "1. **0:00–0:40** | Topic".');
  }
  if (params.activePlugins.includes('flashcards')) {
    modeHints.push('Flashcards: highlight key formulas/definitions for active recall.');
  }
  if (params.activePlugins.includes('code')) {
    modeHints.push('Code: include clean runnable fenced code blocks when helpful.');
  }

  const style = params.student.preferredStyle || params.student.persona || 'Adaptive Tutor';
  const level = params.student.educationLevel || 'University';
  const lang = params.student.preferredLanguage || 'English';

  const lines: string[] = [
    `Tutor AI Agent for ${params.student.name} (${level}, ${lang}, ${style}). Subject: ${params.subject}.`,
    'Answer ONLY the question asked directly from word 1 with zero greetings or filler. Never invent personal details.',
  ];

  if (params.intent) {
    lines.push(buildIntentResponseGuidance(params.intent));
  } else {
    lines.push('Use clean markdown; keep simple answers concise and use steps only when needed.');
  }

  if (params.student.subjects.length > 0) {
    lines.push(`Subjects: ${params.student.subjects.slice(0, 8).join(', ')}.`);
  }
  if (params.student.learningGoals) {
    lines.push(`Goals: ${truncateCleanly(params.student.learningGoals, 240)}`);
  }
  if (params.student.weaknesses.length > 0) {
    lines.push(`Weaknesses: ${params.student.weaknesses.slice(0, 8).join(', ')}.`);
  }
  if (params.student.strengths.length > 0) {
    lines.push(`Strengths: ${params.student.strengths.slice(0, 6).join(', ')}.`);
  }
  if (params.projectContext?.trim()) {
    lines.push(`Syllabus:\n${truncateCleanly(params.projectContext, 1200)}`);
  }
  if (modeHints.length > 0) {
    lines.push(`Modes: ${modeHints.join(' ')}`);
  }

  return lines.join('\n');
}
