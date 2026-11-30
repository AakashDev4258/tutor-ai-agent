import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNextWordRevealLength, getAdaptiveWordsPerTick } from './wordStream';

test('computeNextWordRevealLength advances strictly one word at a time while preserving spacing and markdown', () => {
  const text = '**OSI Model** has\n7 layers.';
  const step1 = computeNextWordRevealLength(text, 0, 1);
  assert.equal(text.slice(0, step1), '**OSI ');

  const step2 = computeNextWordRevealLength(text, step1, 1);
  assert.equal(text.slice(0, step2), '**OSI Model** ');

  const step3 = computeNextWordRevealLength(text, step2, 1);
  assert.equal(text.slice(0, step3), '**OSI Model** has\n');

  const step4 = computeNextWordRevealLength(text, step3, 1);
  assert.equal(text.slice(0, step4), '**OSI Model** has\n7 ');

  const step5 = computeNextWordRevealLength(text, step4, 1);
  assert.equal(text.slice(0, step5), text);
});

test('getAdaptiveWordsPerTick reveals 1 word per tick normally and speeds up only on large trailing backlog', () => {
  assert.equal(getAdaptiveWordsPerTick(120, false), 1);
  assert.equal(getAdaptiveWordsPerTick(700, false), 3);
  assert.equal(getAdaptiveWordsPerTick(80, true), 1);
  assert.equal(getAdaptiveWordsPerTick(500, true), 6);
});
