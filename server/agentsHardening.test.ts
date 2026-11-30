import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatGeminiError,
  GEMINI_FALLBACK_MODEL,
  GEMINI_FAST_MODEL,
  GEMINI_MODEL,
  getPrimaryStreamCircuitState,
  isModelUnavailableError,
  markPrimaryStreamHealthy,
  markPrimaryStreamUnhealthy,
  resetPrimaryStreamHealth,
  shouldBypassPrimaryStream,
} from './geminiClient';
import { selectTutorModels } from './agents/personalTutorAgent';
import { normalizeStudyPlanTasksWithBudget } from './agents/learningPathAgent';
import { aggregateProgressMetrics } from './agents/progressAgent';

test('isModelUnavailableError triggers fallback for 503, 429, 404, and STREAM_TIMEOUT', () => {
  assert.equal(isModelUnavailableError(new Error('503 UNAVAILABLE')), true);
  assert.equal(isModelUnavailableError(new Error('429 RESOURCE_EXHAUSTED')), true);
  assert.equal(isModelUnavailableError(new Error('404 NOT_FOUND')), true);
  assert.equal(isModelUnavailableError(new Error('STREAM_TIMEOUT: first chunk stalled')), true);
  assert.equal(isModelUnavailableError(new Error('403 PERMISSION_DENIED')), false);
});

test('formatGeminiError maps timeout, rate limit, invalid key, unavailable, and malformed codes accurately', () => {
  const timeout = formatGeminiError(new Error('STREAM_TIMEOUT'));
  assert.equal(timeout.status, 504);
  assert.equal(timeout.code, 'PROVIDER_TIMEOUT');

  const rate = formatGeminiError(new Error('429 RESOURCE_EXHAUSTED'));
  assert.equal(rate.status, 429);
  assert.equal(rate.code, 'RATE_LIMIT');

  const badKey = formatGeminiError(new Error('403 API_KEY_INVALID'));
  assert.equal(badKey.status, 403);
  assert.equal(badKey.code, 'INVALID_API_KEY');

  const malformed = formatGeminiError(new SyntaxError('Unexpected end of JSON input'));
  assert.equal(malformed.status, 502);
  assert.equal(malformed.code, 'MALFORMED_RESPONSE');
});

test('primary stream circuit breaker bypasses unhealthy primary during cooldown and recovers after expiry', () => {
  resetPrimaryStreamHealth();
  const t0 = 1_000_000;
  assert.equal(shouldBypassPrimaryStream(t0), false);

  markPrimaryStreamUnhealthy('STREAM_TIMEOUT: openStream(gemini-4-hydrogen)', 30_000, t0);
  assert.equal(shouldBypassPrimaryStream(t0 + 10_000), true);
  assert.equal(getPrimaryStreamCircuitState(t0 + 10_000).unhealthy, true);
  assert.equal(getPrimaryStreamCircuitState(t0 + 10_000).cooldownRemainingMs, 20_000);

  // Cooldown expires cleanly
  assert.equal(shouldBypassPrimaryStream(t0 + 30_001), false);

  // Explicit recovery clears cooldown immediately
  markPrimaryStreamUnhealthy('503 UNAVAILABLE', 60_000, t0);
  assert.equal(shouldBypassPrimaryStream(t0 + 1_000), true);
  markPrimaryStreamHealthy();
  assert.equal(shouldBypassPrimaryStream(t0 + 1_000), false);
});

test('selectTutorModels routes simple Q&A directly to fast model and honors primary bypass', () => {
  const simpleHealthy = selectTutorModels({
    complexity: 'simple',
    hasAttachments: false,
    bypassPrimary: false,
  });
  assert.equal(simpleHealthy.primaryModel, GEMINI_FAST_MODEL);
  assert.equal(simpleHealthy.fallbackModel, GEMINI_MODEL);

  const deepHealthy = selectTutorModels({
    complexity: 'deep',
    hasAttachments: false,
    bypassPrimary: false,
  });
  assert.equal(deepHealthy.primaryModel, GEMINI_MODEL);
  assert.equal(deepHealthy.fallbackModel, GEMINI_FALLBACK_MODEL);

  const deepBypassed = selectTutorModels({
    complexity: 'deep',
    hasAttachments: false,
    bypassPrimary: true,
  });
  assert.equal(deepBypassed.primaryModel, GEMINI_FALLBACK_MODEL);
  assert.equal(deepBypassed.fallbackModel, null);

  const simpleWithAttachment = selectTutorModels({
    complexity: 'simple',
    hasAttachments: true,
    bypassPrimary: false,
  });
  assert.equal(simpleWithAttachment.primaryModel, GEMINI_MODEL);
});

test('normalizeStudyPlanTasksWithBudget caps tasks on the same day by dailyMinutes and preserves unique IDs', () => {
  const tasks = normalizeStudyPlanTasksWithBudget(
    [
      {
        day: 'Day 1',
        timeSlot: '09:00',
        subject: 'Computer Networks',
        topic: 'OSI Layers',
        durationMinutes: 45,
        priority: 'high',
      },
      {
        day: 'Day 1',
        timeSlot: '10:00',
        subject: 'Computer Networks',
        topic: 'TCP Congestion',
        durationMinutes: 60,
        priority: 'normal',
      },
      {
        day: 'Day 2',
        timeSlot: '09:00',
        subject: 'DBMS',
        topic: 'Normalization',
        durationMinutes: 50,
        priority: 'medium',
      },
    ],
    60
  );

  assert.equal(tasks.length, 3);
  assert.notEqual(tasks[0].id, tasks[1].id);
  // Day 1 task 1 = 45 min, task 2 gets capped to remaining 15 min so Day 1 total = 60 min
  assert.equal(tasks[0].durationMinutes, 45);
  assert.equal(tasks[1].durationMinutes, 15);
  // Day 2 starts with fresh 60m budget
  assert.equal(tasks[2].durationMinutes, 50);
});

test('aggregateProgressMetrics defensively filters NaN/empty subjects and clamps mastery scores', () => {
  const result = aggregateProgressMetrics([
    { subject: '', score: 90, weakTopics: ['Ignored'] },
    { subject: 'Networks', score: Number.NaN, weakTopics: ['IgnoredNaN'] },
    { subject: 'Networks', score: 135, weakTopics: [] },
    { subject: 'DBMS', score: 50, weakTopics: ['3NF'] },
  ]);

  assert.equal(result.subjectPerformance.Networks, 100);
  assert.equal(result.subjectPerformance.DBMS, 50);
  assert.ok(result.recurringWeaknesses.includes('3NF'));
  assert.equal(result.recurringWeaknesses.includes('Ignored'), false);
});
