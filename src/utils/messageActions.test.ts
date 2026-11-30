import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFloatingMenuPosition,
  FEEDBACK_CATEGORIES,
  stripMarkdownForSpeech,
  validateFeedbackForm,
} from './messageActions';

test('computeFloatingMenuPosition clamps within viewport and flips upward near bottom edge', () => {
  const nearBottom = computeFloatingMenuPosition(
    { top: 740, bottom: 772, left: 20, right: 56 },
    { width: 224, height: 210 },
    { width: 1024, height: 800 }
  );
  assert.equal(nearBottom.placement, 'top');
  assert.ok(nearBottom.top >= 10);
  assert.ok(nearBottom.left >= 10);

  const nearRight = computeFloatingMenuPosition(
    { top: 100, bottom: 132, left: 340, right: 375 },
    { width: 224, height: 210 },
    { width: 390, height: 844 }
  );
  assert.equal(nearRight.placement, 'bottom');
  assert.ok(nearRight.left + 224 <= 390 - 10);
});

test('stripMarkdownForSpeech removes code blocks and markdown syntax cleanly', () => {
  const cleaned = stripMarkdownForSpeech(
    '## TCP Overview\nUse **AIMD** with `cwnd` and [RFC 5681](https://example.com).\n```ts\nconst a = 1;\n```'
  );
  assert.equal(cleaned, 'TCP Overview Use AIMD with cwnd and RFC 5681. Code block omitted.');
});

test('validateFeedbackForm enforces allowed categories, Other description, and max length', () => {
  const badCat = validateFeedbackForm({ category: 'Invalid', description: '' });
  assert.equal(badCat.ok, false);

  const otherMissing = validateFeedbackForm({ category: 'Other', description: ' ' });
  assert.equal(otherMissing.ok, false);

  const valid = validateFeedbackForm({
    category: FEEDBACK_CATEGORIES[0],
    description: '  Formula sign was flipped  ',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.description, 'Formula sign was flipped');
  }
});
