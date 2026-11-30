import { ChatSession } from '../types/tutor';

export interface DeletionResolution {
  nextChats: ChatSession[];
  nextActiveChatId: string;
  shouldNavigateHome: boolean;
}

export function resolveChatStateAfterDeletion(params: {
  chats: ChatSession[];
  activeChatId: string;
  deletedIds: string[];
}): DeletionResolution {
  const deletedSet = new Set(params.deletedIds);
  const nextChats = params.chats.filter((chat) => !deletedSet.has(chat.id));

  if (nextChats.length === 0) {
    return {
      nextChats: [],
      nextActiveChatId: '',
      shouldNavigateHome: true,
    };
  }

  const stillHasActive = nextChats.some((chat) => chat.id === params.activeChatId);
  return {
    nextChats,
    nextActiveChatId: stillHasActive ? params.activeChatId : nextChats[0].id,
    shouldNavigateHome: false,
  };
}
