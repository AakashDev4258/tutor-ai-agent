import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGeneratedTitleToChats,
  buildClientTitleRequestAttachments,
  buildFallbackChatTitle,
  DEFAULT_CHAT_TITLE,
  isGenericBannedTitle,
  isPlaceholderChatTitle,
  sanitizeGeneratedTitle,
  shouldAutoGenerateChatTitle,
} from './chatTitle';
import { ChatSession } from '../types/tutor';

test('isPlaceholderChatTitle identifies default placeholders and preserves custom titles', () => {
  assert.equal(isPlaceholderChatTitle(DEFAULT_CHAT_TITLE), true);
  assert.equal(isPlaceholderChatTitle('new chat'), true);
  assert.equal(isPlaceholderChatTitle('New Study Session'), true);
  assert.equal(isPlaceholderChatTitle(''), true);
  assert.equal(isPlaceholderChatTitle('Understanding OSI Model'), false);
  assert.equal(isPlaceholderChatTitle('My Midterm Notes'), false);
});

test('sanitizeGeneratedTitle strips quotes, emojis, prefixes, punctuation and rejects generic titles', () => {
  assert.equal(
    sanitizeGeneratedTitle('"Title: 🚀 Understanding OSI Model!"'),
    'Understanding OSI Model'
  );
  assert.equal(
    sanitizeGeneratedTitle('**HTTP vs HTTPS Explained** 📚'),
    'HTTP vs HTTPS Explained'
  );
  assert.equal(
    sanitizeGeneratedTitle('One Two Three Four Five Six Seven Eight Nine'),
    'One Two Three Four Five Six Seven'
  );
  assert.equal(sanitizeGeneratedTitle('New Conversation', 'Computer Networks'), '');
  assert.equal(sanitizeGeneratedTitle('AI Chat', 'Computer Networks'), '');
  assert.equal(sanitizeGeneratedTitle('General Discussion', 'Computer Networks'), '');
  assert.equal(sanitizeGeneratedTitle('Computer Networks Session', 'Computer Networks'), '');
});

test('buildFallbackChatTitle derives clean topic titles and handles short/attachment messages', () => {
  assert.equal(
    buildFallbackChatTitle({
      firstMessage: 'Explain the difference between TCP and UDP?',
      subject: 'Computer Networks',
    }),
    'TCP vs UDP Explained'
  );
  assert.equal(
    buildFallbackChatTitle({
      firstMessage: 'Binary search',
      subject: 'Algorithms',
    }),
    'Binary Search'
  );
  assert.equal(
    buildFallbackChatTitle({
      firstMessage: 'hi',
      subject: 'General Studies',
    }),
    'Quick Study Question'
  );
  assert.equal(
    buildFallbackChatTitle({
      firstMessage: '',
      subject: 'General Studies',
      attachments: [{ name: 'binary_trees_notes.pdf', kind: 'pdf' }],
    }),
    'Binary Trees Notes'
  );
  assert.equal(
    buildFallbackChatTitle({
      firstMessage: '',
      subject: 'General Studies',
      attachments: [{ name: 'IMG_20261128.png', kind: 'image' }],
    }),
    'Image Study Question'
  );
});

test('shouldAutoGenerateChatTitle blocks subsequent messages, duplicates, and custom titles', () => {
  const attempted = new Set<string>(['conv-already']);

  assert.equal(
    shouldAutoGenerateChatTitle({
      chatId: 'conv-1',
      isFirstMessage: true,
      currentTitle: 'New Chat',
      attemptedChatIds: attempted,
      hasInputContext: true,
    }),
    true
  );

  assert.equal(
    shouldAutoGenerateChatTitle({
      chatId: 'conv-already',
      isFirstMessage: true,
      currentTitle: 'New Chat',
      attemptedChatIds: attempted,
      hasInputContext: true,
    }),
    false
  );

  assert.equal(
    shouldAutoGenerateChatTitle({
      chatId: 'conv-2',
      isFirstMessage: false,
      currentTitle: 'New Chat',
      attemptedChatIds: attempted,
      hasInputContext: true,
    }),
    false
  );

  assert.equal(
    shouldAutoGenerateChatTitle({
      chatId: 'conv-3',
      isFirstMessage: true,
      currentTitle: 'Custom Renamed Chat',
      attemptedChatIds: attempted,
      hasInputContext: true,
    }),
    false
  );
});

test('applyGeneratedTitleToChats preserves timestamps, order, and manual renames', () => {
  const sessions: ChatSession[] = [
    {
      id: 'c1',
      title: 'New Chat',
      subject: 'Computer Networks',
      timeAgo: 'now',
      updatedAt: 2000,
    },
    {
      id: 'c2',
      title: 'Manual Custom Title',
      subject: 'DBMS',
      timeAgo: '5m',
      updatedAt: 1000,
    },
  ];

  const updated = applyGeneratedTitleToChats(sessions, 'c1', 'TCP vs UDP Explained');
  assert.equal(updated[0].title, 'TCP vs UDP Explained');
  assert.equal(updated[0].timeAgo, 'now');
  assert.equal(updated[0].updatedAt, 2000);

  // Manual title on c2 must never be overwritten even if targeted
  const untouched = applyGeneratedTitleToChats(updated, 'c2', 'Should Not Overwrite');
  assert.equal(untouched[1].title, 'Manual Custom Title');
});

test('buildClientTitleRequestAttachments includes image base64 only when text caption is short/empty', () => {
  const withText = buildClientTitleRequestAttachments(
    [
      {
        id: 'a1',
        name: 'circuit.png',
        mimeType: 'image/png',
        kind: 'image',
        dataBase64: 'AAAABBBB',
      },
    ],
    'Explain this logic gate circuit diagram'
  );
  assert.equal(withText[0].dataBase64, undefined);

  const withoutText = buildClientTitleRequestAttachments(
    [
      {
        id: 'a1',
        name: 'circuit.png',
        mimeType: 'image/png',
        kind: 'image',
        dataBase64: 'AAAABBBB',
      },
    ],
    ''
  );
  assert.equal(withoutText[0].dataBase64, 'AAAABBBB');
  assert.equal(isGenericBannedTitle('New Conversation'), true);
});
