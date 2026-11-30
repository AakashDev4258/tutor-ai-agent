import { useCallback, useEffect, useReducer, useRef } from 'react';
import { authorizedPost } from '../services/apiClient';
import {
  AudioMetrics,
  computeAudioMetrics,
  INITIAL_VOICE_CONTEXT,
  mapVoiceErrorMessage,
  voiceReducer,
  VoiceUiState,
} from '../utils/voiceStateMachine';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
  message?: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives?: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

const EMPTY_METRICS: AudioMetrics = { volume: 0, low: 0, mid: 0, high: 0 };

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Failed to encode audio recording.'));
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

export interface UseVoiceCommandResult {
  voiceState: VoiceUiState;
  interimTranscript: string;
  finalTranscript: string;
  voiceError: string | null;
  audioMetricsRef: React.MutableRefObject<AudioMetrics>;
  startListening: () => void;
  stopListening: () => void;
  cancelListening: () => void;
  markTranscriptSent: () => void;
  clearVoiceError: () => void;
}

export function useVoiceCommand(language = 'en-US'): UseVoiceCommandResult {
  const [ctx, dispatch] = useReducer(voiceReducer, INITIAL_VOICE_CONTEXT);
  const stateRef = useRef<VoiceUiState>(ctx.state);
  stateRef.current = ctx.state;

  const audioMetricsRef = useRef<AudioMetrics>({ ...EMPTY_METRICS });
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioRafRef = useRef<number | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recorderMimeRef = useRef<string>('audio/webm');
  const recorderStopPromiseRef = useRef<Promise<Blob | null> | null>(null);
  const sessionIdRef = useRef(0);
  const transcriptBufferRef = useRef('');
  const recognitionFailedRef = useRef(false);
  const finalizingRef = useRef(false);
  const maxDurationTimerRef = useRef<number | null>(null);

  const releaseAudioHardware = useCallback(() => {
    if (maxDurationTimerRef.current !== null) {
      window.clearTimeout(maxDurationTimerRef.current);
      maxDurationTimerRef.current = null;
    }
    if (audioRafRef.current !== null) {
      cancelAnimationFrame(audioRafRef.current);
      audioRafRef.current = null;
    }
    audioMetricsRef.current = { ...EMPTY_METRICS };

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track cleanup errors
        }
      });
      mediaStreamRef.current = null;
    }

    analyserRef.current = null;
    if (audioContextRef.current) {
      const ac = audioContextRef.current;
      audioContextRef.current = null;
      if (ac.state !== 'closed') {
        void ac.close().catch(() => {});
      }
    }
  }, []);

  const cleanupAll = useCallback(
    (abortRecognition: boolean) => {
      finalizingRef.current = false;

      if (recognitionRef.current) {
        const rec = recognitionRef.current;
        recognitionRef.current = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try {
          if (abortRecognition && typeof rec.abort === 'function') {
            rec.abort();
          } else {
            rec.stop();
          }
        } catch {
          // Ignore already stopped recognition errors
        }
      }

      if (mediaRecorderRef.current) {
        const mr = mediaRecorderRef.current;
        mediaRecorderRef.current = null;
        if (abortRecognition) {
          mr.ondataavailable = null;
          mr.onstop = null;
          mr.onerror = null;
        }
        try {
          if (mr.state !== 'inactive') {
            mr.stop();
          }
        } catch {
          // Ignore stop errors
        }
      }

      if (abortRecognition) {
        recordedChunksRef.current = [];
        recorderStopPromiseRef.current = null;
      }

      releaseAudioHardware();
    },
    [releaseAudioHardware]
  );

  const finalizeSession = useCallback(
    async (sessionId: number) => {
      if (finalizingRef.current || sessionIdRef.current !== sessionId) return;
      finalizingRef.current = true;

      const interimText = transcriptBufferRef.current.trim();
      dispatch({ type: 'START_PROCESSING', interimTranscript: interimText });

      // Stop recognition cleanly if still active
      if (recognitionRef.current) {
        const rec = recognitionRef.current;
        recognitionRef.current = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try {
          rec.stop();
        } catch {
          // Ignore
        }
      }

      // Stop MediaRecorder cleanly and collect buffered audio
      const pendingBlobPromise = recorderStopPromiseRef.current;
      if (mediaRecorderRef.current) {
        const mr = mediaRecorderRef.current;
        mediaRecorderRef.current = null;
        try {
          if (mr.state !== 'inactive') {
            mr.stop();
          }
        } catch {
          // Ignore
        }
      }

      // Immediately release mic tracks and AudioContext so hardware mic indicator stops
      releaseAudioHardware();

      // Brief processing beat so user sees "Understanding your question..." smoothly
      const minProcessingWait = new Promise((resolve) => window.setTimeout(resolve, 360));

      try {
        const [audioBlob] = await Promise.all([
          pendingBlobPromise ?? Promise.resolve(null),
          minProcessingWait,
        ]);

        if (sessionIdRef.current !== sessionId) return;

        // 1. Prefer live SpeechRecognition text if present
        const directTranscript = transcriptBufferRef.current.trim();
        if (directTranscript) {
          dispatch({ type: 'TRANSCRIPT_READY', transcript: directTranscript });
          return;
        }

        // 2. Fallback to real recorded audio transcription via /api/tutor/transcribe
        if (audioBlob && audioBlob.size > 800) {
          const base64 = await blobToBase64(audioBlob);
          if (sessionIdRef.current !== sessionId) return;

          const result = await authorizedPost<{ transcript?: string }>('/api/tutor/transcribe', {
            mimeType: audioBlob.type || recorderMimeRef.current || 'audio/webm',
            dataBase64: base64,
          });
          if (sessionIdRef.current !== sessionId) return;

          const serverTranscript = (result.transcript ?? '').trim();
          dispatch({ type: 'TRANSCRIPT_READY', transcript: serverTranscript });
          return;
        }

        // 3. No audio or speech captured
        dispatch({ type: 'TRANSCRIPT_READY', transcript: '' });
      } catch (err) {
        if (sessionIdRef.current !== sessionId) return;
        const rawMsg = err instanceof Error ? err.message : String(err);
        const mapped = mapVoiceErrorMessage(rawMsg) || rawMsg;
        dispatch({ type: 'FAIL', error: mapped });
      } finally {
        recordedChunksRef.current = [];
        recorderStopPromiseRef.current = null;
        if (sessionIdRef.current === sessionId) {
          finalizingRef.current = false;
        }
      }
    },
    [releaseAudioHardware]
  );

  const startListening = useCallback(() => {
    if (stateRef.current === 'listening' || stateRef.current === 'processing') {
      return;
    }

    const RecognitionCtor = getSpeechRecognitionCtor();
    const hasGetUserMedia =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');

    if (!hasGetUserMedia && !RecognitionCtor) {
      dispatch({
        type: 'FAIL',
        error: mapVoiceErrorMessage('unsupported'),
      });
      return;
    }

    cleanupAll(true);
    sessionIdRef.current += 1;
    const mySession = sessionIdRef.current;
    transcriptBufferRef.current = '';
    recognitionFailedRef.current = false;
    finalizingRef.current = false;
    recordedChunksRef.current = [];

    dispatch({ type: 'START_LISTENING' });

    const beginCapture = async () => {
      let stream: MediaStream | null = null;
      if (hasGetUserMedia) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
        } catch (err) {
          if (sessionIdRef.current !== mySession) return;
          const rawName =
            err instanceof DOMException
              ? `${err.name}: ${err.message}`
              : err instanceof Error
                ? err.message
                : 'NotAllowedError';
          const mapped = mapVoiceErrorMessage(rawName);
          cleanupAll(true);
          dispatch({
            type: 'FAIL',
            error: mapped || 'Microphone access is unavailable.',
          });
          return;
        }
      }

      if (sessionIdRef.current !== mySession) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }

      if (stream) {
        mediaStreamRef.current = stream;

        // Web Audio API real-time amplitude & band analysis
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          try {
            const audioCtx = new AudioCtx();
            if (audioCtx.state === 'suspended') {
              await audioCtx.resume().catch(() => {});
            }
            if (sessionIdRef.current !== mySession) {
              void audioCtx.close().catch(() => {});
              return;
            }
            const source = audioCtx.createMediaStreamSource(stream);
            const analyser = audioCtx.createAnalyser();
            analyser.fftSize = 256;
            analyser.smoothingTimeConstant = 0.72;
            source.connect(analyser);

            audioContextRef.current = audioCtx;
            analyserRef.current = analyser;

            const timeData = new Uint8Array(analyser.fftSize);
            const freqData = new Uint8Array(analyser.frequencyBinCount);

            const sampleAudio = () => {
              if (sessionIdRef.current !== mySession || !analyserRef.current) return;
              analyserRef.current.getByteTimeDomainData(timeData);
              analyserRef.current.getByteFrequencyData(freqData);
              audioMetricsRef.current = computeAudioMetrics(timeData, freqData);
              audioRafRef.current = requestAnimationFrame(sampleAudio);
            };
            audioRafRef.current = requestAnimationFrame(sampleAudio);
          } catch {
            // Audio visualisation gracefully degrades to idle breathing if AudioContext fails
          }
        }

        // Attach MediaRecorder on the SAME stream for reliable cross-browser transcription fallback
        if (typeof MediaRecorder !== 'undefined') {
          try {
            const chosenMime = pickSupportedRecorderMime();
            const recorder = chosenMime
              ? new MediaRecorder(stream, { mimeType: chosenMime })
              : new MediaRecorder(stream);
            recorderMimeRef.current = recorder.mimeType || chosenMime || 'audio/webm';
            mediaRecorderRef.current = recorder;

            recorderStopPromiseRef.current = new Promise<Blob | null>((resolve) => {
              recorder.ondataavailable = (ev) => {
                if (ev.data && ev.data.size > 0) {
                  recordedChunksRef.current.push(ev.data);
                }
              };
              recorder.onerror = () => resolve(null);
              recorder.onstop = () => {
                if (recordedChunksRef.current.length === 0) {
                  resolve(null);
                  return;
                }
                resolve(
                  new Blob(recordedChunksRef.current, {
                    type: recorder.mimeType || recorderMimeRef.current || 'audio/webm',
                  })
                );
              };
            });

            recorder.start(250);
          } catch {
            recorderStopPromiseRef.current = null;
          }
        }
      }

      // Attach Web Speech API recognition when available
      if (RecognitionCtor) {
        try {
          const recognition = new RecognitionCtor();
          recognition.continuous = false;
          recognition.interimResults = true;
          recognition.lang = language;
          recognition.maxAlternatives = 1;

          recognition.onresult = (event) => {
            if (sessionIdRef.current !== mySession) return;
            const parts: string[] = [];
            for (let i = 0; i < event.results.length; i += 1) {
              const phrase = event.results[i]?.[0]?.transcript ?? '';
              if (phrase.trim()) parts.push(phrase.trim());
            }
            const combined = parts.join(' ').trim();
            transcriptBufferRef.current = combined;
            dispatch({ type: 'SET_INTERIM', transcript: combined });
          };

          recognition.onerror = (event) => {
            if (sessionIdRef.current !== mySession) return;
            const code = (event.error || event.message || '').toLowerCase();
            if (
              code === 'not-allowed' ||
              (code === 'service-not-allowed' && !mediaRecorderRef.current)
            ) {
              cleanupAll(true);
              dispatch({
                type: 'FAIL',
                error: mapVoiceErrorMessage(code),
              });
              return;
            }
            if (code === 'aborted') return;
            // Allow MediaRecorder fallback to complete if audio was captured
            recognitionFailedRef.current = true;
          };

          recognition.onend = () => {
            if (sessionIdRef.current !== mySession) return;
            if (
              recognitionFailedRef.current &&
              !transcriptBufferRef.current.trim() &&
              mediaRecorderRef.current
            ) {
              // Keep listening via MediaRecorder until the student taps Stop or max cap fires
              return;
            }
            void finalizeSession(mySession);
          };

          recognitionRef.current = recognition;
          recognition.start();
        } catch {
          // If SpeechRecognition fails to start, MediaRecorder handles transcription cleanly
        }
      }

      // Safety cap at 60s so open mics cannot run indefinitely
      maxDurationTimerRef.current = window.setTimeout(() => {
        if (sessionIdRef.current === mySession && stateRef.current === 'listening') {
          void finalizeSession(mySession);
        }
      }, 60_000);
    };

    void beginCapture();
  }, [cleanupAll, finalizeSession, language]);

  const stopListening = useCallback(() => {
    if (stateRef.current !== 'listening') return;
    void finalizeSession(sessionIdRef.current);
  }, [finalizeSession]);

  const cancelListening = useCallback(() => {
    sessionIdRef.current += 1;
    transcriptBufferRef.current = '';
    cleanupAll(true);
    dispatch({ type: 'CANCEL' });
  }, [cleanupAll]);

  const markTranscriptSent = useCallback(() => {
    dispatch({ type: 'MARK_SENT' });
  }, []);

  const clearVoiceError = useCallback(() => {
    dispatch({ type: 'CLEAR_ERROR' });
  }, []);

  useEffect(() => {
    return () => {
      sessionIdRef.current += 1;
      cleanupAll(true);
    };
  }, [cleanupAll]);

  return {
    voiceState: ctx.state,
    interimTranscript: ctx.interimTranscript,
    finalTranscript: ctx.finalTranscript,
    voiceError: ctx.error,
    audioMetricsRef,
    startListening,
    stopListening,
    cancelListening,
    markTranscriptSent,
    clearVoiceError,
  };
}
