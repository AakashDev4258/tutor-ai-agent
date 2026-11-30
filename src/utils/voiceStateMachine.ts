export type VoiceUiState = 'idle' | 'listening' | 'processing' | 'ready';

export interface VoiceMachineContext {
  state: VoiceUiState;
  interimTranscript: string;
  finalTranscript: string;
  error: string | null;
}

export const INITIAL_VOICE_CONTEXT: VoiceMachineContext = {
  state: 'idle',
  interimTranscript: '',
  finalTranscript: '',
  error: null,
};

export type VoiceAction =
  | { type: 'START_LISTENING' }
  | { type: 'SET_INTERIM'; transcript: string }
  | { type: 'START_PROCESSING'; interimTranscript?: string }
  | { type: 'TRANSCRIPT_READY'; transcript: string }
  | { type: 'MARK_SENT' }
  | { type: 'CANCEL' }
  | { type: 'FAIL'; error: string }
  | { type: 'CLEAR_ERROR' };

export function voiceReducer(
  ctx: VoiceMachineContext,
  action: VoiceAction
): VoiceMachineContext {
  switch (action.type) {
    case 'START_LISTENING':
      if (ctx.state === 'listening' || ctx.state === 'processing') {
        return ctx;
      }
      return {
        state: 'listening',
        interimTranscript: '',
        finalTranscript: '',
        error: null,
      };

    case 'SET_INTERIM':
      if (ctx.state !== 'listening') return ctx;
      return {
        ...ctx,
        interimTranscript: action.transcript,
      };

    case 'START_PROCESSING':
      if (ctx.state !== 'listening') return ctx;
      return {
        ...ctx,
        state: 'processing',
        interimTranscript:
          typeof action.interimTranscript === 'string'
            ? action.interimTranscript
            : ctx.interimTranscript,
      };

    case 'TRANSCRIPT_READY': {
      if (ctx.state !== 'listening' && ctx.state !== 'processing') {
        return ctx;
      }
      const cleaned = action.transcript.trim();
      if (!cleaned) {
        return {
          state: 'idle',
          interimTranscript: '',
          finalTranscript: '',
          error: 'No speech was detected. Please tap the microphone and try again.',
        };
      }
      return {
        state: 'ready',
        interimTranscript: '',
        finalTranscript: cleaned,
        error: null,
      };
    }

    case 'MARK_SENT':
    case 'CANCEL':
      return INITIAL_VOICE_CONTEXT;

    case 'FAIL':
      return {
        state: 'idle',
        interimTranscript: '',
        finalTranscript: '',
        error: action.error,
      };

    case 'CLEAR_ERROR':
      return ctx.error ? { ...ctx, error: null } : ctx;
  }
}

export function mapVoiceErrorMessage(codeOrMessage: string): string {
  const lower = codeOrMessage.toLowerCase();
  if (
    lower.includes('notallowederror') ||
    lower.includes('not-allowed') ||
    lower.includes('permission') ||
    lower.includes('denied')
  ) {
    return 'Microphone permission was denied. Allow microphone access in your browser settings to use voice input.';
  }
  if (
    lower.includes('notfounderror') ||
    lower.includes('audio-capture') ||
    lower.includes('requested device not found') ||
    lower.includes('no microphone')
  ) {
    return 'No working microphone was detected on this device.';
  }
  if (
    lower.includes('not-supported') ||
    lower.includes('unsupported') ||
    lower.includes('mediadevices')
  ) {
    return 'Voice input is not supported in this browser. Type your question below and press Enter.';
  }
  if (lower.includes('no-speech')) {
    return 'No speech was detected. Tap the microphone and speak your question.';
  }
  if (lower.includes('network')) {
    return 'Voice transcription hit a network error. Please check your connection and try again.';
  }
  if (lower.includes('aborted')) {
    return '';
  }
  return 'Voice recognition could not complete. Please try again or type your question.';
}

export interface AudioMetrics {
  volume: number;
  low: number;
  mid: number;
  high: number;
}

export function computeAudioMetrics(
  timeDomain: ArrayLike<number>,
  frequency: ArrayLike<number>
): AudioMetrics {
  const len = timeDomain.length;
  let sumSq = 0;
  for (let i = 0; i < len; i += 1) {
    const centered = (timeDomain[i] - 128) / 128;
    sumSq += centered * centered;
  }
  const rms = len > 0 ? Math.sqrt(sumSq / len) : 0;
  const noiseGated = Math.max(0, rms - 0.015) / 0.35;
  const volume = Math.min(1, Math.pow(noiseGated, 0.72));

  const freqLen = frequency.length;
  if (freqLen === 0) {
    return { volume, low: volume, mid: volume, high: volume };
  }

  const lowEnd = Math.max(1, Math.floor(freqLen * 0.14));
  const midEnd = Math.max(lowEnd + 1, Math.floor(freqLen * 0.48));

  const avgSlice = (start: number, end: number): number => {
    let sum = 0;
    const count = Math.max(1, end - start);
    for (let i = start; i < end; i += 1) {
      sum += frequency[i] / 255;
    }
    return Math.min(1, sum / count);
  };

  return {
    volume,
    low: avgSlice(0, lowEnd),
    mid: avgSlice(lowEnd, midEnd),
    high: avgSlice(midEnd, freqLen),
  };
}

export interface OrbKinematics {
  volume: number;
  scale: number;
  glow: number;
  waveIntensity: number;
  ringSpeed: number;
  processingMix: number;
}

export const INITIAL_ORB_KINEMATICS: OrbKinematics = {
  volume: 0,
  scale: 1,
  glow: 0.45,
  waveIntensity: 0.3,
  ringSpeed: 0.65,
  processingMix: 0,
};

export function dampValue(current: number, target: number, lambda: number, dt: number): number {
  const clampedDt = Math.min(0.1, Math.max(0, dt));
  return current + (target - current) * (1 - Math.exp(-lambda * clampedDt));
}

export function stepOrbKinematics(
  current: OrbKinematics,
  voiceState: VoiceUiState,
  rawVolume: number,
  dt: number
): OrbKinematics {
  const clampedVol = Math.min(1, Math.max(0, rawVolume));
  const isProcessing = voiceState === 'processing';
  const isActive = voiceState === 'listening' || isProcessing;

  const targetVolume = voiceState === 'listening' ? clampedVol : isProcessing ? 0.35 : 0;
  const targetScale =
    voiceState === 'listening'
      ? 1 + clampedVol * 0.24
      : isProcessing
        ? 0.94
        : 0.85;
  const targetGlow =
    voiceState === 'listening'
      ? 0.55 + clampedVol * 0.65
      : isProcessing
        ? 0.95
        : 0.2;
  const targetWave =
    voiceState === 'listening'
      ? 0.35 + clampedVol * 0.95
      : isProcessing
        ? 0.82
        : 0.15;
  const targetRingSpeed = isProcessing ? 2.4 : isActive ? 0.7 + clampedVol * 1.15 : 0.3;
  const targetProcessing = isProcessing ? 1 : 0;

  return {
    volume: dampValue(current.volume, targetVolume, 14, dt),
    scale: dampValue(current.scale, targetScale, 11, dt),
    glow: dampValue(current.glow, targetGlow, 9, dt),
    waveIntensity: dampValue(current.waveIntensity, targetWave, 10, dt),
    ringSpeed: dampValue(current.ringSpeed, targetRingSpeed, 6, dt),
    processingMix: dampValue(current.processingMix, targetProcessing, 7, dt),
  };
}
