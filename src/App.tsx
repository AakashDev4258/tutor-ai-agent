import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { GraduationCap } from 'lucide-react';
import { ChatHeader } from './components/ChatHeader';
import { ChatViewport } from './components/ChatViewport';
import { Composer } from './components/Composer';
import { CustomizePanel } from './components/CustomizePanel';
import { FeedbackModal } from './components/FeedbackModal';
import { FeedbackToast, ToastNotice } from './components/FeedbackToast';
import { LoginPage } from './components/LoginPage';
import { NewChatDashboard } from './components/NewChatDashboard';
import { Sidebar } from './components/Sidebar';

const AgentViews = React.lazy(() =>
  import('./components/AgentViews').then((m) => ({ default: m.AgentViews }))
);
const WorkspaceViews = React.lazy(() =>
  import('./components/WorkspaceViews').then((m) => ({ default: m.WorkspaceViews }))
);
const UserSettingsModal = React.lazy(() =>
  import('./components/WorkspaceViews').then((m) => ({ default: m.UserSettingsModal }))
);
import { INITIAL_APPEARANCE, INITIAL_PLUGINS } from './data/initialData';
import { getSupabaseClient, initSupabase } from './lib/supabase';
import { authorizedPost, getAuthHeaders } from './services/apiClient';
import { invalidateStorageUrlCache, resolveStorageUrl } from './services/storageService';
import { shouldRenderCustomWallpaper } from './utils/wallpaper';
import { useVoiceCommand } from './hooks/useVoiceCommand';
import { getFontScale } from './utils/appearanceScale';
import { mapOAuthErrorMessage, parseAuthCallbackUrl } from './utils/authCallback';
import { buildClientChatHistoryPayload, OutgoingHistoryMessage } from './utils/chatOptimistic';
import { resolveChatStateAfterDeletion } from './utils/chatHistory';
import {
  applyGeneratedTitleToChats,
  buildClientTitleRequestAttachments,
  buildFallbackChatTitle,
  DEFAULT_CHAT_TITLE,
  isPlaceholderChatTitle,
  sanitizeGeneratedTitle,
  shouldAutoGenerateChatTitle,
} from './utils/chatTitle';
import { buildExplainTopicStarterPrompt } from './utils/landingDashboard';
import { FeedbackCategory } from './utils/messageActions';
import { classifyTutorError, TutorAbortReason } from './utils/tutorError';
import { computeNextWordRevealLength, getAdaptiveWordsPerTick } from './utils/wordStream';
import {
  ActiveAuthIdentity,
  addTutorMessage,
  clearTutorConversationMessages,
  createTutorArtifact,
  createTutorCodeSnippet,
  createTutorConversation,
  createTutorProject,
  deleteAllTutorConversations,
  deleteTutorConversationAndMessages,
  ensureStudentWorkspaceDocs,
  saveTutorAssessment,
  saveTutorExamAttempt,
  saveTutorLearningProfile,
  saveTutorPreferences,
  saveTutorProfile,
  saveTutorProgress,
  saveTutorStudyPlan,
  subscribeConversationMessages,
  subscribeWorkspaceData,
  updateTutorConversationMeta,
} from './services/tutorDataService';
import {
  AccentOption,
  AppearanceSettings,
  AssessmentRecord,
  ChatAttachment,
  ChatMessage,
  ChatSession,
  CodeSnippet,
  ExamAttemptRecord,
  LearningProfile,
  NavSection,
  ProgressRecord,
  QuizPayload,
  ReferenceImageItem,
  StudentProfile,
  StudyArtifact,
  StudyPlanRecord,
  StudyProject,
  TutorIntentType,
  TutorPlugin,
} from './types/tutor';

const ACCENT_PALETTES: Record<
  AccentOption,
  { primary: string; from: string; to: string; glow: string }
> = {
  purple: {
    primary: '#7e3bf2',
    from: '#8b5cf6',
    to: '#6d28d9',
    glow: 'rgba(126, 59, 242, 0.45)',
  },
  indigo: {
    primary: '#6366f1',
    from: '#6366f1',
    to: '#4338ca',
    glow: 'rgba(99, 102, 241, 0.45)',
  },
  violet: {
    primary: '#6b21a8',
    from: '#7e22ce',
    to: '#581c87',
    glow: 'rgba(126, 34, 206, 0.45)',
  },
};

const EMPTY_PROFILE: StudentProfile = {
  uid: '',
  name: 'Student',
  email: '',
  profilePictureUrl: '',
  educationLevel: 'University',
  subjects: [],
  learningGoals: '',
  preferredStyle: 'Step-by-step & clear',
  preferredLanguage: 'English',
  tier: 'Free',
  persona: 'Adaptive Tutor',
  dailyGoalMinutes: 120,
};

const EMPTY_LEARNING_PROFILE: LearningProfile = {
  educationLevel: 'University',
  strengths: [],
  weaknesses: [],
  recommendedFocus: '',
};

const EMPTY_PROGRESS: ProgressRecord = {
  totalStudySessions: 0,
  completedTopics: [],
  subjectPerformance: {},
  learningStreakDays: 1,
  weakTopics: [],
  historyPoints: [],
  recommendations: [],
  plannerNotification: '',
};

let lastHandledCallbackHref: string | null = null;

export default function App() {
  const [supabaseUser, setSupabaseUser] = useState<User | null>(null);
  const [supabaseChecked, setSupabaseChecked] = useState(false);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState(false);
  const [oauthBannerError, setOauthBannerError] = useState<string | null>(null);
  const [authStatusLabel, setAuthStatusLabel] = useState('Restoring secure student session...');
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const authReady = supabaseChecked;

  const activeAuth = useMemo<ActiveAuthIdentity | null>(() => {
    if (supabaseUser) {
      return {
        provider: 'supabase',
        uid: supabaseUser.id,
        email: supabaseUser.email ?? '',
        displayName:
          (typeof supabaseUser.user_metadata?.full_name === 'string' && supabaseUser.user_metadata.full_name) ||
          (typeof supabaseUser.user_metadata?.name === 'string' && supabaseUser.user_metadata.name) ||
          '',
        photoURL:
          typeof supabaseUser.user_metadata?.avatar_url === 'string'
            ? supabaseUser.user_metadata.avatar_url
            : '',
        supabaseUser,
      };
    }
    return null;
  }, [supabaseUser]);

  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string>('');
  const [activeMessages, setActiveMessages] = useState<ChatMessage[]>([]);
  const [activeSection, setActiveSection] = useState<NavSection>('chat');

  const [projects, setProjects] = useState<StudyProject[]>([]);
  const [artifacts, setArtifacts] = useState<StudyArtifact[]>([]);
  const [codeSnippets, setCodeSnippets] = useState<CodeSnippet[]>([]);
  const [studyPlans, setStudyPlans] = useState<StudyPlanRecord[]>([]);
  const [assessments, setAssessments] = useState<AssessmentRecord[]>([]);
  const [examAttempts, setExamAttempts] = useState<ExamAttemptRecord[]>([]);
  const [progress, setProgress] = useState<ProgressRecord>(EMPTY_PROGRESS);
  const [learningProfile, setLearningProfile] = useState<LearningProfile>(EMPTY_LEARNING_PROFILE);

  const [plugins, setPlugins] = useState<TutorPlugin[]>(INITIAL_PLUGINS);
  const [appearance, setAppearance] = useState<AppearanceSettings>(INITIAL_APPEARANCE);
  const [resolvedWallpaperUrl, setResolvedWallpaperUrl] = useState('');
  const [wallpaperRetryCount, setWallpaperRetryCount] = useState(0);
  const [profile, setProfile] = useState<StudentProfile>(EMPTY_PROFILE);

  const [focusMode, setFocusMode] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [viewportHeightPx, setViewportHeightPx] = useState<number | null>(null);

  const [feedbackTarget, setFeedbackTarget] = useState<ChatMessage | null>(null);
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [toastNotice, setToastNotice] = useState<ToastNotice | null>(null);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingExpectingImages, setStreamingExpectingImages] = useState(false);
  const [pendingUserMessage, setPendingUserMessage] = useState<ChatMessage | null>(null);
  const [optimisticAssistantMessage, setOptimisticAssistantMessage] = useState<ChatMessage | null>(null);
  const [localErrorBanner, setLocalErrorBanner] = useState<string | null>(null);
  const inFlightRequestRef = useRef(false);
  const activeStreamAbortRef = useRef<{
    abort: (reason: TutorAbortReason) => void;
  } | null>(null);
  const lastFailedTurnRef = useRef<{
    chatId: string;
    subject: string;
    projectId?: string;
    history: OutgoingHistoryMessage[];
    isFirstMessage: boolean;
    currentTitle: string;
    firstUserText: string;
  } | null>(null);

  const seededFirstChatRef = useRef<string | null>(null);
  const chatsRef = useRef<ChatSession[]>([]);
  chatsRef.current = chats;
  const titleGenerationAttemptedRef = useRef<Set<string>>(new Set());
  const pendingGeneratedTitlesRef = useRef<Map<string, string>>(new Map());

  const speechLanguage = useMemo(() => {
    const lang = profile.preferredLanguage.trim().toLowerCase();
    if (lang.includes('spanish')) return 'es-ES';
    if (lang.includes('french')) return 'fr-FR';
    if (lang.includes('german')) return 'de-DE';
    if (lang.includes('hindi')) return 'hi-IN';
    if (lang.includes('portuguese')) return 'pt-BR';
    if (lang.includes('japanese')) return 'ja-JP';
    if (lang.includes('chinese') || lang.includes('mandarin')) return 'zh-CN';
    return 'en-US';
  }, [profile.preferredLanguage]);

  const voice = useVoiceCommand(speechLanguage);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) ?? chats[0] ?? null,
    [chats, activeChatId]
  );

  const resetSignedOutState = useCallback(() => {
    setWorkspaceReady(false);
    setChats([]);
    setActiveChatId('');
    setActiveMessages([]);
    setProjects([]);
    setArtifacts([]);
    setCodeSnippets([]);
    setStudyPlans([]);
    setAssessments([]);
    setExamAttempts([]);
    setProgress(EMPTY_PROGRESS);
    setLearningProfile(EMPTY_LEARNING_PROFILE);
    setProfile(EMPTY_PROFILE);
    setAppearance(INITIAL_APPEARANCE);
    setPlugins(INITIAL_PLUGINS);
    seededFirstChatRef.current = null;
    titleGenerationAttemptedRef.current.clear();
    pendingGeneratedTitlesRef.current.clear();
  }, []);

  // Auth initialization: Supabase Auth listener
  useEffect(() => {
    let active = true;
    let subscription: { unsubscribe: () => void } | null = null;

    const startAuth = async () => {
      const currentHref = window.location.href;
      const cb = parseAuthCallbackUrl(currentHref);
      if (cb.isCallbackPath || cb.hasAuthPayload) {
        setAuthStatusLabel('Completing Sign-In...');
      }

      const supabase = await initSupabase();
      if (!active) return;

      if (!supabase) {
        if (cb.isCallbackPath || cb.hasAuthPayload) {
          window.history.replaceState({}, '', '/');
          setOauthBannerError(
            'Supabase authentication is not configured yet. Add your Supabase credentials in Settings → Secrets.'
          );
        }
        setSupabaseUser(null);
        setSupabaseChecked(true);
        return;
      }

      if ((cb.isCallbackPath || cb.hasAuthPayload) && lastHandledCallbackHref !== currentHref) {
        lastHandledCallbackHref = currentHref;
        try {
          if (cb.error || cb.errorCode || cb.errorDescription) {
            setOauthBannerError(
              mapOAuthErrorMessage(
                {
                  error: cb.error,
                  errorCode: cb.errorCode,
                  errorDescription: cb.errorDescription,
                },
                window.location.origin
              )
            );
            window.history.replaceState({}, '', '/');
          } else if (cb.code) {
            const { error: exchangeErr } = await supabase.auth.exchangeCodeForSession(cb.code);
            window.history.replaceState({}, '', '/');
            if (exchangeErr) {
              setOauthBannerError(
                mapOAuthErrorMessage(
                  { rawMessage: exchangeErr.message },
                  window.location.origin
                )
              );
            } else {
              setOauthBannerError(null);
              if (cb.type === 'recovery') {
                setPasswordRecoveryMode(true);
              }
            }
          } else if (cb.accessToken && cb.refreshToken) {
            const { error: sessErr } = await supabase.auth.setSession({
              access_token: cb.accessToken,
              refresh_token: cb.refreshToken,
            });
            window.history.replaceState({}, '', '/');
            if (sessErr) {
              setOauthBannerError(
                mapOAuthErrorMessage(
                  { rawMessage: sessErr.message },
                  window.location.origin
                )
              );
            } else {
              setOauthBannerError(null);
              if (cb.type === 'recovery') {
                setPasswordRecoveryMode(true);
              }
            }
          } else if (cb.isCallbackPath) {
            window.history.replaceState({}, '', '/');
            const { data: existingData } = await supabase.auth.getSession();
            if (!existingData.session) {
              setOauthBannerError(
                'Google authentication was not completed. Please click Continue with Google to try again.'
              );
            }
          }
        } catch (err) {
          window.history.replaceState({}, '', '/');
          setOauthBannerError(
            mapOAuthErrorMessage(
              { rawMessage: err instanceof Error ? err.message : String(err) },
              window.location.origin
            )
          );
        }
      }

      if (!active) return;

      const { data } = await supabase.auth.getSession();
      if (!active) return;

      const initialUser = data.session?.user ?? null;
      setSupabaseUser(initialUser);
      setSupabaseChecked(true);
      if (initialUser) {
        setOauthBannerError(null);
      }

      const authListener = supabase.auth.onAuthStateChange((event, session) => {
        if (!active) return;
        if (event === 'PASSWORD_RECOVERY') {
          setPasswordRecoveryMode(true);
        }
        if (event === 'SIGNED_IN' && session?.user) {
          setOauthBannerError(null);
        }
        const nextUser = session?.user ?? null;
        setSupabaseUser(nextUser);
        setSupabaseChecked(true);
        if (!nextUser) {
          setPasswordRecoveryMode(false);
        }
      });
      subscription = authListener.data.subscription;
    };

    void startAuth();

    return () => {
      active = false;
      subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (authReady && !activeAuth) {
      resetSignedOutState();
    }
  }, [authReady, activeAuth, resetSignedOutState]);

  // Bootstrap workspace documents & realtime subscriptions when authenticated
  useEffect(() => {
    if (!activeAuth || passwordRecoveryMode) return;
    const { provider, uid } = activeAuth;
    let cancelled = false;
    let unsubs: Array<() => void> = [];

    const boot = async () => {
      setWorkspaceReady(false);
      setLocalErrorBanner(null);
      try {
        const initial = await ensureStudentWorkspaceDocs(
          activeAuth,
          INITIAL_APPEARANCE,
          INITIAL_PLUGINS
        );
        if (cancelled) return;

        setProfile(initial.profile);
        setAppearance({
          wallpaper: initial.preferences.wallpaper,
          customWallpaperUrl: initial.preferences.customWallpaperUrl,
          fontFamily: initial.preferences.fontFamily,
          fontSize: initial.preferences.fontSize,
          theme: initial.preferences.theme,
          accent: initial.preferences.accent,
          bubbleStyle: initial.preferences.bubbleStyle,
        });
        setPlugins(
          INITIAL_PLUGINS.map((p) => ({
            ...p,
            enabled: initial.preferences.activePlugins.includes(p.id),
          }))
        );
        setLearningProfile(initial.learningProfile);

        unsubs = subscribeWorkspaceData(provider, uid, {
          onConversations: (items) => {
            const pendingTitles = pendingGeneratedTitlesRef.current;
            const merged = items.map((item) => {
              const pending = pendingTitles.get(item.id);
              if (!pending) return item;
              if (!isPlaceholderChatTitle(item.title)) {
                pendingTitles.delete(item.id);
                return item;
              }
              return { ...item, title: pending };
            });
            setChats(merged);
            if (items.length === 0) {
              if (seededFirstChatRef.current !== uid) {
                seededFirstChatRef.current = uid;
                void createTutorConversation(provider, uid, {
                  title: DEFAULT_CHAT_TITLE,
                  subject: initial.profile.subjects[0] || 'Computer Networks',
                }).then((newId) => {
                  setActiveChatId(newId);
                });
              } else {
                setActiveChatId('');
                setActiveMessages([]);
                setPendingUserMessage(null);
                setOptimisticAssistantMessage(null);
                setActiveSection('chat');
              }
            } else {
              seededFirstChatRef.current = uid;
              setActiveChatId((prev) =>
                prev && items.some((c) => c.id === prev) ? prev : items[0].id
              );
            }
          },
          onProjects: setProjects,
          onArtifacts: setArtifacts,
          onCodeSnippets: setCodeSnippets,
          onStudyPlans: setStudyPlans,
          onAssessments: setAssessments,
          onExamAttempts: setExamAttempts,
          onProgress: setProgress,
        });
        setWorkspaceReady(true);
      } catch (err) {
        console.error('Failed to initialize workspace:', err);
        if (!cancelled) {
          setLocalErrorBanner(
            err instanceof Error
              ? `Database setup incomplete: ${err.message}`
              : 'Unable to initialize your student workspace.'
          );
          setWorkspaceReady(true);
        }
      }
    };

    void boot();

    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [activeAuth, passwordRecoveryMode]);

  // Subscribe to messages for the active conversation
  useEffect(() => {
    setPendingUserMessage((prev) =>
      prev && activeChatId && (prev.conversationId === activeChatId || prev.conversationId === 'pending')
        ? { ...prev, conversationId: activeChatId }
        : null
    );
    setOptimisticAssistantMessage((prev) =>
      prev && activeChatId && prev.conversationId === activeChatId ? prev : null
    );
    if (!activeAuth || !activeChatId || passwordRecoveryMode) {
      setActiveMessages([]);
      return;
    }
    const unsub = subscribeConversationMessages(
      activeAuth.provider,
      activeAuth.uid,
      activeChatId,
      (msgs) => {
        setActiveMessages(msgs);
      }
    );
    return () => unsub();
  }, [activeAuth, activeChatId, passwordRecoveryMode]);

  // Resolve private custom wallpaper reference (sb://) into a signed URL
  useEffect(() => {
    setWallpaperRetryCount(0);
  }, [appearance.wallpaper, appearance.customWallpaperUrl]);

  useEffect(() => {
    let active = true;
    if (appearance.wallpaper !== 'custom' || !appearance.customWallpaperUrl) {
      setResolvedWallpaperUrl('');
      return;
    }
    void resolveStorageUrl(appearance.customWallpaperUrl).then((url) => {
      if (active) setResolvedWallpaperUrl(url);
    });
    return () => {
      active = false;
    };
  }, [appearance.wallpaper, appearance.customWallpaperUrl, wallpaperRetryCount]);

  // Sync Tailwind dark class & CSS variables
  useEffect(() => {
    const root = document.documentElement;
    if (!activeAuth || appearance.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    const palette = ACCENT_PALETTES[appearance.accent];
    const fontScale = getFontScale(appearance.fontSize);
    root.style.setProperty('--accent-primary', palette.primary);
    root.style.setProperty('--accent-from', palette.from);
    root.style.setProperty('--accent-to', palette.to);
    root.style.setProperty('--accent-glow', palette.glow);
    root.style.setProperty('--tutor-font', appearance.fontFamily);
    root.style.setProperty('--tutor-font-size', `${fontScale.px}px`);
  }, [appearance, activeAuth]);

  // Escape closes overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCustomizeOpen(false);
        setMobileSidebarOpen(false);
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Track mobile virtual keyboard shrinkage so bottom composer stays above on-screen keyboard
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;

    const updateViewportHeight = () => {
      const keyboardOpen = window.innerHeight - vv.height > 80;
      setViewportHeightPx(keyboardOpen ? Math.round(vv.height) : null);
    };

    vv.addEventListener('resize', updateViewportHeight);
    window.addEventListener('orientationchange', updateViewportHeight);
    return () => {
      vv.removeEventListener('resize', updateViewportHeight);
      window.removeEventListener('orientationchange', updateViewportHeight);
    };
  }, []);

  const showToast = useCallback(
    (title: string, body: string, variant: 'feedback' | 'info' = 'info') => {
      setToastNotice({
        id: Date.now(),
        title,
        body,
        variant,
      });
    },
    []
  );

  const dismissToast = useCallback(() => {
    setToastNotice(null);
  }, []);

  const persistPreferences = (
    nextAppearance: AppearanceSettings,
    nextPersona: StudentProfile['persona'],
    nextPlugins: TutorPlugin[]
  ) => {
    if (!activeAuth) return;
    const activeIds = nextPlugins.filter((p) => p.enabled).map((p) => p.id);
    void saveTutorPreferences(
      activeAuth.provider,
      activeAuth.uid,
      nextAppearance,
      nextPersona,
      activeIds
    );
  };

  const updateAppearance = (partial: Partial<AppearanceSettings>) => {
    setAppearance((prev) => {
      const next = { ...prev, ...partial };
      persistPreferences(next, profile.persona, plugins);
      return next;
    });
  };

  const handleSignOut = async () => {
    voice.cancelListening();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setCustomizeOpen(false);
    setMobileSidebarOpen(false);
    setSettingsOpen(false);
    setFeedbackTarget(null);
    setFeedbackError(null);
    setOauthBannerError(null);
    setLocalErrorBanner(null);
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
  };

  const triggerAsyncChatTitle = useCallback(
    (params: {
      chatId: string;
      userId: string;
      subject: string;
      firstMessage: string;
      attachments: ChatAttachment[];
      currentTitle?: string;
    }) => {
      const currentChat = chatsRef.current.find((c) => c.id === params.chatId);
      const effectiveTitle = params.currentTitle ?? currentChat?.title ?? DEFAULT_CHAT_TITLE;
      const hasInputContext =
        params.firstMessage.trim().length > 0 || params.attachments.length > 0;

      if (
        !shouldAutoGenerateChatTitle({
          chatId: params.chatId,
          isFirstMessage: true,
          currentTitle: effectiveTitle,
          attemptedChatIds: titleGenerationAttemptedRef.current,
          hasInputContext,
        })
      ) {
        return;
      }

      titleGenerationAttemptedRef.current.add(params.chatId);
      const titleAttachments = buildClientTitleRequestAttachments(
        params.attachments,
        params.firstMessage
      );

      const commitGeneratedTitle = (candidateTitle: string) => {
        if (!activeAuth) return;
        const latestChat = chatsRef.current.find((c) => c.id === params.chatId);
        // Never overwrite a title if the student manually renamed it while generation was in flight
        if (latestChat && !isPlaceholderChatTitle(latestChat.title)) {
          return;
        }
        pendingGeneratedTitlesRef.current.set(params.chatId, candidateTitle);
        setChats((prev) => applyGeneratedTitleToChats(prev, params.chatId, candidateTitle));
        void updateTutorConversationMeta(
          activeAuth.provider,
          params.chatId,
          { title: candidateTitle },
          params.userId,
          { preserveTimestamp: true }
        ).catch((err) => {
          console.warn('Title persistence warning:', err);
        });
      };

      void authorizedPost<{ title: string }>('/api/tutor/title', {
        firstMessage: params.firstMessage,
        subject: params.subject,
        attachments: titleAttachments,
      })
        .then((res) => {
          const clean =
            sanitizeGeneratedTitle(res.title ?? '', params.subject) ||
            buildFallbackChatTitle({
              firstMessage: params.firstMessage,
              subject: params.subject,
              attachments: titleAttachments,
            });
          commitGeneratedTitle(clean);
        })
        .catch(() => {
          const fallbackTitle = buildFallbackChatTitle({
            firstMessage: params.firstMessage,
            subject: params.subject,
            attachments: titleAttachments,
          });
          commitGeneratedTitle(fallbackTitle);
        });
    },
    [activeAuth]
  );

  const handleStopStreaming = useCallback(() => {
    activeStreamAbortRef.current?.abort('user_cancelled');
  }, []);

  const fetchTutorReply = async (params: {
    chatId: string;
    subject: string;
    projectId?: string;
    history: OutgoingHistoryMessage[];
    isFirstMessage?: boolean;
    currentTitle?: string;
    firstUserText?: string;
    parallelUserPersistence?: Promise<unknown>;
  }) => {
    if (!activeAuth) return;
    const { provider, uid } = activeAuth;
    const requestId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const clientStartedAt = performance.now();
    inFlightRequestRef.current = true;
    setIsStreaming(true);
    setStreamingText('');
    setStreamingExpectingImages(false);
    setOptimisticAssistantMessage(null);
    setLocalErrorBanner(null);

    const project = projects.find((p) => p.id === params.projectId);
    const activePluginIds = plugins.filter((p) => p.enabled).map((p) => p.id);

    lastFailedTurnRef.current = {
      chatId: params.chatId,
      subject: params.subject,
      projectId: params.projectId,
      history: params.history,
      isFirstMessage: Boolean(params.isFirstMessage),
      currentTitle: params.currentTitle ?? '',
      firstUserText: params.firstUserText ?? '',
    };

    const controller = new AbortController();
    let abortReason: TutorAbortReason | null = null;
    const triggerAbort = (reason: TutorAbortReason) => {
      if (abortReason === null) {
        abortReason = reason;
      }
      controller.abort();
    };
    activeStreamAbortRef.current = { abort: triggerAbort };

    const FIRST_BYTE_TIMEOUT_MS = 25_000;
    const IDLE_CHUNK_TIMEOUT_MS = 20_000;
    const HARD_CEILING_TIMEOUT_MS = 90_000;

    let idleTimerId: number | null = null;
    const firstByteTimerId = window.setTimeout(() => {
      triggerAbort('first_byte_timeout');
    }, FIRST_BYTE_TIMEOUT_MS);
    const hardCeilingTimerId = window.setTimeout(() => {
      triggerAbort('hard_timeout');
    }, HARD_CEILING_TIMEOUT_MS);

    const clearAllTimers = () => {
      window.clearTimeout(firstByteTimerId);
      window.clearTimeout(hardCeilingTimerId);
      if (idleTimerId !== null) {
        window.clearTimeout(idleTimerId);
        idleTimerId = null;
      }
    };

    const resetIdleTimer = () => {
      window.clearTimeout(firstByteTimerId);
      if (idleTimerId !== null) {
        window.clearTimeout(idleTimerId);
      }
      idleTimerId = window.setTimeout(() => {
        triggerAbort('stream_idle_timeout');
      }, IDLE_CHUNK_TIMEOUT_MS);
    };

    let targetText = '';
    let capturedReferenceImages: ReferenceImageItem[] = [];
    let capturedIntent: TutorIntentType | undefined;
    let capturedExpectingImages = false;
    let capturedImageQueries: string[] = [];
    let revealedLength = 0;
    let streamDone = false;
    let receivedDoneEvent = false;
    let firstTokenMs: number | null = null;
    let headersMs: number | null = null;
    let httpStatus: number | undefined;
    let serverErrorCode: string | undefined;
    let tickerId: number | null = null;
    let resolveDrain: (() => void) | null = null;
    const completeDrain = () => {
      const fn = resolveDrain;
      resolveDrain = null;
      if (fn) fn();
    };

    const stepWordReveal = () => {
      if (revealedLength < targetText.length) {
        const remaining = targetText.length - revealedLength;
        const wordsPerTick = getAdaptiveWordsPerTick(remaining, streamDone);
        revealedLength = computeNextWordRevealLength(targetText, revealedLength, wordsPerTick);
        setStreamingText(targetText.slice(0, revealedLength));
      }
      if (streamDone && revealedLength >= targetText.length) {
        if (tickerId !== null) {
          window.clearInterval(tickerId);
          tickerId = null;
        }
        completeDrain();
      }
    };

    console.debug(`[perf][req=${requestId}] tutor request initiated`);

    try {
      const headers = await getAuthHeaders();
      const fetchPromise = fetch('/api/tutor/chat', {
        method: 'POST',
        headers: {
          ...headers,
          'X-Request-Id': requestId,
        },
        signal: controller.signal,
        body: JSON.stringify({
          stream: true,
          subject: params.subject,
          projectContext: project?.syllabusNotes ?? '',
          activePlugins: activePluginIds,
          studentContext: {
            name: profile.name,
            educationLevel: learningProfile.educationLevel || profile.educationLevel,
            preferredStyle: profile.preferredStyle,
            preferredLanguage: profile.preferredLanguage,
            persona: profile.persona,
            subjects: profile.subjects,
            learningGoals: profile.learningGoals,
            strengths: learningProfile.strengths,
            weaknesses: learningProfile.weaknesses,
            recommendedFocus: learningProfile.recommendedFocus,
          },
          messages: params.history,
        }),
      });

      // Run AI inference request and initial user message DB persistence concurrently
      const [response] = await Promise.all([
        fetchPromise,
        params.parallelUserPersistence ?? Promise.resolve(),
      ]);
      headersMs = Math.round(performance.now() - clientStartedAt);
      httpStatus = response.status;

      if (!response.ok) {
        const errBody = (await response.json().catch(() => ({ error: 'Request failed.' }))) as {
          error?: string;
          code?: string;
        };
        serverErrorCode = errBody.code;
        throw new Error(errBody.error || `HTTP ${response.status}`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('Streaming not supported by browser.');

      resetIdleTimer();
      tickerId = window.setInterval(stepWordReveal, 28);

      const decoder = new TextDecoder();
      let buffer = '';

      const processSseEvent = (rawEvent: string) => {
        const lines = rawEvent.split(/\r?\n/);
        const dataLines: string[] = [];
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.startsWith(':')) {
            // Keepalive heartbeat received from backend
            resetIdleTimer();
          } else if (trimmed.startsWith('data:')) {
            dataLines.push(trimmed.slice(5).trimStart());
          }
        }
        if (dataLines.length === 0) return;
        resetIdleTimer();
        const jsonText = dataLines.join('\n');
        let payload: {
          text?: string;
          error?: string;
          code?: string;
          done?: boolean;
          referenceImages?: ReferenceImageItem[];
          intent?: TutorIntentType;
          expectingImages?: boolean;
          imageQueries?: string[];
        };
        try {
          payload = JSON.parse(jsonText) as typeof payload;
        } catch {
          return;
        }
        if (payload.error) {
          serverErrorCode = payload.code;
          throw new Error(payload.error);
        }
        if (payload.done) {
          receivedDoneEvent = true;
        }
        if (payload.intent) {
          capturedIntent = payload.intent;
        }
        if (Array.isArray(payload.imageQueries)) {
          capturedImageQueries = payload.imageQueries.filter(
            (q): q is string => typeof q === 'string' && q.trim().length > 0
          );
        }
        if (typeof payload.expectingImages === 'boolean') {
          capturedExpectingImages = payload.expectingImages;
          setStreamingExpectingImages(payload.expectingImages);
        }
        if (Array.isArray(payload.referenceImages) && payload.referenceImages.length > 0) {
          capturedReferenceImages = payload.referenceImages;
          capturedExpectingImages = false;
          setStreamingExpectingImages(false);
        }
        if (payload.text) {
          if (firstTokenMs === null) {
            firstTokenMs = Math.round(performance.now() - clientStartedAt);
          }
          targetText += payload.text;
          if (revealedLength === 0) {
            stepWordReveal();
          }
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          break;
        }
        resetIdleTimer();
        buffer += decoder.decode(value, { stream: true });

        const events = buffer.split(/\r?\n\r?\n/);
        buffer = events.pop() ?? '';

        for (const evt of events) {
          processSseEvent(evt);
        }
      }

      if (buffer.trim()) {
        for (const evt of buffer.split(/\r?\n\r?\n/)) {
          processSseEvent(evt);
        }
      }

      if (!receivedDoneEvent) {
        serverErrorCode = 'STREAM_INTERRUPTED';
        throw new Error('Stream interrupted before completion.');
      }

      streamDone = true;
      if (revealedLength < targetText.length) {
        await new Promise<void>((resolve) => {
          resolveDrain = resolve;
          stepWordReveal();
        });
      } else if (tickerId !== null) {
        window.clearInterval(tickerId);
        tickerId = null;
      }

      const finalText = targetText.trim();
      if (!finalText) {
        serverErrorCode = 'MALFORMED_RESPONSE';
        throw new Error('No response was received from Tutor AI Agent. Please try again.');
      }

      const clientRoundTripMs = Math.round(performance.now() - clientStartedAt);
      console.debug(
        `[perf][req=${requestId}] tutor stream completed headersMs=${headersMs ?? 0} ttftMs=${firstTokenMs ?? clientRoundTripMs} totalMs=${clientRoundTripMs}`
      );

      const needsAsyncImageFetch =
        capturedExpectingImages &&
        capturedReferenceImages.length === 0 &&
        capturedImageQueries.length > 0;

      const optMsgId = `opt-assistant-${Date.now()}`;
      setOptimisticAssistantMessage({
        id: optMsgId,
        conversationId: params.chatId,
        role: 'assistant',
        content: finalText,
        referenceImages: capturedReferenceImages.length > 0 ? capturedReferenceImages : undefined,
        expectingImages: needsAsyncImageFetch,
        intent: capturedIntent,
        timestamp: 'now',
        agentName: 'Personal Tutor Agent',
      });
      setIsStreaming(false);
      setStreamingExpectingImages(false);
      inFlightRequestRef.current = false;
      activeStreamAbortRef.current = null;
      lastFailedTurnRef.current = null;

      const persistFinalAssistantTurn = async (imagesToPersist: ReferenceImageItem[]) => {
        const finalIntent =
          imagesToPersist.length > 0 && capturedIntent === 'detailed_explanation'
            ? 'reference_image'
            : capturedIntent;
        await Promise.all([
          addTutorMessage(provider, uid, params.chatId, {
            role: 'assistant',
            content: finalText,
            referenceImages: imagesToPersist.length > 0 ? imagesToPersist : undefined,
            intent: finalIntent,
            agentName: 'Personal Tutor Agent',
          }),
          updateTutorConversationMeta(
            provider,
            params.chatId,
            { lastMessagePreview: finalText.slice(0, 140) },
            uid
          ),
          saveTutorProgress(provider, uid, {
            ...progress,
            totalStudySessions: progress.totalStudySessions + 1,
          }),
        ]);
      };

      if (needsAsyncImageFetch) {
        void authorizedPost<{ images: ReferenceImageItem[] }>('/api/media/reference-images', {
          queries: capturedImageQueries,
          limit: 3,
        })
          .then((res) => (Array.isArray(res?.images) ? res.images : []))
          .catch(() => [] as ReferenceImageItem[])
          .then(async (asyncImages) => {
            setOptimisticAssistantMessage((prev) =>
              prev && prev.id === optMsgId
                ? {
                    ...prev,
                    expectingImages: false,
                    referenceImages: asyncImages.length > 0 ? asyncImages : prev.referenceImages,
                  }
                : prev
            );
            await persistFinalAssistantTurn(asyncImages);
          })
          .catch((persistErr) => {
            console.warn('Async visual persistence warning:', persistErr);
          });
      } else {
        void persistFinalAssistantTurn(capturedReferenceImages).catch((persistErr) => {
          console.warn('Assistant persistence warning:', persistErr);
        });
      }
    } catch (err) {
      const partialContent = targetText.trim();
      const rawMsg = err instanceof Error ? err.message : String(err);
      const errWithMeta = err as { status?: number; code?: string };
      const classified = classifyTutorError({
        status: httpStatus ?? errWithMeta?.status,
        code: serverErrorCode ?? errWithMeta?.code,
        message: rawMsg,
        abortReason,
        hadPartialContent: partialContent.length > 0,
      });

      const failedAfterMs = Math.round(performance.now() - clientStartedAt);
      console.warn(
        `[perf][req=${requestId}] tutor stream failed category=${classified.category} partialChars=${partialContent.length} totalMs=${failedAfterMs}`
      );

      if (!params.chatId) {
        setLocalErrorBanner(classified.message);
      }

      setOptimisticAssistantMessage({
        id: `opt-error-${Date.now()}`,
        conversationId: params.chatId,
        role: 'assistant',
        content: partialContent.length > 0 ? partialContent : classified.message,
        isError: true,
        isPartial: partialContent.length > 0,
        errorNotice: partialContent.length > 0 ? classified.message : undefined,
        timestamp: 'now',
        agentName: 'Personal Tutor Agent',
      });
      setIsStreaming(false);
      setStreamingExpectingImages(false);
      inFlightRequestRef.current = false;
      activeStreamAbortRef.current = null;
    } finally {
      clearAllTimers();
      if (tickerId !== null) {
        window.clearInterval(tickerId);
      }
      completeDrain();
      setStreamingText('');
      setStreamingExpectingImages(false);
    }
  };

  const handleSendMessage = async (
    text: string,
    attachments: ChatAttachment[] = [],
    overrideChat?: { id: string; subject: string; projectId?: string; isBrandNew?: boolean }
  ) => {
    const trimmed = text.trim();
    if (!activeAuth || isStreaming || inFlightRequestRef.current) return;
    if (!trimmed && attachments.length === 0) return;

    const { provider, uid } = activeAuth;
    inFlightRequestRef.current = true;

    let targetChatId = overrideChat?.id ?? activeChat?.id ?? '';
    const targetSubject = overrideChat?.subject ?? activeChat?.subject ?? 'Computer Networks';
    const targetProjectId = overrideChat?.projectId ?? activeChat?.projectId;
    const isFirstMessage = overrideChat?.isBrandNew ?? activeMessages.length === 0;
    const currentTitle = overrideChat?.isBrandNew
      ? DEFAULT_CHAT_TITLE
      : activeChat?.title ?? DEFAULT_CHAT_TITLE;

    setActiveSection('chat');
    voice.markTranscriptSent();
    setOptimisticAssistantMessage(null);
    setPendingUserMessage({
      id: `opt-user-${Date.now()}`,
      conversationId: targetChatId || 'pending',
      role: 'user',
      content: trimmed || text,
      attachments: attachments.length > 0 ? attachments : undefined,
      timestamp: 'now',
    });

    try {
      if (!targetChatId) {
        targetChatId = await createTutorConversation(provider, uid, {
          title: DEFAULT_CHAT_TITLE,
          subject: targetSubject,
          projectId: targetProjectId,
        });
        setChats((prev) =>
          prev.some((c) => c.id === targetChatId)
            ? prev
            : [
                {
                  id: targetChatId,
                  title: DEFAULT_CHAT_TITLE,
                  subject: targetSubject,
                  timeAgo: 'now',
                  updatedAt: Date.now(),
                  pinned: false,
                  projectId: targetProjectId,
                  lastMessagePreview: trimmed.slice(0, 140),
                },
                ...prev,
              ]
        );
        setPendingUserMessage((prev) =>
          prev ? { ...prev, conversationId: targetChatId } : prev
        );
        setActiveChatId(targetChatId);
      }

      const historyPayload = buildClientChatHistoryPayload(
        activeMessages,
        { content: trimmed || text, attachments },
        Boolean(overrideChat?.isBrandNew)
      );

      if (isFirstMessage) {
        window.setTimeout(() => {
          triggerAsyncChatTitle({
            chatId: targetChatId,
            userId: uid,
            subject: targetSubject,
            firstMessage: trimmed || text,
            attachments,
            currentTitle,
          });
        }, 700);
      }

      // Persist user message concurrently with the AI chat request
      const parallelUserPersistence = Promise.all([
        addTutorMessage(provider, uid, targetChatId, {
          role: 'user',
          content: trimmed || text,
          attachments: attachments.length > 0 ? attachments : undefined,
        }),
        updateTutorConversationMeta(
          provider,
          targetChatId,
          { lastMessagePreview: trimmed.slice(0, 140) },
          uid
        ),
      ]);

      await fetchTutorReply({
        chatId: targetChatId,
        subject: targetSubject,
        projectId: targetProjectId,
        history: historyPayload,
        isFirstMessage,
        currentTitle,
        firstUserText: trimmed || text,
        parallelUserPersistence,
      });
    } catch (err) {
      const classified = classifyTutorError({
        message: err instanceof Error ? err.message : 'Unable to send your message. Please try again.',
      });
      inFlightRequestRef.current = false;
      setIsStreaming(false);
      if (!targetChatId) {
        setLocalErrorBanner(classified.message);
      }
      setOptimisticAssistantMessage({
        id: `opt-error-${Date.now()}`,
        conversationId: targetChatId || activeChat?.id || 'pending',
        role: 'assistant',
        content: classified.message,
        isError: true,
        timestamp: 'now',
        agentName: 'Personal Tutor Agent',
      });
    }
  };

  const fetchTutorReplyRef = useRef(fetchTutorReply);
  fetchTutorReplyRef.current = fetchTutorReply;

  const handleRetryLast = useCallback(async () => {
    if (inFlightRequestRef.current || !lastFailedTurnRef.current) return;
    setLocalErrorBanner(null);
    const snapshot = lastFailedTurnRef.current;
    // Replay AI turn without duplicating user message persistence
    await fetchTutorReplyRef.current({
      chatId: snapshot.chatId,
      subject: snapshot.subject,
      projectId: snapshot.projectId,
      history: snapshot.history,
      isFirstMessage: snapshot.isFirstMessage,
      currentTitle: snapshot.currentTitle,
      firstUserText: snapshot.firstUserText,
    });
  }, []);

  const handleNewChat = async (
    subject = profile.subjects[0] || 'General Studies',
    projectId?: string
  ) => {
    if (!activeAuth) return;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setPendingUserMessage(null);
    setOptimisticAssistantMessage(null);

    if (
      !projectId &&
      activeChat &&
      activeMessages.length === 0 &&
      !isStreaming &&
      isPlaceholderChatTitle(activeChat.title)
    ) {
      setActiveSection('chat');
      return;
    }

    const newId = await createTutorConversation(activeAuth.provider, activeAuth.uid, {
      title: DEFAULT_CHAT_TITLE,
      subject,
      projectId,
    });
    setChats((prev) =>
      prev.some((c) => c.id === newId)
        ? prev
        : [
            {
              id: newId,
              title: DEFAULT_CHAT_TITLE,
              subject,
              timeAgo: 'now',
              updatedAt: Date.now(),
              pinned: false,
              projectId,
            },
            ...prev,
          ]
    );
    setActiveChatId(newId);
    setActiveSection('chat');
  };

  const handleStartTopicChat = async (subject: string, initialPrompt: string) => {
    if (!activeAuth) return;
    const newId = await createTutorConversation(activeAuth.provider, activeAuth.uid, {
      title: DEFAULT_CHAT_TITLE,
      subject,
    });
    setChats((prev) =>
      prev.some((c) => c.id === newId)
        ? prev
        : [
            {
              id: newId,
              title: DEFAULT_CHAT_TITLE,
              subject,
              timeAgo: 'now',
              updatedAt: Date.now(),
              pinned: false,
            },
            ...prev,
          ]
    );
    setActiveChatId(newId);
    setActiveSection('chat');
    await handleSendMessage(initialPrompt, [], {
      id: newId,
      subject,
      isBrandNew: true,
    });
  };

  const handleDeleteChat = (chatId: string) => {
    if (!activeAuth) return;
    seededFirstChatRef.current = activeAuth.uid;
    titleGenerationAttemptedRef.current.delete(chatId);
    pendingGeneratedTitlesRef.current.delete(chatId);

    const resolution = resolveChatStateAfterDeletion({
      chats: chatsRef.current,
      activeChatId,
      deletedIds: [chatId],
    });
    setChats(resolution.nextChats);
    setActiveChatId(resolution.nextActiveChatId);
    if (chatId === activeChatId || resolution.shouldNavigateHome) {
      setActiveMessages([]);
      setPendingUserMessage(null);
      setOptimisticAssistantMessage(null);
    }
    if (resolution.shouldNavigateHome) {
      setActiveSection('chat');
      showToast('Chat History Empty', 'Returned to your Tutor AI home screen.', 'info');
    }

    void deleteTutorConversationAndMessages(activeAuth.provider, activeAuth.uid, chatId).catch(
      (err) => {
        setLocalErrorBanner(
          err instanceof Error ? err.message : 'Unable to delete chat session.'
        );
      }
    );
  };

  const handleDeleteAllChats = () => {
    if (!activeAuth) return;
    seededFirstChatRef.current = activeAuth.uid;
    titleGenerationAttemptedRef.current.clear();
    pendingGeneratedTitlesRef.current.clear();

    const resolution = resolveChatStateAfterDeletion({
      chats: chatsRef.current,
      activeChatId,
      deletedIds: chatsRef.current.map((c) => c.id),
    });
    setChats(resolution.nextChats);
    setActiveChatId(resolution.nextActiveChatId);
    setActiveMessages([]);
    setPendingUserMessage(null);
    setOptimisticAssistantMessage(null);
    setActiveSection('chat');
    showToast('Chat History Cleared', 'All conversations deleted. Returned to home screen.', 'info');

    void deleteAllTutorConversations(activeAuth.provider, activeAuth.uid).catch((err) => {
      setLocalErrorBanner(
        err instanceof Error ? err.message : 'Unable to clear chat history.'
      );
    });
  };

  const handleGenerateQuiz = async () => {
    if (!activeAuth || !activeChat || isStreaming) return;
    setActiveSection('chat');
    setIsStreaming(true);
    setStreamingText('Building a 3-question active recall quiz for you...');

    const contextSummary = activeMessages
      .slice(-6)
      .map((m) => `${m.role}: ${m.content}`)
      .join('\n');

    try {
      const data = await authorizedPost<QuizPayload>('/api/tutor/quiz', {
        topic: activeChat.subject,
        context: contextSummary,
      });

      await addTutorMessage(activeAuth.provider, activeAuth.uid, activeChat.id, {
        role: 'assistant',
        content: `Here is a quick active-recall check on **${activeChat.subject}**:`,
        quiz: data,
        agentName: 'Personal Tutor Agent',
      });
    } catch (err) {
      setLocalErrorBanner(err instanceof Error ? err.message : 'Quiz generation failed.');
    } finally {
      setIsStreaming(false);
      setStreamingText('');
    }
  };

  const handleExportMarkdown = () => {
    if (!activeChat) return;
    const lines = [
      `# ${activeChat.title}`,
      `Subject: ${activeChat.subject}`,
      '',
      ...activeMessages.map((m) => {
        const header =
          m.role === 'user'
            ? `**${profile.name}** (${m.timestamp}):`
            : `**Tutor AI Agent** (${m.timestamp}):`;
        const blocks = m.studyBlocks
          ? '\n' + m.studyBlocks.map((b) => `${b.index} ${b.timeRange} | ${b.label}`).join('\n')
          : '';
        const visuals =
          m.referenceImages && m.referenceImages.length > 0
            ? '\n\n**Reference Visuals:**\n' +
              m.referenceImages
                .map((img) => `- [${img.title}](${img.sourceUrl}) (${img.sourceName})`)
                .join('\n')
            : '';
        return `${header}\n${m.content}${blocks}${visuals}\n`;
      }),
    ].join('\n');

    const blob = new Blob([lines], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeChat.title.toLowerCase().replace(/\s+/g, '_')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBranchMessageInNewChat = async (message: ChatMessage) => {
    if (!activeAuth || isStreaming) return;

    try {
      const idx = activeMessages.findIndex((m) => m.id === message.id);
      const contextSlice =
        idx >= 0 ? activeMessages.slice(0, idx + 1) : [message];
      const baseTitle = (activeChat?.title || 'Study Session')
        .replace(/^Branch:\s*/i, '')
        .trim()
        .slice(0, 48);
      const branchTitle = `Branch: ${baseTitle || 'Study Session'}`;
      const subject =
        activeChat?.subject || profile.subjects[0] || 'General Studies';

      const newId = await createTutorConversation(activeAuth.provider, activeAuth.uid, {
        title: branchTitle,
        subject,
        projectId: activeChat?.projectId,
      });

      for (const item of contextSlice) {
        await addTutorMessage(activeAuth.provider, activeAuth.uid, newId, {
          role: item.role,
          content: item.content,
          attachments: item.attachments,
          diagrams: item.diagrams,
          referenceImages: item.referenceImages,
          intent: item.intent,
          studyBlocks: item.studyBlocks,
          followUpPrompt: item.followUpPrompt,
          quiz: item.quiz,
          agentName: item.agentName,
        });
      }

      const lastContent =
        contextSlice[contextSlice.length - 1]?.content || message.content;
      await updateTutorConversationMeta(
        activeAuth.provider,
        newId,
        { lastMessagePreview: lastContent.slice(0, 140) },
        activeAuth.uid
      );

      setPendingUserMessage(null);
      setOptimisticAssistantMessage(null);
      setActiveChatId(newId);
      setActiveSection('chat');
      showToast(
        'Branched in new chat',
        'Created a new study session with conversation context up to that message.',
        'info'
      );
    } catch (err) {
      setLocalErrorBanner(
        err instanceof Error
          ? `Unable to branch conversation: ${err.message}`
          : 'Unable to branch conversation.'
      );
    }
  };

  const handleOpenReportMessage = useCallback((message: ChatMessage) => {
    setFeedbackError(null);
    setFeedbackTarget(message);
  }, []);

  const handleSubmitFeedback = async ({
    category,
    description,
  }: {
    category: FeedbackCategory;
    description: string;
  }) => {
    if (!activeAuth || !feedbackTarget || feedbackSubmitting) return;
    setFeedbackSubmitting(true);
    setFeedbackError(null);

    try {
      await authorizedPost<{ ok: boolean; id: string }>(
        '/api/tutor/feedback',
        {
          messageId: feedbackTarget.id,
          conversationId: activeChat?.id ?? '',
          subject: activeChat?.subject ?? '',
          category,
          description,
          messageExcerpt: feedbackTarget.content.slice(0, 400),
        }
      );

      setFeedbackTarget(null);
      showToast(
        'Thank you for your feedback! 💜',
        'Your feedback has been submitted successfully. Your feedback helps us make Tutor AI Agent better.',
        'feedback'
      );
    } catch (err) {
      setFeedbackError(
        err instanceof Error
          ? err.message
          : 'Unable to submit feedback right now. Please try again.'
      );
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  const handleHeaderToggleVoice = () => {
    if (voice.voiceState === 'listening') {
      voice.stopListening();
    } else if (voice.voiceState === 'processing') {
      voice.cancelListening();
    } else {
      voice.startListening();
    }
  };

  const wallpaperClass =
    appearance.wallpaper === 'rain'
      ? 'chat-bg-rain'
      : appearance.wallpaper === 'purple'
      ? 'chat-bg-purple'
      : appearance.wallpaper === 'icons'
      ? 'chat-bg-icons'
      : 'chat-bg-dark';

  const hasCustomWallpaper = shouldRenderCustomWallpaper(
    appearance.wallpaper,
    resolvedWallpaperUrl
  );

  if (!authReady) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#131318] text-[#e4e1e9] flex flex-col items-center justify-center gap-3 px-4">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#8b5cf6] to-[#6d28d9] flex items-center justify-center shadow-lg">
          <GraduationCap className="w-6 h-6 text-white animate-pulse" />
        </div>
        <p className="text-xs font-mono text-[#cbc3d7] text-center">{authStatusLabel}</p>
      </div>
    );
  }

  if (!activeAuth || passwordRecoveryMode) {
    return (
      <LoginPage
        defaultEmail={activeAuth?.email ?? ''}
        initialMode={passwordRecoveryMode ? 'recovery' : 'signin'}
        initialError={oauthBannerError}
        onPasswordUpdated={() => setPasswordRecoveryMode(false)}
      />
    );
  }

  if (!workspaceReady) {
    return (
      <div className="min-h-[100dvh] w-full bg-[#0a0b0f] text-gray-200 flex flex-col items-center justify-center gap-3 font-mono px-4">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#8b5cf6] to-[#6d28d9] flex items-center justify-center shadow-lg">
          <GraduationCap className="w-6 h-6 text-white animate-pulse" />
        </div>
        <p className="text-xs text-purple-300 text-center">Loading your personalized learning workspace...</p>
      </div>
    );
  }

  const isNewChatDashboard =
    activeSection === 'chat' &&
    activeMessages.length === 0 &&
    !pendingUserMessage &&
    !optimisticAssistantMessage &&
    !isStreaming;

  const renderComposer = (variant: 'docked' | 'hero') => (
    <Composer
      variant={variant}
      disabled={isStreaming}
      fontSize={appearance.fontSize}
      placeholder={
        variant === 'hero' ? 'Ask anything about your studies...' : 'Ask anything...'
      }
      voiceState={voice.voiceState}
      interimTranscript={voice.interimTranscript}
      finalTranscript={voice.finalTranscript}
      voiceError={voice.voiceError}
      audioMetricsRef={voice.audioMetricsRef}
      onStartVoice={voice.startListening}
      onStopVoice={voice.stopListening}
      onCancelVoice={voice.cancelListening}
      onMarkVoiceSent={voice.markTranscriptSent}
      onDismissVoiceError={voice.clearVoiceError}
      onSendMessage={(text, atts) => void handleSendMessage(text, atts)}
      onStopStreaming={handleStopStreaming}
    />
  );

  return (
    <div
      style={viewportHeightPx ? { height: `${viewportHeightPx}px` } : undefined}
      className="app-font-root dark:bg-[#0a0b0f] bg-slate-100 dark:text-gray-200 text-slate-900 antialiased overflow-hidden h-[100dvh] w-full max-w-full flex flex-col"
    >
      <div className="flex-1 flex overflow-hidden w-full h-full relative">
        <Sidebar
          chats={chats}
          activeChatId={activeChat?.id ?? ''}
          activeSection={activeSection}
          profile={profile}
          focusMode={focusMode}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          onSelectSection={(sec) => setActiveSection(sec)}
          onSelectChat={(id) => {
            setActiveChatId(id);
            setActiveSection('chat');
          }}
          onNewChat={() => void handleNewChat()}
          onOpenSettings={() => setSettingsOpen(true)}
          onSignOut={() => void handleSignOut()}
        />

        <main className="flex-1 flex flex-col h-full relative overflow-hidden dark:bg-[#10111a] bg-slate-50">
          <ChatHeader
            subject={activeChat?.subject ?? 'Computer Networks'}
            activeSection={activeSection}
            focusMode={focusMode}
            customizeOpen={customizeOpen}
            isListeningVoice={
              voice.voiceState === 'listening' || voice.voiceState === 'processing'
            }
            persona={profile.persona}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
            onToggleFocusMode={() => setFocusMode((f) => !f)}
            onToggleCustomize={() => setCustomizeOpen((o) => !o)}
            onToggleVoice={handleHeaderToggleVoice}
            onGenerateQuiz={() => void handleGenerateQuiz()}
            onExportMarkdown={handleExportMarkdown}
            onClearChat={() => {
              if (!activeChat) return;
              setPendingUserMessage(null);
              setOptimisticAssistantMessage(null);
              void clearTutorConversationMessages(activeAuth.provider, activeAuth.uid, activeChat.id);
              void updateTutorConversationMeta(
                activeAuth.provider,
                activeChat.id,
                { lastMessagePreview: '' },
                activeAuth.uid
              );
            }}
            onChangePersona={(persona) => {
              setProfile((p) => ({ ...p, persona }));
              persistPreferences(appearance, persona, plugins);
            }}
          />

          {localErrorBanner && (
            <div className="px-2.5 sm:px-6 lg:px-10 pt-3 shrink-0 dark:bg-[#10111a] bg-slate-50 z-20">
              <div
                role="alert"
                className="max-w-2xl mx-auto p-3 rounded-xl bg-rose-950/85 border border-rose-500/40 text-rose-200 text-xs flex items-center justify-between gap-3 shadow-lg"
              >
                <span className="min-w-0 break-words">{localErrorBanner}</span>
                <div className="flex items-center gap-2 shrink-0">
                  {lastFailedTurnRef.current && (
                    <button
                      type="button"
                      onClick={() => void handleRetryLast()}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-white font-semibold"
                    >
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLocalErrorBanner(null)}
                    className="text-rose-300 hover:text-white"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Chat / Workspace Canvas with full-viewport wallpaper layer */}
          <div
            className={`${
              !hasCustomWallpaper ? wallpaperClass : 'dark:bg-[#0b0c12] bg-slate-100'
            } flex-1 flex flex-col relative overflow-hidden transition-all duration-300`}
          >
            {hasCustomWallpaper && (
              <>
                <img
                  data-testid="custom-wallpaper-image"
                  src={resolvedWallpaperUrl}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  onError={() => {
                    if (wallpaperRetryCount < 1 && appearance.customWallpaperUrl) {
                      invalidateStorageUrlCache(appearance.customWallpaperUrl);
                      setWallpaperRetryCount((c) => c + 1);
                    }
                  }}
                  className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover object-center"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 dark:bg-gradient-to-b dark:from-[#08090e]/15 dark:via-[#08090e]/10 dark:to-[#08090e]/30 bg-gradient-to-b from-white/15 via-white/10 to-slate-900/20"
                />
              </>
            )}

            <div className="relative z-10 flex-1 overflow-y-auto overflow-x-hidden px-2.5 sm:px-6 lg:px-10 py-3.5 sm:py-6">
              <CustomizePanel
                open={customizeOpen}
                settings={appearance}
                resolvedWallpaperUrl={resolvedWallpaperUrl}
                onUpdate={updateAppearance}
                onClose={() => setCustomizeOpen(false)}
              />

              {isNewChatDashboard ? (
                <NewChatDashboard
                  studentName={profile.name}
                  subject={activeChat?.subject ?? profile.subjects[0] ?? 'General Studies'}
                  fontSize={appearance.fontSize}
                  hasCustomWallpaper={hasCustomWallpaper}
                  heroComposer={renderComposer('hero')}
                  onOpenStudyPlanner={() => setActiveSection('planner')}
                  onOpenExamPrep={() => setActiveSection('exams')}
                  onExplainTopic={() =>
                    void handleSendMessage(
                      buildExplainTopicStarterPrompt(
                        activeChat?.subject ?? profile.subjects[0] ?? 'General Studies'
                      ),
                      []
                    )
                  }
                />
              ) : activeSection === 'chat' && activeChat ? (
              <ChatViewport
                session={activeChat}
                messages={activeMessages}
                appearance={appearance}
                isStreaming={isStreaming}
                streamingText={streamingText}
                streamingExpectingImages={streamingExpectingImages}
                pendingUserMessage={pendingUserMessage}
                optimisticAssistantMessage={optimisticAssistantMessage}
                onQuickPrompt={(prompt) => void handleSendMessage(prompt, [])}
                onSaveArtifact={(title, content, subject) => {
                  void createTutorArtifact(activeAuth.provider, activeAuth.uid, {
                    title,
                    kind: 'study-plan',
                    subject,
                    content,
                  });
                }}
                onSaveCode={(filename, language, code, subject) => {
                  void createTutorCodeSnippet(activeAuth.provider, activeAuth.uid, {
                    filename,
                    language,
                    subject,
                    description: `Saved from ${activeChat.title}`,
                    code,
                  });
                }}
                onRetryLast={() => void handleRetryLast()}
                onBranchMessage={(msg) => void handleBranchMessageInNewChat(msg)}
                onReportMessage={handleOpenReportMessage}
                onNotify={(title, body) => showToast(title, body, 'info')}
              />
            ) : activeSection === 'planner' ||
              activeSection === 'exams' ||
              activeSection === 'progress' ? (
              <React.Suspense
                fallback={
                  <div className="w-full max-w-4xl mx-auto p-6 rounded-2xl dark:bg-[#141520]/90 bg-white/95 border dark:border-[#26283d] border-slate-200 text-center text-xs dark:text-purple-300 text-purple-700">
                    Loading workspace...
                  </div>
                }
              >
                <AgentViews
                  section={activeSection}
                  theme={appearance.theme}
                  profile={profile}
                  learningProfile={learningProfile}
                  studyPlans={studyPlans}
                  assessments={assessments}
                  examAttempts={examAttempts}
                  progress={progress}
                  onBackToChat={() => setActiveSection('chat')}
                  onSaveStudyPlan={async (plan, existingId) => {
                    await saveTutorStudyPlan(activeAuth.provider, activeAuth.uid, plan, existingId);
                  }}
                  onSaveAssessment={async (data) => {
                    await saveTutorAssessment(activeAuth.provider, activeAuth.uid, data);
                  }}
                  onSaveExamAttempt={async (data) => {
                    await saveTutorExamAttempt(activeAuth.provider, activeAuth.uid, data);
                  }}
                  onSaveProgress={async (prog) => {
                    await saveTutorProgress(activeAuth.provider, activeAuth.uid, prog);
                  }}
                  onSaveLearningProfile={async (lp) => {
                    setLearningProfile(lp);
                    await saveTutorLearningProfile(activeAuth.provider, activeAuth.uid, lp);
                  }}
                  onSaveArtifact={async (art) => {
                    await createTutorArtifact(activeAuth.provider, activeAuth.uid, art);
                  }}
                  onStartTopicChat={(subject, prompt) => void handleStartTopicChat(subject, prompt)}
                />
              </React.Suspense>
            ) : (
              <React.Suspense
                fallback={
                  <div className="w-full max-w-4xl mx-auto p-6 rounded-2xl dark:bg-[#141520]/90 bg-white/95 border dark:border-[#26283d] border-slate-200 text-center text-xs dark:text-purple-300 text-purple-700">
                    Loading workspace...
                  </div>
                }
              >
                <WorkspaceViews
                  section={activeSection === 'chat' ? 'search' : activeSection}
                  chats={chats}
                  projects={projects}
                  artifacts={artifacts}
                  codeSnippets={codeSnippets}
                  plugins={plugins}
                  onBackToChat={() => setActiveSection('chat')}
                  onSelectChat={(id) => {
                    setActiveChatId(id);
                    setActiveSection('chat');
                  }}
                  onRenameChat={async (id, newTitle) => {
                    pendingGeneratedTitlesRef.current.delete(id);
                    setChats((prev) =>
                      prev.map((c) => (c.id === id ? { ...c, title: newTitle } : c))
                    );
                    await updateTutorConversationMeta(
                      activeAuth.provider,
                      id,
                      { title: newTitle },
                      activeAuth.uid
                    );
                  }}
                  onDeleteChat={handleDeleteChat}
                  onDeleteAllChats={handleDeleteAllChats}
                  onCreateProject={(proj) => {
                    void createTutorProject(activeAuth.provider, activeAuth.uid, proj);
                  }}
                  onStartProjectChat={(proj) => {
                    void handleNewChat(proj.name, proj.id);
                  }}
                  onExplainCodeInChat={(snip) => {
                    void handleStartTopicChat(
                      snip.subject || 'Programming',
                      `Walk me through \`${snip.filename}\` step-by-step and point out any subtle edge cases:\n\n\`\`\`${snip.language}\n${snip.code}\n\`\`\``
                    );
                  }}
                  onTogglePlugin={(id) => {
                    setPlugins((prev) => {
                      const next = prev.map((p) =>
                        p.id === id ? { ...p, enabled: !p.enabled } : p
                      );
                      persistPreferences(appearance, profile.persona, next);
                      return next;
                    });
                  }}
                />
              </React.Suspense>
            )}
            </div>
          </div>

          {activeSection === 'chat' && !isNewChatDashboard && renderComposer('docked')}
        </main>
      </div>

      {settingsOpen && (
        <React.Suspense fallback={null}>
          <UserSettingsModal
            open={settingsOpen}
            profile={profile}
            userEmail={activeAuth.email || profile.email}
            onClose={() => setSettingsOpen(false)}
            onSaveProfile={async (partial) => {
              const nextProfile = { ...profile, ...partial };
              setProfile(nextProfile);
              await saveTutorProfile(activeAuth.provider, activeAuth.uid, partial);
              if (partial.persona) {
                persistPreferences(appearance, partial.persona, plugins);
              }
            }}
            onSignOut={() => void handleSignOut()}
          />
        </React.Suspense>
      )}

      <FeedbackModal
        open={Boolean(feedbackTarget)}
        message={feedbackTarget}
        submitting={feedbackSubmitting}
        serverError={feedbackError}
        onClose={() => {
          if (!feedbackSubmitting) {
            setFeedbackTarget(null);
            setFeedbackError(null);
          }
        }}
        onSubmit={handleSubmitFeedback}
      />

      <FeedbackToast notice={toastNotice} onDismiss={dismissToast} />
    </div>
  );
}
