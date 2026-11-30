import test from 'node:test';
import assert from 'node:assert/strict';
import { ChatSession } from '../types/tutor';
import { resolveChatStateAfterDeletion } from './chatHistory';

const SAMPLE_CHATS: ChatSession[] = [
  { id: 'c1', title: 'Understanding OSI Model', subject: 'Computer Networks', timeAgo: 'now', updatedAt: 2000 },
  { id: 'c2', title: 'TCP vs UDP Explained', subject: 'Computer Networks', timeAgo: '1h', updatedAt: 1000 },
];

test('resolveChatStateAfterDeletion keeps active chat when another chat is deleted', () => {
  const res = resolveChatStateAfterDeletion({
    chats: SAMPLE_CHATS,
    activeChatId: 'c1',
    deletedIds: ['c2'],
  });
  assert.equal(res.nextChats.length, 1);
  assert.equal(res.nextActiveChatId, 'c1');
  assert.equal(res.shouldNavigateHome, false);
});

test('resolveChatStateAfterDeletion falls back to next chat when active chat is deleted but others remain', () => {
  const res = resolveChatStateAfterDeletion({
    chats: SAMPLE_CHATS,
    activeChatId: 'c1',
    deletedIds: ['c1'],
  });
  assert.equal(res.nextChats.length, 1);
  assert.equal(res.nextActiveChatId, 'c2');
  assert.equal(res.shouldNavigateHome, false);
});

test('resolveChatStateAfterDeletion clears activeChatId and navigates home when last chat is deleted', () => {
  const res = resolveChatStateAfterDeletion({
    chats: [SAMPLE_CHATS[0]],
    activeChatId: 'c1',
    deletedIds: ['c1'],
  });
  assert.deepEqual(res.nextChats, []);
  assert.equal(res.nextActiveChatId, '');
  assert.equal(res.shouldNavigateHome, true);
});

test('resolveChatStateAfterDeletion clears all chats and navigates home on bulk delete', () => {
  const res = resolveChatStateAfterDeletion({
    chats: SAMPLE_CHATS,
    activeChatId: 'c2',
    deletedIds: SAMPLE_CHATS.map((c) => c.id),
  });
  assert.deepEqual(res.nextChats, []);
  assert.equal(res.nextActiveChatId, '');
  assert.equal(res.shouldNavigateHome, true);
});
