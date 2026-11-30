import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  BookmarkPlus,
  Check,
  CheckCheck,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  GraduationCap,
  HelpCircle,
  MoreHorizontal,
  RotateCcw,
  Sparkles,
  VolumeX,
} from 'lucide-react';
import { resolveStorageUrl } from '../services/storageService';
import { FontScaleTokens, getFontScale } from '../utils/appearanceScale';
import { mergeOptimisticMessages } from '../utils/chatOptimistic';
import {
  FloatingMenuAnchorRect,
  stripMarkdownForSpeech,
} from '../utils/messageActions';
import { downloadMessageAsPdf } from '../utils/pdfExport';
import { inspectStreamingMermaidFences } from '../utils/diagramUtils';
import { sanitizeMarkdownHref } from '../utils/safeUrl';
import {
  AppearanceSettings,
  ChatAttachment,
  ChatMessage,
  ChatSession,
  QuizPayload,
} from '../types/tutor';
import { MessageActionMenu } from './MessageActionMenu';
import { ReferenceImageGallery } from './ReferenceImageGallery';

const LazyDiagramBlock = React.lazy(() =>
  import('./DiagramBlock').then((m) => ({ default: m.DiagramBlock }))
);

const DiagramSuspenseFallback = (
  <div className="my-2 p-3 rounded-xl border dark:border-purple-500/20 border-slate-200 text-xs dark:text-purple-300 text-purple-700">
    Loading diagram renderer...
  </div>
);

interface ChatViewportProps {
  session: ChatSession;
  messages: ChatMessage[];
  appearance: AppearanceSettings;
  isStreaming: boolean;
  streamingText: string;
  streamingExpectingImages?: boolean;
  pendingUserMessage?: ChatMessage | null;
  optimisticAssistantMessage?: ChatMessage | null;
  onQuickPrompt: (prompt: string) => void;
  onSaveArtifact: (title: string, content: string, subject: string) => void;
  onSaveCode: (filename: string, language: string, code: string, subject: string) => void;
  onRetryLast: () => void;
  onBranchMessage: (message: ChatMessage) => void;
  onReportMessage: (message: ChatMessage) => void;
  onNotify: (title: string, body: string) => void;
}

const AttachmentPreview: React.FC<{ att: ChatAttachment }> = React.memo(({ att }) => {
  const [resolvedUrl, setResolvedUrl] = useState<string>(att.previewUrl || '');

  useEffect(() => {
    let active = true;
    if (att.previewUrl) {
      setResolvedUrl(att.previewUrl);
      return;
    }
    const refOrUrl = att.storageRef || att.storageUrl;
    if (!refOrUrl) return;
    void resolveStorageUrl(refOrUrl).then((url) => {
      if (active && url) setResolvedUrl(url);
    });
    return () => {
      active = false;
    };
  }, [att.previewUrl, att.storageRef, att.storageUrl]);

  if (att.kind === 'image' && resolvedUrl) {
    return (
      <img
        src={resolvedUrl}
        alt={att.name}
        referrerPolicy="no-referrer"
        className="max-h-36 rounded-lg border border-white/25 object-cover"
      />
    );
  }

  return (
    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/25 text-[11px]">
      <FileText className="w-3.5 h-3.5 shrink-0" />
      <span className="truncate max-w-[180px]">{att.name}</span>
      {att.kind === 'pdf' && (
        <span className="text-[9px] uppercase px-1 rounded bg-white/15">PDF</span>
      )}
      {resolvedUrl && (
        <a
          href={resolvedUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${att.name}`}
          className="text-purple-200 hover:text-white"
        >
          <ExternalLink className="w-3 h-3" />
        </a>
      )}
    </div>
  );
});

const QuizCard: React.FC<{ quiz: QuizPayload; fontScale: FontScaleTokens }> = React.memo(
  ({ quiz, fontScale }) => {
    const [selected, setSelected] = useState<Record<number, number>>({});
    const [showResults, setShowResults] = useState(false);

    const score = quiz.questions.reduce((acc, q, idx) => {
      return acc + (selected[idx] === q.correctIndex ? 1 : 0);
    }, 0);

    return (
      <div className="dark:bg-[#0e0f17]/90 bg-slate-50 rounded-xl p-3.5 border dark:border-purple-500/25 border-purple-200 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className={`font-bold ${fontScale.headingClass} dark:text-purple-200 text-purple-900`}>
            {quiz.title}
          </span>
          {showResults && (
            <span className={`${fontScale.compactClass} font-semibold dark:text-emerald-300 text-emerald-700 tabular-nums`}>
              Score: {score}/{quiz.questions.length}
            </span>
          )}
        </div>

        <div className="space-y-3">
          {quiz.questions.map((q, qIdx) => {
            const picked = selected[qIdx];
            return (
              <div key={qIdx} className="space-y-1.5">
                <p className={`${fontScale.bodyClass} font-medium dark:text-gray-100 text-slate-900`}>
                  {qIdx + 1}. {q.question}
                </p>
                <div className="space-y-1">
                  {q.options.map((opt, optIdx) => {
                    const isPicked = picked === optIdx;
                    const isCorrect = q.correctIndex === optIdx;
                    let btnClass =
                      'dark:bg-[#161724] bg-white dark:border-gray-700/70 border-slate-200 dark:text-gray-300 text-slate-700 dark:hover:border-purple-400 hover:border-purple-400';

                    if (showResults) {
                      if (isCorrect) {
                        btnClass =
                          'dark:bg-emerald-950/60 bg-emerald-50 border-emerald-500/70 dark:text-emerald-200 text-emerald-900 font-medium';
                      } else if (isPicked && !isCorrect) {
                        btnClass =
                          'dark:bg-rose-950/60 bg-rose-50 border-rose-500/70 dark:text-rose-200 text-rose-900';
                      }
                    } else if (isPicked) {
                      btnClass =
                        'dark:bg-purple-900/50 bg-purple-100 border-purple-500 dark:text-white text-purple-950 font-medium';
                    }

                    return (
                      <button
                        key={optIdx}
                        type="button"
                        disabled={showResults}
                        onClick={() => setSelected((prev) => ({ ...prev, [qIdx]: optIdx }))}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg border ${fontScale.compactClass} transition flex items-center justify-between gap-2 ${btnClass}`}
                      >
                        <span>{opt}</span>
                        {showResults && isCorrect && (
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
                {showResults && (
                  <p className={`${fontScale.compactClass} dark:text-purple-300/90 text-purple-800 pt-0.5`}>
                    {q.explanation}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          {!showResults ? (
            <button
              type="button"
              disabled={Object.keys(selected).length < quiz.questions.length}
              onClick={() => setShowResults(true)}
              className="px-3 py-1.5 rounded-lg purple-glow-btn text-white text-[11px] font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Check Answers
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSelected({});
                setShowResults(false);
              }}
              className="px-3 py-1.5 rounded-lg dark:bg-[#1a1b29] bg-slate-200 dark:text-gray-200 text-slate-800 text-[11px] font-medium hover:opacity-90"
            >
              Retake Quiz
            </button>
          )}
        </div>
      </div>
    );
  }
);

const MarkdownBody: React.FC<{
  markdownText: string;
  keyPrefix: string;
  sessionSubject: string;
  fontScale: FontScaleTokens;
  theme?: 'dark' | 'light';
  isStreaming?: boolean;
  onSaveCode: (filename: string, language: string, code: string, subject: string) => void;
}> = React.memo(
  ({
    markdownText,
    keyPrefix,
    sessionSubject,
    fontScale,
    theme = 'dark',
    isStreaming = false,
    onSaveCode,
  }) => {
    const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
    const [savedCodeId, setSavedCodeId] = useState<string | null>(null);
    const textSizeClass = fontScale.bodyClass;

    const streamingInspection = useMemo(() => {
      if (!isStreaming) {
        return {
          renderedMarkdown: markdownText,
          hasIncompleteMermaidFence: false,
        };
      }
      const state = inspectStreamingMermaidFences(markdownText);
      if (!state.hasIncompleteMermaidFence) {
        return {
          renderedMarkdown: markdownText,
          hasIncompleteMermaidFence: false,
        };
      }
      return {
        renderedMarkdown: markdownText.replace(/```mermaid[\s\S]*$/i, '').trimEnd(),
        hasIncompleteMermaidFence: true,
      };
    }, [isStreaming, markdownText]);

    const components = useMemo(
      () => ({
        h1: ({ children }: { children?: React.ReactNode }) => (
          <h1 className={`font-bold ${fontScale.headingClass} dark:text-white text-slate-950`}>
            {children}
          </h1>
        ),
        h2: ({ children }: { children?: React.ReactNode }) => (
          <h2 className={`font-bold ${fontScale.headingClass} dark:text-white text-slate-950`}>
            {children}
          </h2>
        ),
        h3: ({ children }: { children?: React.ReactNode }) => (
          <h3 className={`font-semibold ${fontScale.bodyClass} dark:text-white text-slate-950`}>
            {children}
          </h3>
        ),
        p: ({ children }: { children?: React.ReactNode }) => (
          <p className={textSizeClass}>{children}</p>
        ),
        ul: ({ children }: { children?: React.ReactNode }) => (
          <ul className={`list-disc pl-5 space-y-1 ${textSizeClass}`}>{children}</ul>
        ),
        ol: ({ children }: { children?: React.ReactNode }) => (
          <ol className={`list-decimal pl-5 space-y-1 ${textSizeClass}`}>{children}</ol>
        ),
        li: ({ children }: { children?: React.ReactNode }) => (
          <li className={textSizeClass}>{children}</li>
        ),
        blockquote: ({ children }: { children?: React.ReactNode }) => (
          <blockquote
            className={`border-l-2 border-purple-500/60 pl-3 italic dark:text-purple-200/90 text-purple-900 ${textSizeClass}`}
          >
            {children}
          </blockquote>
        ),
        strong: ({ children }: { children?: React.ReactNode }) => (
          <strong className="font-bold dark:text-white text-slate-950">{children}</strong>
        ),
        a: ({ href, children }: { href?: string; children?: React.ReactNode }) => {
          const safeHref = sanitizeMarkdownHref(href);
          if (!safeHref) {
            return <span className="dark:text-purple-300 text-purple-700">{children}</span>;
          }
          const isExternal = safeHref.startsWith('http://') || safeHref.startsWith('https://');
          return (
            <a
              href={safeHref}
              target={isExternal ? '_blank' : undefined}
              rel={isExternal ? 'noopener noreferrer' : undefined}
              className="underline decoration-purple-400/60 hover:decoration-purple-400 dark:text-purple-300 text-purple-700"
            >
              {children}
            </a>
          );
        },
        table: ({ children }: { children?: React.ReactNode }) => (
          <div className="my-2 w-full max-w-full overflow-x-auto rounded-lg border dark:border-purple-500/20 border-slate-200">
            <table className="w-full text-left border-collapse text-xs">{children}</table>
          </div>
        ),
        th: ({ children }: { children?: React.ReactNode }) => (
          <th className="px-2.5 py-1.5 border-b dark:border-white/10 border-slate-200 font-bold dark:bg-[#10111a] bg-slate-100 whitespace-nowrap">
            {children}
          </th>
        ),
        td: ({ children }: { children?: React.ReactNode }) => (
          <td className="px-2.5 py-1.5 border-b dark:border-white/5 border-slate-100 align-top">
            {children}
          </td>
        ),
        code: ({ className, children }: { className?: string; children?: React.ReactNode }) => {
          const codeText = String(children).replace(/\n$/, '');
          const isBlock = Boolean(className) || codeText.includes('\n');
          const lang = className?.replace('language-', '').trim().toLowerCase() || 'python';
          if (!isBlock) {
            return (
              <code
                className={`px-1.5 py-0.5 rounded dark:bg-[#0e0f17] bg-slate-200 dark:text-purple-300 text-purple-800 font-mono break-words ${fontScale.codeClass}`}
              >
                {children}
              </code>
            );
          }

          if (lang === 'mermaid') {
            return (
              <React.Suspense fallback={DiagramSuspenseFallback}>
                <LazyDiagramBlock code={codeText} theme={theme} />
              </React.Suspense>
            );
          }

          const codeId = `${keyPrefix}-${codeText.slice(0, 12)}`;
          return (
            <div className="my-2 max-w-full rounded-xl overflow-hidden border dark:border-purple-500/25 border-slate-300 dark:bg-[#0b0c12] bg-slate-900 text-gray-100">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 dark:bg-[#141521] bg-slate-800 border-b border-white/10 text-[10px] text-gray-400">
                <span className="uppercase tracking-wider">{lang}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSaveCode(
                        `${sessionSubject.toLowerCase().replace(/\s+/g, '_')}_snippet.${
                          lang === 'python' ? 'py' : lang === 'typescript' ? 'ts' : 'txt'
                        }`,
                        lang,
                        codeText,
                        sessionSubject
                      );
                      setSavedCodeId(codeId);
                      setTimeout(() => setSavedCodeId(null), 1500);
                    }}
                    className="hover:text-purple-300 flex items-center gap-1 transition"
                  >
                    <Code2 className="w-3 h-3" />
                    <span>{savedCodeId === codeId ? 'Saved' : 'Save to Code'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(codeText).catch(() => {});
                      setCopiedCodeId(codeId);
                      setTimeout(() => setCopiedCodeId(null), 1500);
                    }}
                    className="hover:text-white flex items-center gap-1 transition"
                  >
                    {copiedCodeId === codeId ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedCodeId === codeId ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
              <pre className={`p-3 overflow-x-auto max-w-full ${fontScale.codeClass} font-mono`}>
                <code>{codeText}</code>
              </pre>
            </div>
          );
        },
      }),
      [copiedCodeId, fontScale, keyPrefix, onSaveCode, savedCodeId, sessionSubject, textSizeClass, theme]
    );

    return (
      <div className={`space-y-2 select-text chat-prose ${textSizeClass}`}>
        {streamingInspection.renderedMarkdown && (
          <ReactMarkdown components={components}>
            {streamingInspection.renderedMarkdown}
          </ReactMarkdown>
        )}
        {streamingInspection.hasIncompleteMermaidFence && (
          <React.Suspense fallback={DiagramSuspenseFallback}>
            <LazyDiagramBlock code="" isStreamingIncomplete theme={theme} />
          </React.Suspense>
        )}
      </div>
    );
  }
);

const MessageRow: React.FC<{
  msg: ChatMessage;
  sessionTitle: string;
  sessionSubject: string;
  userBubbleCorner: string;
  aiBubbleCorner: string;
  fontScale: FontScaleTokens;
  theme: 'dark' | 'light';
  isMenuOpen: boolean;
  isSpeaking: boolean;
  onOpenMenu: (msg: ChatMessage, triggerEl: HTMLButtonElement) => void;
  onStopSpeaking: () => void;
  onQuickPrompt: (prompt: string) => void;
  onSaveArtifact: (title: string, content: string, subject: string) => void;
  onSaveCode: (filename: string, language: string, code: string, subject: string) => void;
  onRetryLast: () => void;
}> = React.memo(
  ({
    msg,
    sessionTitle,
    sessionSubject,
    userBubbleCorner,
    aiBubbleCorner,
    fontScale,
    theme,
    isMenuOpen,
    isSpeaking,
    onOpenMenu,
    onStopSpeaking,
    onQuickPrompt,
    onSaveArtifact,
    onSaveCode,
    onRetryLast,
  }) => {
    const [copied, setCopied] = useState(false);
    const [saved, setSaved] = useState(false);
    const menuTriggerRef = useRef<HTMLButtonElement>(null);
    const textSizeClass = fontScale.bodyClass;

    const handleCopy = useCallback(() => {
      navigator.clipboard.writeText(msg.content).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }, [msg.content]);

    if (msg.role === 'user') {
      return (
        <div className="flex flex-col items-end w-full group">
          <div
            className={`max-w-[92%] sm:max-w-[85%] md:max-w-xl ${userBubbleCorner} text-white p-3 sm:p-3.5 shadow-lg border border-purple-400/30 min-w-0 [overflow-wrap:anywhere]`}
            style={{
              background: 'linear-gradient(90deg, var(--accent-to), var(--accent-from))',
              boxShadow: '0 10px 25px -10px var(--accent-glow)',
            }}
          >
            {msg.attachments && msg.attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-2">
                {msg.attachments.map((att) => (
                  <AttachmentPreview key={att.id} att={att} />
                ))}
              </div>
            )}
            <p className={`${textSizeClass} select-text whitespace-pre-wrap [overflow-wrap:anywhere]`}>
              {msg.content}
            </p>
          </div>
          <div className="flex items-center space-x-1.5 text-[10px] dark:text-gray-400 text-slate-600 mt-1 mr-1 tabular-nums">
            <span>{msg.timestamp}</span>
            <CheckCheck className="w-3.5 h-3.5 text-purple-400" />
            <button
              ref={menuTriggerRef}
              type="button"
              aria-label="Message actions"
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
              onClick={(e) => onOpenMenu(msg, e.currentTarget)}
              className={`min-w-[28px] min-h-[28px] sm:min-w-[24px] sm:min-h-[24px] rounded-md flex items-center justify-center dark:text-gray-400 text-slate-500 hover:text-purple-400 dark:hover:bg-white/10 hover:bg-slate-200/70 transition ${
                isMenuOpen
                  ? 'opacity-100 text-purple-400'
                  : 'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100'
              }`}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="flex items-start gap-2 sm:gap-2.5 w-full max-w-full sm:max-w-[94%] md:max-w-2xl group">
        <div className="w-7 h-7 rounded-lg dark:bg-purple-900/80 bg-purple-100 border dark:border-purple-500/50 border-purple-300 flex items-center justify-center shrink-0 mt-0.5 shadow">
          <GraduationCap className="w-3.5 h-3.5 dark:text-purple-300 text-purple-700" />
        </div>
        <div className="flex flex-col min-w-0 flex-1">
          <div
            className={`${aiBubbleCorner} dark:bg-[#161723]/95 bg-white/95 backdrop-blur-md border ${
              msg.isError
                ? 'border-rose-500/50'
                : 'dark:border-[#2b2d42] border-slate-200'
            } p-3 sm:p-4 dark:text-gray-100 text-slate-900 shadow-xl space-y-3 min-w-0 [overflow-wrap:anywhere]`}
          >
            {msg.isError ? (
              msg.isPartial && msg.content ? (
                <div className="space-y-3">
                  <MarkdownBody
                    markdownText={msg.content}
                    keyPrefix={msg.id}
                    sessionSubject={sessionSubject}
                    fontScale={fontScale}
                    theme={theme}
                    onSaveCode={onSaveCode}
                  />
                  <div className="pt-2 border-t border-rose-500/30 flex flex-wrap items-center justify-between gap-2">
                    <p className={`${fontScale.compactClass} text-rose-300`}>
                      {msg.errorNotice || 'Response interrupted before finishing.'}
                    </p>
                    <button
                      type="button"
                      onClick={onRetryLast}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg dark:bg-[#1f2030] bg-slate-100 dark:text-gray-200 text-slate-800 text-xs hover:opacity-90 shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retry</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className={`${textSizeClass} text-rose-400`}>{msg.content}</p>
                  <button
                    type="button"
                    onClick={onRetryLast}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg dark:bg-[#1f2030] bg-slate-100 dark:text-gray-200 text-slate-800 text-xs hover:opacity-90"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                </div>
              )
            ) : (
              <MarkdownBody
                markdownText={msg.content}
                keyPrefix={msg.id}
                sessionSubject={sessionSubject}
                fontScale={fontScale}
                theme={theme}
                onSaveCode={onSaveCode}
              />
            )}

            {msg.diagrams && msg.diagrams.length > 0 && (
              <div className="space-y-2">
                {msg.diagrams.map((diagram, idx) => (
                  <React.Suspense key={`${msg.id}-diag-${idx}`} fallback={DiagramSuspenseFallback}>
                    <LazyDiagramBlock
                      code={diagram.code}
                      title={diagram.title}
                      theme={theme}
                    />
                  </React.Suspense>
                ))}
              </div>
            )}

            {((msg.referenceImages && msg.referenceImages.length > 0) || msg.expectingImages) && (
              <ReferenceImageGallery
                images={msg.referenceImages ?? []}
                isLoading={Boolean(msg.expectingImages)}
              />
            )}

            {msg.studyBlocks && msg.studyBlocks.length > 0 && (
              <div className={`dark:bg-[#0e0f17]/80 bg-purple-50/80 rounded-xl p-3 border dark:border-purple-500/20 border-purple-200 ${fontScale.compactClass} space-y-2 dark:text-purple-200 text-purple-950`}>
                {msg.studyBlocks.map((block, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <span className="font-bold text-purple-400 tabular-nums">
                      {block.index}
                    </span>
                    <span>
                      <strong className="tabular-nums">{block.timeRange}</strong> |{' '}
                      {block.label}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {msg.followUpPrompt && (
              <p className={`${textSizeClass} dark:text-gray-200 text-slate-800`}>
                {msg.followUpPrompt}
              </p>
            )}

            {msg.quiz && <QuizCard quiz={msg.quiz} fontScale={fontScale} />}

            {!msg.isError && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t dark:border-white/5 border-slate-100 text-[10px] dark:text-gray-400 text-slate-500">
                <div
                  className={`flex flex-wrap items-center gap-3 transition-opacity ${
                    isMenuOpen || isSpeaking
                      ? 'opacity-100'
                      : 'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="min-h-[30px] sm:min-h-0 hover:text-purple-400 flex items-center gap-1 transition"
                  >
                    {copied ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const blocksText = msg.studyBlocks
                        ? `\n\n${msg.studyBlocks
                            .map((b) => `${b.index} ${b.timeRange} | ${b.label}`)
                            .join('\n')}`
                        : '';
                      const visualsText =
                        msg.referenceImages && msg.referenceImages.length > 0
                          ? `\n\n### Reference Visuals\n${msg.referenceImages
                              .map(
                                (img) =>
                                  `- **${img.title}** (${img.sourceName}): ${img.sourceUrl}`
                              )
                              .join('\n')}`
                          : '';
                      const summary = `${msg.content}${blocksText}${visualsText}`;
                      onSaveArtifact(`${sessionTitle} Note`, summary, sessionSubject);
                      setSaved(true);
                      setTimeout(() => setSaved(false), 1500);
                    }}
                    className="min-h-[30px] sm:min-h-0 hover:text-purple-400 flex items-center gap-1 transition"
                  >
                    <BookmarkPlus className="w-3 h-3" />
                    <span>{saved ? 'Saved to Artifacts' : 'Save Artifact'}</span>
                  </button>
                  {msg.followUpPrompt && (
                    <button
                      type="button"
                      onClick={() => onQuickPrompt('Yes, quiz me on that right now!')}
                      className="min-h-[30px] sm:min-h-0 hover:text-purple-400 flex items-center gap-1 transition"
                    >
                      <HelpCircle className="w-3 h-3" />
                      <span>Start Quiz</span>
                    </button>
                  )}
                  {isSpeaking && (
                    <button
                      type="button"
                      onClick={onStopSpeaking}
                      className="min-h-[30px] sm:min-h-0 text-purple-400 hover:text-purple-300 flex items-center gap-1 font-semibold transition"
                    >
                      <VolumeX className="w-3 h-3" />
                      <span>Stop Voice</span>
                    </button>
                  )}
                </div>

                <button
                  ref={menuTriggerRef}
                  type="button"
                  aria-label="Message actions"
                  aria-haspopup="menu"
                  aria-expanded={isMenuOpen}
                  onClick={(e) => onOpenMenu(msg, e.currentTarget)}
                  className={`min-w-[32px] min-h-[32px] sm:min-w-[26px] sm:min-h-[26px] rounded-lg flex items-center justify-center dark:text-gray-400 text-slate-500 hover:text-purple-400 dark:hover:bg-white/10 hover:bg-slate-200/70 transition ml-auto ${
                    isMenuOpen
                      ? 'opacity-100 text-purple-400 dark:bg-white/10 bg-slate-200/70'
                      : 'opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100'
                  }`}
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="text-[10px] dark:text-gray-400 text-slate-600 mt-1 ml-1 tabular-nums flex flex-wrap items-center gap-x-2">
            <span>{msg.timestamp}</span>
            {msg.agentName && <span className="opacity-75">• {msg.agentName}</span>}
          </div>
        </div>
      </div>
    );
  }
);

export const ChatViewport: React.FC<ChatViewportProps> = React.memo(
  ({
    session,
    messages,
    appearance,
    isStreaming,
    streamingText,
    streamingExpectingImages = false,
    pendingUserMessage = null,
    optimisticAssistantMessage = null,
    onQuickPrompt,
    onSaveArtifact,
    onSaveCode,
    onRetryLast,
    onBranchMessage,
    onReportMessage,
    onNotify,
  }) => {
    const bottomRef = useRef<HTMLDivElement>(null);
    const activeTriggerRef = useRef<HTMLButtonElement | null>(null);
    const [menuState, setMenuState] = useState<{
      message: ChatMessage;
      anchorRect: FloatingMenuAnchorRect;
    } | null>(null);
    const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

    const displayedMessages = useMemo(
      () =>
        mergeOptimisticMessages(
          messages,
          pendingUserMessage,
          optimisticAssistantMessage
        ),
      [messages, pendingUserMessage, optimisticAssistantMessage]
    );

    useEffect(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [displayedMessages.length, streamingText, isStreaming]);

    // Clean up browser speech synthesis on unmount or session switch
    useEffect(() => {
      return () => {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      };
    }, [session.id]);

    const handleOpenMenu = useCallback(
      (msg: ChatMessage, triggerEl: HTMLButtonElement) => {
        if (menuState?.message.id === msg.id) {
          setMenuState(null);
          return;
        }
        activeTriggerRef.current = triggerEl;
        const rect = triggerEl.getBoundingClientRect();
        setMenuState({
          message: msg,
          anchorRect: {
            top: rect.top,
            bottom: rect.bottom,
            left: rect.left,
            right: rect.right,
          },
        });
      },
      [menuState?.message.id]
    );

    const handleStopSpeaking = useCallback(() => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      setSpeakingMessageId(null);
    }, []);

    const handleToggleReadAloud = useCallback(
      (msg: ChatMessage) => {
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          onNotify(
            'Read aloud unavailable',
            'Your browser does not support built-in text-to-speech playback.'
          );
          return;
        }

        if (speakingMessageId === msg.id) {
          window.speechSynthesis.cancel();
          setSpeakingMessageId(null);
          return;
        }

        const spokenText = stripMarkdownForSpeech(msg.content);
        if (!spokenText) {
          onNotify('Nothing to read aloud', 'This message has no readable text content.');
          return;
        }

        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(spokenText);
        utterance.rate = 1;
        utterance.onend = () => setSpeakingMessageId(null);
        utterance.onerror = () => setSpeakingMessageId(null);
        setSpeakingMessageId(msg.id);
        window.speechSynthesis.speak(utterance);
      },
      [onNotify, speakingMessageId]
    );

    const handleShareMessage = useCallback(
      async (msg: ChatMessage) => {
        const shareTitle = `${session.title} — Tutor AI Agent`;
        const shareText = msg.content;
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            await navigator.share({
              title: shareTitle,
              text: shareText,
            });
            return;
          }
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareText);
            onNotify(
              'Copied for sharing',
              'Message text was copied to your clipboard so you can paste and share it.'
            );
            return;
          }
          onNotify('Share unavailable', 'Clipboard and native share are unavailable in this browser.');
        } catch (err) {
          // Ignore AbortError when user cancels native share sheet
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareText).catch(() => {});
            onNotify('Copied for sharing', 'Message text copied to clipboard.');
          }
        }
      },
      [onNotify, session.title]
    );

    const handleExportPdf = useCallback(
      (msg: ChatMessage) => {
        const filename = downloadMessageAsPdf({
          title: session.title,
          subject: session.subject,
          author: msg.role === 'user' ? 'Student' : msg.agentName || 'Tutor AI Agent',
          timestamp: msg.timestamp,
          content: msg.content,
          referenceImages: msg.referenceImages,
        });
        onNotify('PDF exported', `Downloaded "${filename}" cleanly.`);
      },
      [onNotify, session.subject, session.title]
    );

    const fontScale = getFontScale(appearance.fontSize);
    const userBubbleCorner =
      appearance.bubbleStyle === 'rounded'
        ? 'rounded-2xl rounded-tr-sm'
        : 'rounded-sm';
    const aiBubbleCorner =
      appearance.bubbleStyle === 'rounded'
        ? 'rounded-2xl rounded-tl-sm'
        : 'rounded-sm';

    return (
      <div className="space-y-5 sm:space-y-6 pb-4 max-w-4xl mx-auto w-full min-w-0">
        {/* Mobile & Tablet Date & Topic Divider */}
        <div className="flex lg:hidden justify-center my-1">
          <span className="text-[10px] uppercase font-bold tracking-widest dark:bg-[#0d0e12]/85 bg-white/85 px-2.5 py-0.5 rounded-full dark:text-purple-300/85 text-purple-800 border dark:border-[#222330] border-slate-200 backdrop-blur-sm max-w-full truncate">
            Today • {session.subject}
          </span>
        </div>

        {/* Render Messages (memoized per row for zero Markdown churn) */}
        {displayedMessages.map((msg) => (
          <MessageRow
            key={msg.id}
            msg={msg}
            sessionTitle={session.title}
            sessionSubject={session.subject}
            userBubbleCorner={userBubbleCorner}
            aiBubbleCorner={aiBubbleCorner}
            fontScale={fontScale}
            theme={appearance.theme}
            isMenuOpen={menuState?.message.id === msg.id}
            isSpeaking={speakingMessageId === msg.id}
            onOpenMenu={handleOpenMenu}
            onStopSpeaking={handleStopSpeaking}
            onQuickPrompt={onQuickPrompt}
            onSaveArtifact={onSaveArtifact}
            onSaveCode={onSaveCode}
            onRetryLast={onRetryLast}
          />
        ))}

        {/* Lightweight Thinking / Pending Reply Indicator */}
        {isStreaming && (
          <div className="flex items-start gap-2 sm:gap-2.5 max-w-full sm:max-w-[94%] md:max-w-2xl">
            <div className="w-7 h-7 rounded-lg dark:bg-purple-900/80 bg-purple-100 border dark:border-purple-500/50 border-purple-300 flex items-center justify-center shrink-0 mt-0.5 shadow">
              <GraduationCap className="w-3.5 h-3.5 dark:text-purple-300 text-purple-700" />
            </div>
            <div
              className={`${aiBubbleCorner} dark:bg-[#161723]/95 bg-white/95 backdrop-blur-md border dark:border-[#2b2d42] border-slate-200 p-3 sm:p-4 dark:text-gray-100 text-slate-900 shadow-xl flex-1 min-w-0 space-y-3 [overflow-wrap:anywhere]`}
            >
              {streamingText ? (
                <MarkdownBody
                  markdownText={streamingText}
                  keyPrefix="streaming"
                  sessionSubject={session.subject}
                  fontScale={fontScale}
                  theme={appearance.theme}
                  isStreaming
                  onSaveCode={onSaveCode}
                />
              ) : (
                <div
                  role="status"
                  aria-live="polite"
                  className={`flex items-center gap-2 ${fontScale.compactClass} dark:text-purple-300 text-purple-700`}
                >
                  <span className="inline-block w-2 h-2 rounded-full bg-purple-400 animate-pulse" />
                  <span>Tutor AI is thinking...</span>
                </div>
              )}
              {streamingExpectingImages && (
                <ReferenceImageGallery images={[]} isLoading />
              )}
            </div>
          </div>
        )}

        <MessageActionMenu
          open={Boolean(menuState)}
          anchorRect={menuState?.anchorRect ?? null}
          triggerRef={activeTriggerRef}
          isSpeaking={Boolean(menuState && speakingMessageId === menuState.message.id)}
          onClose={() => setMenuState(null)}
          onBranchInNewChat={() => {
            if (menuState) onBranchMessage(menuState.message);
          }}
          onShare={() => {
            if (menuState) void handleShareMessage(menuState.message);
          }}
          onToggleReadAloud={() => {
            if (menuState) handleToggleReadAloud(menuState.message);
          }}
          onExportPdf={() => {
            if (menuState) handleExportPdf(menuState.message);
          }}
          onReportMessage={() => {
            if (menuState) onReportMessage(menuState.message);
          }}
        />

        <div ref={bottomRef} />
      </div>
    );
  }
);
