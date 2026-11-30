import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChatCacheKey, buildTitleCacheKey, TtlCache } from './responseCache';

test('TtlCache expires entries after TTL and evicts oldest beyond maxEntries', () => {
  let clock = 1_000;
  const cache = new TtlCache<string>({
    maxEntries: 10,
    defaultTtlMs: 5_000,
    now: () => clock,
  });

  cache.set('k1', 'v1');
  assert.equal(cache.get('k1'), 'v1');

  clock += 5_000;
  assert.equal(cache.get('k1'), undefined);

  for (let i = 0; i < 12; i += 1) {
    cache.set(`item-${i}`, `val-${i}`);
  }
  assert.equal(cache.size, 10);
  assert.equal(cache.get('item-0'), undefined);
  assert.equal(cache.get('item-11'), 'val-11');
});

test('buildChatCacheKey isolates users and normalizes plugin order', () => {
  const k1 = buildChatCacheKey({
    uid: 'user-a',
    subject: 'Algorithms',
    persona: 'Adaptive Tutor',
    preferredStyle: 'Concise',
    preferredLanguage: 'English',
    educationLevel: 'University',
    projectContext: '',
    activePlugins: ['code', 'socratic'],
    messages: [{ role: 'user', content: 'What is Dijkstra?' }],
  });

  const k2 = buildChatCacheKey({
    uid: 'user-a',
    subject: 'algorithms',
    persona: 'Adaptive Tutor',
    preferredStyle: 'Concise',
    preferredLanguage: 'English',
    educationLevel: 'University',
    projectContext: '',
    activePlugins: ['socratic', 'code'],
    messages: [{ role: 'user', content: ' What is Dijkstra? ' }],
  });

  const kOtherUser = buildChatCacheKey({
    uid: 'user-b',
    subject: 'Algorithms',
    persona: 'Adaptive Tutor',
    preferredStyle: 'Concise',
    preferredLanguage: 'English',
    educationLevel: 'University',
    projectContext: '',
    activePlugins: ['code', 'socratic'],
    messages: [{ role: 'user', content: 'What is Dijkstra?' }],
  });

  assert.equal(k1, k2);
  assert.notEqual(k1, kOtherUser);
});

test('buildTitleCacheKey normalizes whitespace and casing and isolates distinct attachments', () => {
  const t1 = buildTitleCacheKey({ firstMessage: 'What is OSI model', subject: 'Networking' });
  const t2 = buildTitleCacheKey({ firstMessage: ' what is osi model ', subject: 'networking' });
  assert.equal(t1, t2);

  const a1 = buildTitleCacheKey({
    firstMessage: '',
    subject: 'Algorithms',
    attachmentSignature: 'document:trees.pdf',
  });
  const a2 = buildTitleCacheKey({
    firstMessage: '',
    subject: 'Algorithms',
    attachmentSignature: 'document:graphs.pdf',
  });
  assert.notEqual(a1, a2);
});
