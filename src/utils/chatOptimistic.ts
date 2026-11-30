import { ChatAttachment, ChatMessage } from '../types/tutor';

export interface OutgoingHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
  attachments?: Array<{
    name: string;
    mimeType: string;
    kind: 'image' | 'pdf' | 'document';
    storageUrl?: string;
    dataBase64?: string;
    textContent?: string;
  }>;
}

const MAX_CLIENT_HISTORY_TURNS = 10;
const MAX_CLIENT_HISTORICAL_CHARS = 1500;

export function buildClientChatHistoryPayload(
  activeMessages: ChatMessage[],
  latestUserMessage: { content: string; attachments?: ChatAttachment[] },
  isBrandNew = false
): OutgoingHistoryMessage[] {
  const historySlice = isBrandNew
    ? []
    : activeMessages
        .filter((m) => !m.isError)
        .slice(-(MAX_CLIENT_HISTORY_TURNS - 1));

  const clippedHistory: OutgoingHistoryMessage[] = historySlice.map((m) => {
    const joined = [
      m.content,
      m.studyBlocks
        ? m.studyBlocks.map((b) => `${b.index} ${b.timeRange} | ${b.label}`).join('\n')
        : '',
      m.followUpPrompt ?? '',
    ]
      .filter(Boolean)
      .join('\n\n')
      .trim();

    const clipped =
      joined.length > MAX_CLIENT_HISTORICAL_CHARS
        ? `${joined.slice(0, MAX_CLIENT_HISTORICAL_CHARS - 3).trimEnd()}...`
        : joined;

    return {
      role: m.role,
      content: clipped,
    };
  });

  clippedHistory.push({
    role: 'user',
    content: latestUserMessage.content,
    attachments:
      latestUserMessage.attachments && latestUserMessage.attachments.length > 0
        ? latestUserMessage.attachments.map((att) => ({
            name: att.name,
            mimeType: att.mimeType,
            kind: att.kind,
            storageUrl: att.storageUrl,
            dataBase64: att.dataBase64,
            textContent: att.textContent,
          }))
        : undefined,
  });

  // Merge consecutive same-role messages and strip leading assistant turns
  const normalized: OutgoingHistoryMessage[] = [];
  for (const msg of clippedHistory) {
    const trimmed = msg.content.trim();
    const hasAtts = Boolean(msg.attachments && msg.attachments.length > 0);
    if (!trimmed && !hasAtts) continue;

    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === msg.role) {
      normalized[normalized.length - 1] = {
        role: msg.role,
        content: [prev.content, trimmed].filter(Boolean).join('\n\n'),
        attachments: hasAtts ? msg.attachments : prev.attachments,
      };
    } else {
      normalized.push({
        role: msg.role,
        content: trimmed,
        attachments: hasAtts ? msg.attachments : undefined,
      });
    }
  }

  while (normalized.length > 1 && normalized[0].role === 'assistant') {
    normalized.shift();
  }

  return normalized;
}

function findEquivalentTailIndex(
  messages: ChatMessage[],
  candidate: ChatMessage
): number {
  const trimmedCandidate = candidate.content.trim();
  const startIdx = Math.max(0, messages.length - 4);
  for (let i = messages.length - 1; i >= startIdx; i -= 1) {
    const m = messages[i];
    if (
      m.role === candidate.role &&
      Boolean(m.isError) === Boolean(candidate.isError) &&
      m.content.trim() === trimmedCandidate
    ) {
      return i;
    }
  }
  return -1;
}

/**
 * Combines persisted Supabase messages with optimistic pending user/assistant bubbles
 * while automatically deduplicating once persisted rows sync back.
 */
export function mergeOptimisticMessages(
  messages: ChatMessage[],
  pendingUserMessage: ChatMessage | null,
  optimisticAssistantMessage: ChatMessage | null
): ChatMessage[] {
  const result = [...messages];

  if (pendingUserMessage && findEquivalentTailIndex(result, pendingUserMessage) === -1) {
    result.push(pendingUserMessage);
  }

  if (optimisticAssistantMessage) {
    const matchIdx = findEquivalentTailIndex(result, optimisticAssistantMessage);
    if (matchIdx === -1) {
      result.push(optimisticAssistantMessage);
    } else {
      const existing = result[matchIdx];
      const mergedReferenceImages =
        existing.referenceImages && existing.referenceImages.length > 0
          ? existing.referenceImages
          : optimisticAssistantMessage.referenceImages;
      const mergedDiagrams =
        existing.diagrams && existing.diagrams.length > 0
          ? existing.diagrams
          : optimisticAssistantMessage.diagrams;
      const mergedIntent = existing.intent ?? optimisticAssistantMessage.intent;
      if (
        mergedReferenceImages !== existing.referenceImages ||
        mergedDiagrams !== existing.diagrams ||
        mergedIntent !== existing.intent
      ) {
        result[matchIdx] = {
          ...existing,
          referenceImages: mergedReferenceImages,
          diagrams: mergedDiagrams,
          intent: mergedIntent,
        };
      }
    }
  }

  return result;
}
