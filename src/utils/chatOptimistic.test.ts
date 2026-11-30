import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClientChatHistoryPayload,
  mergeOptimisticMessages,
} from './chatOptimistic';
import { ChatMessage } from '../types/tutor';

function makeMsg(id: string, role: 'user' | 'assistant', content: string): ChatMessage {
  return {
    id,
    conversationId: 'conv-1',
    role,
    content,
    timestamp: 'now',
  };
}

test('buildClientChatHistoryPayload caps history window and skips error messages', () => {
  const history: ChatMessage[] = Array.from({ length: 14 }, (_, i) =>
    makeMsg(`m-${i}`, i % 2 === 0 ? 'user' : 'assistant', `Msg ${i}`)
  );
  history.push({ ...makeMsg('err', 'assistant', 'Network failure'), isError: true });

  const payload = buildClientChatHistoryPayload(history, {
    content: 'Follow-up question',
  });

  assert.equal(payload[0].role, 'user');
  assert.equal(payload[0].content, 'Msg 6');
  assert.equal(payload.length, 9);
  assert.equal(payload[payload.length - 1].content, 'Follow-up question');
  assert.equal(
    payload.some((m) => m.content === 'Network failure'),
    false
  );
});

test('buildClientChatHistoryPayload merges consecutive user turns when an earlier assistant reply is absent', () => {
  const history: ChatMessage[] = [
    makeMsg('1', 'user', 'what is osi model'),
    makeMsg('2', 'assistant', 'The OSI model has 7 layers.'),
    makeMsg('3', 'user', 'what is sdlc'),
  ];

  const payload = buildClientChatHistoryPayload(history, {
    content: 'explain phases briefly',
  });

  assert.deepEqual(
    payload.map((m) => m.role),
    ['user', 'assistant', 'user']
  );
  assert.equal(payload[2].content, 'what is sdlc\n\nexplain phases briefly');
});

test('mergeOptimisticMessages renders pending bubbles and deduplicates when persisted', () => {
  const persisted = [makeMsg('1', 'user', 'What is TCP?')];
  const pendingUser = makeMsg('opt-u', 'user', 'Explain congestion control');
  const pendingAssistant = makeMsg('opt-a', 'assistant', 'TCP uses AIMD...');

  const mergedBeforeSync = mergeOptimisticMessages(persisted, pendingUser, pendingAssistant);
  assert.equal(mergedBeforeSync.length, 3);
  assert.equal(mergedBeforeSync[1].id, 'opt-u');
  assert.equal(mergedBeforeSync[2].id, 'opt-a');

  const synced = [
    ...persisted,
    makeMsg('db-u', 'user', 'Explain congestion control'),
    makeMsg('db-a', 'assistant', 'TCP uses AIMD...'),
  ];
  const mergedAfterSync = mergeOptimisticMessages(synced, pendingUser, pendingAssistant);
  assert.equal(mergedAfterSync.length, 3);
  assert.equal(mergedAfterSync[1].id, 'db-u');
  assert.equal(mergedAfterSync[2].id, 'db-a');
});

test('mergeOptimisticMessages retains optimistic referenceImages if synced row omits them', () => {
  const persisted = [makeMsg('db-u', 'user', 'Show me the heart'), makeMsg('db-a', 'assistant', 'The human heart has 4 chambers.')];
  const pendingAssistant: ChatMessage = {
    ...makeMsg('opt-a', 'assistant', 'The human heart has 4 chambers.'),
    intent: 'reference_image',
    referenceImages: [
      {
        id: 'wiki_heart',
        url: 'https://upload.wikimedia.org/heart.svg',
        thumbnailUrl: 'https://thumb.wikimedia.org/heart.png',
        title: 'Heart Diagram',
        caption: 'Chambers & valves',
        sourceName: 'Wikimedia Commons',
        sourceUrl: 'https://commons.wikimedia.org/wiki/File:Heart.svg',
        attribution: 'Medical · CC BY-SA',
      },
    ],
  };

  const merged = mergeOptimisticMessages(persisted, null, pendingAssistant);
  assert.equal(merged.length, 2);
  assert.equal(merged[1].id, 'db-a');
  assert.equal(merged[1].intent, 'reference_image');
  assert.equal(merged[1].referenceImages?.length, 1);
});

