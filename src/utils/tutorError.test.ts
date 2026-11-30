import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyTutorError } from './tutorError';

test('classifies provider timeout and first-byte timeout distinctly from network errors', () => {
  const firstByte = classifyTutorError({
    abortReason: 'first_byte_timeout',
    hadPartialContent: false,
  });
  assert.equal(firstByte.category, 'provider_timeout');
  assert.equal(firstByte.retryable, true);
  assert.match(firstByte.message, /took too long to start responding/i);

  const partialTimeout = classifyTutorError({
    abortReason: 'stream_idle_timeout',
    hadPartialContent: true,
  });
  assert.equal(partialTimeout.category, 'provider_timeout');
  assert.match(partialTimeout.message, /partial output/i);
});

test('classifies rate limit, invalid API key, model unavailable, malformed response, network error, and cancellation', () => {
  assert.equal(
    classifyTutorError({ status: 429, code: 'RATE_LIMIT' }).category,
    'rate_limit'
  );
  const badKey = classifyTutorError({ status: 403, code: 'INVALID_API_KEY' });
  assert.equal(badKey.category, 'invalid_api_key');
  assert.equal(badKey.retryable, false);

  assert.equal(
    classifyTutorError({ status: 503, code: 'MODEL_UNAVAILABLE' }).category,
    'model_unavailable'
  );
  assert.equal(
    classifyTutorError({ status: 502, code: 'MALFORMED_RESPONSE' }).category,
    'malformed_response'
  );
  assert.equal(
    classifyTutorError({ message: 'TypeError: Failed to fetch' }).category,
    'network_error'
  );
  assert.equal(
    classifyTutorError({ abortReason: 'user_cancelled', hadPartialContent: true }).category,
    'user_cancelled'
  );
});

test('classifies unexpected mid-stream closure as stream_interrupted when partial text exists', () => {
  const interrupted = classifyTutorError({
    code: 'STREAM_INTERRUPTED',
    message: 'Stream interrupted before completion.',
    hadPartialContent: true,
  });
  assert.equal(interrupted.category, 'stream_interrupted');
  assert.equal(interrupted.retryable, true);
  assert.match(interrupted.message, /partial text/i);
});
