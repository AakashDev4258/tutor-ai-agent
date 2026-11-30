import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConciseTutorSystemPrompt,
  optimizeChatHistory,
  OptimizableChatMessage,
} from './chatContextOptimizer';
import { StudentContext } from '../agents/types';

test('optimizeChatHistory caps long history and preserves latest turn with attachments', () => {
  const messages: OptimizableChatMessage[] = Array.from({ length: 16 }, (_, idx) => ({
    role: idx % 2 === 0 ? 'user' : 'assistant',
    content: `Turn ${idx + 1}: ` + 'x'.repeat(300),
    attachments:
      idx === 2
        ? [{ name: 'old.png', mimeType: 'image/png', kind: 'image', dataBase64: 'AAA' }]
        : idx === 15
          ? [{ name: 'new.png', mimeType: 'image/png', kind: 'image', dataBase64: 'BBB' }]
          : undefined,
  }));

  const result = optimizeChatHistory(messages, {
    maxMessages: 6,
    maxTotalChars: 5000,
  });

  assert.equal(result.originalCount, 16);
  assert.equal(result.messages[0].role, 'user');
  assert.equal(result.keptCount, 6);
  assert.equal(result.trimmedCount, 10);
  assert.equal(result.messages[0].content.startsWith('Turn 11:'), true);
  assert.equal(result.messages[result.messages.length - 1].content.startsWith('Turn 16:'), true);
  assert.equal(result.messages[result.messages.length - 1].attachments?.[0]?.name, 'new.png');
  assert.equal(result.hasAttachments, true);

  // When ending on a user turn (15 items, index 14 = user), slice(-6) starts at index 9 (assistant)
  // and must drop that leading assistant turn so Gemini always receives a user-first history.
  const oddEnded = optimizeChatHistory(messages.slice(0, 15), {
    maxMessages: 6,
    maxTotalChars: 5000,
  });
  assert.equal(oddEnded.messages[0].role, 'user');
  assert.equal(oddEnded.keptCount, 5);
  assert.equal(oddEnded.messages[0].content.startsWith('Turn 11:'), true);
});

test('optimizeChatHistory strips heavy attachments from older turns while preserving text marker when empty', () => {
  const messages: OptimizableChatMessage[] = [
    {
      role: 'user',
      content: '',
      attachments: [{ name: 'notes.pdf', mimeType: 'application/pdf', kind: 'pdf', dataBase64: 'BIGDATA' }],
    },
    {
      role: 'assistant',
      content: 'I reviewed notes.pdf.',
    },
    {
      role: 'user',
      content: 'Summarize point 2 concisely.',
    },
  ];

  const result = optimizeChatHistory(messages);
  assert.equal(result.messages[0].attachments, undefined);
  assert.equal(result.messages[0].content, '[Previously shared: notes.pdf]');
  assert.equal(result.hasAttachments, false);
});

test('optimizeChatHistory preserves the latest turn and never starts with an assistant turn under tight char budgets', () => {
  const messages: OptimizableChatMessage[] = [
    { role: 'user', content: 'A'.repeat(400) },
    { role: 'assistant', content: 'B'.repeat(400) },
    { role: 'user', content: 'Explain binary search briefly.' },
  ];

  const result = optimizeChatHistory(messages, { maxTotalChars: 500 });
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].role, 'user');
  assert.equal(result.messages[0].content, 'Explain binary search briefly.');
});

test('optimizeChatHistory merges consecutive same-role turns and drops leading assistant turns', () => {
  const messages: OptimizableChatMessage[] = [
    { role: 'assistant', content: 'Orphan welcome' },
    { role: 'user', content: 'First question' },
    { role: 'user', content: 'Follow-up after error' },
    { role: 'assistant', content: 'Answer 1' },
    { role: 'user', content: 'What is SDLC?' },
  ];

  const result = optimizeChatHistory(messages);
  assert.deepEqual(
    result.messages.map((m) => m.role),
    ['user', 'assistant', 'user']
  );
  assert.match(result.messages[0].content, /First question\n\nFollow-up after error/);
  assert.equal(result.messages[2].content, 'What is SDLC?');
});

test('buildConciseTutorSystemPrompt preserves personalization and mode hints compactly', () => {
  const student: StudentContext = {
    uid: 'u1',
    name: 'Aakash',
    educationLevel: 'University',
    preferredStyle: 'Step-by-step & clear',
    preferredLanguage: 'English',
    persona: 'Adaptive Tutor',
    subjects: ['Computer Networks'],
    learningGoals: 'Master TCP/IP fundamentals',
    strengths: ['HTTP'],
    weaknesses: ['Congestion Control', 'Subnetting'],
  };

  const prompt = buildConciseTutorSystemPrompt({
    student,
    subject: 'Computer Networks',
    projectContext: 'Week 4: OSI Model & TCP AIMD',
    activePlugins: ['socratic', 'code'],
  });

  assert.match(prompt, /Aakash/);
  assert.match(prompt, /Computer Networks/);
  assert.match(prompt, /Congestion Control, Subnetting/);
  assert.match(prompt, /Socratic:/);
  assert.match(prompt, /Code:/);
  assert.match(prompt, /Answer ONLY the question asked/);
  assert.ok(prompt.length < 850);
});
