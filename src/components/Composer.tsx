import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  Send,
  Square,
  X,
} from 'lucide-react';
import { authorizedPost } from '../services/apiClient';
import {
  deleteFileFromSupabaseStorage,
  uploadFileToSupabaseStorage,
  validateClientFile,
} from '../services/storageService';
import { ChatAttachment, FontSizeOption } from '../types/tutor';
import { getFontScale } from '../utils/appearanceScale';
import { AudioMetrics, VoiceUiState } from '../utils/voiceStateMachine';
import { VoiceOrbCanvas } from './VoiceOrbCanvas';

interface ComposerProps {
  disabled: boolean;
  fontSize?: FontSizeOption;
  variant?: 'docked' | 'hero';
  placeholder?: string;
  voiceState: VoiceUiState;
  interimTranscript: string;
  finalTranscript: string;
  voiceError: string | null;
  audioMetricsRef: React.MutableRefObject<AudioMetrics>;
  onStartVoice: () => void;
  onStopVoice: () => void;
  onCancelVoice: () => void;
  onMarkVoiceSent: () => void;
  onDismissVoiceError: () => void;
  onSendMessage: (text: string, attachments: ChatAttachment[]) => void;
  onStopStreaming?: () => void;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read file.'));
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read text document.'));
    };
    reader.onerror = () => reject(new Error('Could not read text document.'));
    reader.readAsText(file);
  });
}

export const Composer: React.FC<ComposerProps> = ({
  disabled,
  fontSize = 'md',
  variant = 'docked',
  placeholder,
  voiceState,
  interimTranscript,
  finalTranscript,
  voiceError,
  audioMetricsRef,
  onStartVoice,
  onStopVoice,
  onCancelVoice,
  onMarkVoiceSent,
  onDismissVoiceError,
  onSendMessage,
  onStopStreaming,
}) => {
  const isHero = variant === 'hero';
  const resolvedPlaceholder =
    placeholder ?? (isHero ? 'Ask anything about your studies...' : 'Ask anything...');
  const composerTextClass = getFontScale(fontSize).composerClass;
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadingPct, setUploadingPct] = useState<number | null>(null);
  const [isOrbFadingOut, setIsOrbFadingOut] = useState(false);

  const [isCompactViewport, setIsCompactViewport] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const prevVoiceStateRef = useRef<VoiceUiState>(voiceState);

  const isVoiceOrbActive = voiceState === 'listening' || voiceState === 'processing';

  useEffect(() => {
    const syncViewport = () => {
      setIsCompactViewport(window.innerWidth < 420);
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, []);

  // Auto-resize multiline composer textarea
  useEffect(() => {
    const el = textAreaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const minHeight = isHero ? 44 : 28;
    const maxHeight = isHero ? 168 : 144;
    const nextHeight = Math.min(maxHeight, Math.max(minHeight, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
  }, [text, isHero]);

  // Populate recognized transcript into editable input when transitioning into 'ready'
  useEffect(() => {
    const prev = prevVoiceStateRef.current;
    prevVoiceStateRef.current = voiceState;

    if (voiceState === 'ready' && finalTranscript) {
      setText((existing) => {
        const trimmedExisting = existing.trim();
        return trimmedExisting ? `${trimmedExisting} ${finalTranscript}` : finalTranscript;
      });
      setIsOrbFadingOut(true);
      const timer = window.setTimeout(() => {
        setIsOrbFadingOut(false);
        textAreaRef.current?.focus();
      }, 210);
      return () => window.clearTimeout(timer);
    }

    if ((prev === 'listening' || prev === 'processing') && voiceState === 'idle') {
      setIsOrbFadingOut(false);
    }
  }, [voiceState, finalTranscript]);

  const processSelectedFiles = async (files: File[], source: 'image' | 'document') => {
    setUploadError(null);
    for (const file of files) {
      const err = validateClientFile(file);
      if (err) {
        setUploadError(err);
        continue;
      }

      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const isImage =
        source === 'image' ||
        file.type === 'image/jpeg' ||
        file.type === 'image/jpg' ||
        file.type === 'image/png';

      if (source === 'image' && !isImage) {
        setUploadError(`"${file.name}" is not a JPG, JPEG, or PNG image.`);
        continue;
      }

      setUploadingPct(10);
      try {
        let attachmentPayload: ChatAttachment;

        if (isImage) {
          const dataUrl = await readAsDataUrl(file);
          const base64 = dataUrl.split(',')[1] ?? '';
          const mimeType =
            file.type || (file.name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
          await authorizedPost('/api/files/validate', {
            name: file.name,
            mimeType,
            kind: 'image',
            dataBase64: base64,
          });
          const uploaded = await uploadFileToSupabaseStorage(file, 'chat-uploads', (pct) =>
            setUploadingPct(pct)
          );
          attachmentPayload = {
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            mimeType,
            kind: 'image',
            previewUrl: uploaded.downloadUrl || dataUrl,
            storageUrl: uploaded.storageRef || uploaded.downloadUrl || undefined,
            storageRef: uploaded.storageRef,
            dataBase64: base64,
          };
        } else if (isPdf) {
          const dataUrl = await readAsDataUrl(file);
          const base64 = dataUrl.split(',')[1] ?? '';
          await authorizedPost('/api/files/validate', {
            name: file.name,
            mimeType: 'application/pdf',
            kind: 'pdf',
            dataBase64: base64,
          });
          const uploaded = await uploadFileToSupabaseStorage(file, 'chat-uploads', (pct) =>
            setUploadingPct(pct)
          );
          attachmentPayload = {
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            mimeType: 'application/pdf',
            kind: 'pdf',
            previewUrl: uploaded.downloadUrl || undefined,
            storageUrl: uploaded.storageRef || uploaded.downloadUrl || undefined,
            storageRef: uploaded.storageRef,
            dataBase64: base64,
          };
        } else {
          const content = await readAsText(file);
          const mimeType = file.type || 'text/plain';
          await authorizedPost('/api/files/validate', {
            name: file.name,
            mimeType,
            kind: 'document',
            textContent: content,
          });
          const uploaded = await uploadFileToSupabaseStorage(file, 'chat-uploads', (pct) =>
            setUploadingPct(pct)
          );
          attachmentPayload = {
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            mimeType,
            kind: 'document',
            previewUrl: uploaded.downloadUrl || undefined,
            storageUrl: uploaded.storageRef || uploaded.downloadUrl || undefined,
            storageRef: uploaded.storageRef,
            textContent: content,
          };
        }

        setAttachments((prev) => [...prev, attachmentPayload]);
      } catch (processErr) {
        setUploadError(
          processErr instanceof Error ? processErr.message : `Failed to attach "${file.name}".`
        );
      } finally {
        setUploadingPct(null);
      }
    }
  };

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    void processSelectedFiles(files, 'image');
    e.target.value = '';
  };

  const handleDocPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    void processSelectedFiles(files, 'document');
    e.target.value = '';
  };

  const submitCurrentMessage = () => {
    if (isVoiceOrbActive) return;
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || disabled || uploadingPct !== null) return;
    onSendMessage(trimmed || 'Please review the attached study material.', attachments);
    setText('');
    setAttachments([]);
    setUploadError(null);
    if (textAreaRef.current) {
      textAreaRef.current.style.height = 'auto';
    }
    if (voiceState === 'ready') {
      onMarkVoiceSent();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitCurrentMessage();
  };

  const activeError = voiceError || uploadError;

  const WrapperTag = isHero ? 'div' : 'footer';
  const wrapperClassName = isHero
    ? 'w-full max-w-2xl mx-auto z-20'
    : `p-2.5 sm:p-4 dark:bg-[#11121b]/95 bg-white/95 border-t dark:border-[#1e202f] border-slate-200 shrink-0 ${
        isVoiceOrbActive ? '' : 'backdrop-blur-md'
      } safe-bottom z-20`;

  const attachmentControlButtons = (
    <div className="flex items-center gap-0.5 sm:gap-1 dark:text-gray-400 text-slate-500 shrink-0">
      <button
        type="button"
        disabled={isVoiceOrbActive}
        onClick={() => imageInputRef.current?.click()}
        title="Attach JPG or PNG Image"
        aria-label="Attach Image"
        className="w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center dark:hover:text-purple-300 hover:text-purple-700 dark:hover:bg-white/5 hover:bg-slate-200 rounded-lg transition disabled:opacity-40 disabled:pointer-events-none"
      >
        <ImageIcon className="w-4 h-4" />
      </button>
      <button
        type="button"
        disabled={isVoiceOrbActive}
        onClick={() => docInputRef.current?.click()}
        title="Attach PDF, Notes, or Code"
        aria-label="Attach Document or Code"
        className="w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center dark:hover:text-purple-300 hover:text-purple-700 dark:hover:bg-white/5 hover:bg-slate-200 rounded-lg transition disabled:opacity-40 disabled:pointer-events-none"
      >
        <FileText className="w-4 h-4" />
      </button>
    </div>
  );

  const voiceAndSendControls = (
    <div className="flex items-center gap-1 shrink-0">
      {isVoiceOrbActive && (
        <button
          type="button"
          onClick={onCancelVoice}
          title="Cancel voice input"
          aria-label="Cancel voice input"
          className="w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg dark:text-gray-400 text-slate-500 hover:text-rose-400 dark:hover:bg-white/5 hover:bg-slate-200 transition"
        >
          <X className="w-4 h-4" />
        </button>
      )}

      {voiceState === 'listening' ? (
        <button
          type="button"
          onClick={onStopVoice}
          title="Finish speaking"
          aria-label="Stop Listening"
          className="w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg text-purple-300 bg-purple-600/25 border border-purple-400/50 hover:bg-purple-600/40 transition shadow-[0_0_12px_rgba(139,92,246,0.3)]"
        >
          <Square className="w-3.5 h-3.5 fill-current" />
        </button>
      ) : voiceState === 'processing' ? (
        <button
          type="button"
          disabled
          title="Processing voice input"
          aria-label="Processing voice input"
          className="w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg text-purple-300 bg-purple-600/20 border border-purple-500/30 opacity-80 cursor-wait"
        >
          <Loader2 className="w-4 h-4 animate-spin" />
        </button>
      ) : (
        <button
          type="button"
          disabled={disabled}
          onClick={onStartVoice}
          title="Voice Input"
          aria-label="Voice Input"
          className="w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center rounded-lg transition shrink-0 dark:text-gray-400 text-slate-500 dark:hover:text-purple-300 hover:text-purple-700 dark:hover:bg-white/5 hover:bg-slate-200 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Mic className="w-4 h-4" />
        </button>
      )}

      {disabled && onStopStreaming ? (
        <button
          type="button"
          onClick={onStopStreaming}
          title="Stop generating"
          aria-label="Stop generating"
          className="w-10 h-10 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center bg-rose-600/85 hover:bg-rose-500 text-white shrink-0 active:scale-95 transition shadow-[0_0_12px_rgba(225,29,72,0.35)]"
        >
          <Square className="w-3.5 h-3.5 fill-current" />
        </button>
      ) : (
        <button
          type="submit"
          disabled={
            isVoiceOrbActive ||
            disabled ||
            uploadingPct !== null ||
            (!text.trim() && attachments.length === 0)
          }
          title={
            isVoiceOrbActive
              ? 'Finish voice input first'
              : disabled
                ? 'Waiting for Tutor AI...'
                : 'Send Message'
          }
          aria-label={disabled ? 'Sending Message' : 'Send Message'}
          className="purple-glow-btn w-10 h-10 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-white shrink-0 active:scale-95 transition disabled:opacity-45 disabled:cursor-not-allowed"
        >
          {disabled ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
        </button>
      )}
    </div>
  );

  return (
    <WrapperTag className={wrapperClassName}>
      <input
        ref={imageInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,image/jpeg,image/png"
        multiple
        onChange={handleImagePick}
        className="hidden"
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.txt,.md,.py,.js,.ts,.tsx,.jsx,.json,.csv,.html,.css,.sql,.c,.cpp,.java,application/pdf"
        multiple
        onChange={handleDocPick}
        className="hidden"
      />

      {activeError && (
        <div
          role="alert"
          className={`${isHero ? 'w-full' : 'max-w-4xl mx-auto'} mb-2 px-3 py-1.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-rose-200 text-[11px] flex items-center justify-between gap-2`}
        >
          <span>{activeError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => {
              if (voiceError) onDismissVoiceError();
              if (uploadError) setUploadError(null);
            }}
            className="text-rose-300 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {uploadingPct !== null && (
        <div className={`${isHero ? 'w-full' : 'max-w-4xl mx-auto'} mb-2 px-2 space-y-1`}>
          <div className="flex items-center justify-between text-[10px] dark:text-purple-300 text-purple-700">
            <span className="flex items-center gap-1.5">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Validating &amp; uploading study file...</span>
            </span>
            <span className="tabular-nums">{uploadingPct}%</span>
          </div>
          <div className="h-1 w-full rounded-full dark:bg-[#1c1e2e] bg-slate-200 overflow-hidden">
            <div
              className="h-full bg-purple-500 transition-all duration-150"
              style={{ width: `${uploadingPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Pending Attachments Strip */}
      {attachments.length > 0 && (
        <div className={`${isHero ? 'w-full' : 'max-w-4xl mx-auto'} flex flex-wrap gap-2 mb-2 px-1`}>
          {attachments.map((att) => (
            <div
              key={att.id}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg dark:bg-[#1c1e2e] bg-purple-50 border dark:border-purple-500/30 border-purple-200 text-[11px] dark:text-purple-200 text-purple-900"
            >
              {att.kind === 'image' ? (
                <ImageIcon className="w-3.5 h-3.5 text-purple-400" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-purple-400" />
              )}
              <span className="truncate max-w-[160px]">{att.name}</span>
              {att.kind === 'pdf' && (
                <span className="text-[9px] uppercase px-1 rounded bg-purple-500/20 text-purple-300">
                  PDF
                </span>
              )}
              <button
                type="button"
                aria-label={`Remove ${att.name}`}
                onClick={() => {
                  if (att.storageRef || att.storageUrl) {
                    void deleteFileFromSupabaseStorage(att.storageRef || att.storageUrl);
                  }
                  setAttachments((prev) => prev.filter((a) => a.id !== att.id));
                }}
                className="dark:text-gray-400 text-slate-500 hover:text-rose-400"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {isHero && !isVoiceOrbActive ? (
        <form
          onSubmit={handleSubmit}
          data-testid="landing-hero-composer"
          className="w-full rounded-2xl dark:bg-[#141521]/95 bg-white border dark:border-purple-500/35 border-slate-300 hover:border-purple-400/55 focus-within:border-purple-400 shadow-[0_14px_40px_rgba(109,40,217,0.16)] focus-within:shadow-[0_0_28px_rgba(139,92,246,0.28)] p-3 sm:p-4 transition-all duration-200 flex flex-col gap-2"
        >
          <textarea
            ref={textAreaRef}
            rows={2}
            autoComplete="off"
            value={text}
            onFocus={() => {
              window.setTimeout(() => {
                textAreaRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
              }, 150);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submitCurrentMessage();
              }
            }}
            onChange={(e) => {
              setText(e.target.value);
              if (voiceState === 'ready' && !e.target.value.trim()) {
                onMarkVoiceSent();
              }
            }}
            placeholder={disabled ? 'Tutor AI is thinking...' : resolvedPlaceholder}
            aria-label={resolvedPlaceholder}
            className={`w-full bg-transparent border-0 dark:text-white text-slate-900 ${composerTextClass} focus:outline-none dark:placeholder-gray-500 placeholder-slate-400 px-1 py-0.5 min-w-0 resize-none max-h-44 overflow-y-auto leading-relaxed`}
          />

          <div className="flex items-center justify-between gap-2 pt-1.5 border-t dark:border-white/5 border-slate-200/80">
            {attachmentControlButtons}
            {voiceAndSendControls}
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleSubmit}
          data-testid={isHero ? 'landing-hero-composer' : 'docked-chat-composer'}
          className={`${isHero ? 'w-full' : 'max-w-4xl mx-auto'} flex items-end gap-1 sm:gap-2 dark:bg-[#181926]/95 bg-slate-100 border ${
            isVoiceOrbActive
              ? 'border-purple-500/70 shadow-[0_0_24px_rgba(126,59,242,0.32)] rounded-2xl p-2.5 px-3 items-center'
              : voiceState === 'ready'
                ? 'border-purple-400/60 shadow-[0_0_16px_rgba(139,92,246,0.22)] rounded-2xl p-1.5 sm:p-2 px-2 sm:px-3'
                : 'dark:border-purple-500/30 border-slate-300 rounded-2xl p-1.5 sm:p-2 px-2 sm:px-3 focus-within:border-purple-500 focus-within:shadow-[0_0_15px_rgba(126,59,242,0.25)]'
          } transition-all duration-200`}
        >
          {attachmentControlButtons}

          {/* Center Input Field OR Integrated 3D AI Voice Orb */}
          {isVoiceOrbActive ? (
            <div
              role="status"
              aria-live="polite"
              className="flex-1 min-w-0 flex flex-col items-center justify-center py-0.5 px-1 sm:px-2 transition-opacity duration-200"
            >
              <div className="flex items-center justify-center gap-2 sm:gap-3 w-full min-w-0">
                <VoiceOrbCanvas
                  voiceState={voiceState}
                  audioMetricsRef={audioMetricsRef}
                  sizePx={isCompactViewport ? 62 : 84}
                />
                <div className="flex flex-col min-w-0 flex-1 max-w-md text-left">
                  <span className="text-xs font-semibold dark:text-purple-200 text-purple-800 tracking-wide truncate">
                    {voiceState === 'processing'
                      ? 'Understanding...'
                      : 'Listening...'}
                  </span>
                  {interimTranscript ? (
                    <p
                      className={`${composerTextClass} dark:text-gray-200 text-slate-800 truncate mt-0.5`}
                      title={interimTranscript}
                    >
                      {interimTranscript}
                    </p>
                  ) : (
                    <p className="text-[11px] dark:text-gray-400 text-slate-500 truncate mt-0.5">
                      {voiceState === 'processing'
                        ? 'Preparing transcript'
                        : 'Speak clearly'}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div
              className={`flex-1 min-w-0 flex items-center transition-all duration-200 ${
                isOrbFadingOut ? 'opacity-80 scale-[0.99]' : 'opacity-100 scale-100'
              }`}
            >
              <textarea
                ref={textAreaRef}
                rows={1}
                autoComplete="off"
                value={text}
                onFocus={() => {
                  window.setTimeout(() => {
                    textAreaRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                  }, 150);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    submitCurrentMessage();
                  }
                }}
                onChange={(e) => {
                  setText(e.target.value);
                  if (voiceState === 'ready' && !e.target.value.trim()) {
                    onMarkVoiceSent();
                  }
                }}
                placeholder={disabled ? 'Tutor AI is thinking...' : resolvedPlaceholder}
                aria-label={resolvedPlaceholder}
                className={`w-full bg-transparent border-0 dark:text-white text-slate-900 ${composerTextClass} focus:outline-none dark:placeholder-gray-500 placeholder-slate-400 px-1.5 sm:px-2 py-2 min-w-0 resize-none max-h-36 overflow-y-auto leading-snug`}
              />
            </div>
          )}

          {voiceAndSendControls}
        </form>
      )}
    </WrapperTag>
  );
};
