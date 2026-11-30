import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAudioMetrics,
  INITIAL_ORB_KINEMATICS,
  INITIAL_VOICE_CONTEXT,
  mapVoiceErrorMessage,
  stepOrbKinematics,
  voiceReducer,
} from './voiceStateMachine';

test('voiceReducer transitions cleanly through Idle -> Listening -> Processing -> Ready -> Idle', () => {
  let ctx = voiceReducer(INITIAL_VOICE_CONTEXT, { type: 'START_LISTENING' });
  assert.equal(ctx.state, 'listening');
  assert.equal(ctx.error, null);

  // Duplicate START_LISTENING while already listening is ignored cleanly
  const dup = voiceReducer(ctx, { type: 'START_LISTENING' });
  assert.equal(dup, ctx);

  ctx = voiceReducer(ctx, { type: 'SET_INTERIM', transcript: 'what is' });
  assert.equal(ctx.interimTranscript, 'what is');

  ctx = voiceReducer(ctx, { type: 'START_PROCESSING', interimTranscript: 'what is tcp' });
  assert.equal(ctx.state, 'processing');
  assert.equal(ctx.interimTranscript, 'what is tcp');

  ctx = voiceReducer(ctx, { type: 'TRANSCRIPT_READY', transcript: '  What is TCP congestion control?  ' });
  assert.equal(ctx.state, 'ready');
  assert.equal(ctx.finalTranscript, 'What is TCP congestion control?');

  ctx = voiceReducer(ctx, { type: 'MARK_SENT' });
  assert.deepEqual(ctx, INITIAL_VOICE_CONTEXT);
});

test('voiceReducer rejects empty transcript back to idle with helpful message and allows cancellation', () => {
  let ctx = voiceReducer(INITIAL_VOICE_CONTEXT, { type: 'START_LISTENING' });
  ctx = voiceReducer(ctx, { type: 'START_PROCESSING' });
  ctx = voiceReducer(ctx, { type: 'TRANSCRIPT_READY', transcript: '   ' });
  assert.equal(ctx.state, 'idle');
  assert.match(ctx.error ?? '', /No speech was detected/);

  const listening = voiceReducer(INITIAL_VOICE_CONTEXT, { type: 'START_LISTENING' });
  const cancelled = voiceReducer(listening, { type: 'CANCEL' });
  assert.deepEqual(cancelled, INITIAL_VOICE_CONTEXT);
});

test('mapVoiceErrorMessage handles permission denial, missing mic, unsupported browser, and network issues', () => {
  assert.match(mapVoiceErrorMessage('NotAllowedError: Permission denied'), /permission was denied/i);
  assert.match(mapVoiceErrorMessage('NotFoundError: Requested device not found'), /No working microphone/i);
  assert.match(mapVoiceErrorMessage('SpeechRecognition not-supported'), /not supported/i);
  assert.match(mapVoiceErrorMessage('network'), /network error/i);
  assert.equal(mapVoiceErrorMessage('aborted'), '');
});

test('computeAudioMetrics stays silent on baseline 128 waveform and scales up cleanly on loud audio', () => {
  const silentWave = new Uint8Array(64).fill(128);
  const silentFreq = new Uint8Array(32).fill(0);
  const quiet = computeAudioMetrics(silentWave, silentFreq);
  assert.equal(quiet.volume, 0);
  assert.equal(quiet.low, 0);

  const loudWave = Uint8Array.from({ length: 64 }, (_, i) => (i % 2 === 0 ? 220 : 36));
  const loudFreq = new Uint8Array(32).fill(190);
  const loud = computeAudioMetrics(loudWave, loudFreq);
  assert.ok(loud.volume > 0.7);
  assert.ok(loud.mid > 0.7);
});

test('stepOrbKinematics expands orb scale on loud speech and speeds up rings during processing', () => {
  let k = INITIAL_ORB_KINEMATICS;
  for (let i = 0; i < 12; i += 1) {
    k = stepOrbKinematics(k, 'listening', 0.85, 0.016);
  }
  assert.ok(k.scale > 1.1);
  assert.ok(k.glow > 0.8);
  assert.ok(k.processingMix < 0.05);

  let p = k;
  for (let i = 0; i < 20; i += 1) {
    p = stepOrbKinematics(p, 'processing', 0, 0.016);
  }
  assert.ok(p.processingMix > 0.85);
  assert.ok(p.ringSpeed > 2.0);
});
