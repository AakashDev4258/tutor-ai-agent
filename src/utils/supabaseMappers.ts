import {
  AppearanceSettings,
  AssessmentRecord,
  ChatAttachment,
  ChatMessage,
  ChatSession,
  CodeSnippet,
  DiagramSpec,
  ExamAttemptRecord,
  LearningProfile,
  ProgressRecord,
  ReferenceImageItem,
  StudentProfile,
  StudyArtifact,
  StudyBlock,
  StudyPlanRecord,
  StudyProject,
  StudyTask,
  TutorIntentType,
  TutorPlugin,
} from '../types/tutor';
import { normalizeFontSize } from './appearanceScale';

export function formatTimestampLabel(iso?: string | null, nowMs = Date.now()): string {
  if (!iso) return 'now';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'now';
  if (Math.abs(nowMs - parsed.getTime()) < 60_000) return 'now';
  return parsed.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function formatRelativeTime(
  iso?: string | null,
  nowMs = Date.now()
): { ms: number; label: string } {
  const parsedMs = iso ? new Date(iso).getTime() : NaN;
  const ms = Number.isFinite(parsedMs) ? parsedMs : nowMs;
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) return { ms, label: 'now' };
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return { ms, label: `${diffMin}m` };
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return { ms, label: `${diffHr}h` };
  const diffDay = Math.floor(diffHr / 24);
  return { ms, label: `${diffDay}d` };
}

export function mapProfileAndPrefsFromRows(
  profileRow: Record<string, unknown> | null,
  prefsRow: Record<string, unknown> | null,
  authFallback: { uid: string; email?: string | null; fullName?: string | null; avatarUrl?: string | null },
  defaultAppearance: AppearanceSettings,
  defaultPlugins: TutorPlugin[]
): {
  profile: StudentProfile;
  preferences: AppearanceSettings & {
    persona: StudentProfile['persona'];
    activePlugins: string[];
  };
  learningProfile: LearningProfile;
} {
  const lpRaw =
    profileRow && typeof profileRow.learning_preferences === 'object' && profileRow.learning_preferences !== null
      ? (profileRow.learning_preferences as Record<string, unknown>)
      : {};

  const nestedLp =
    typeof lpRaw.learningProfile === 'object' && lpRaw.learningProfile !== null
      ? (lpRaw.learningProfile as Record<string, unknown>)
      : {};

  const defaultPluginIds = defaultPlugins.filter((p) => p.enabled).map((p) => p.id);

  const persona = (prefsRow?.persona || lpRaw.persona || 'Adaptive Tutor') as StudentProfile['persona'];
  const educationLevel = String(profileRow?.education_level || 'University');

  const preferences: AppearanceSettings & {
    persona: StudentProfile['persona'];
    activePlugins: string[];
  } = {
    wallpaper: (prefsRow?.chat_wallpaper as AppearanceSettings['wallpaper']) ?? defaultAppearance.wallpaper,
    customWallpaperUrl:
      typeof prefsRow?.custom_wallpaper_url === 'string' && prefsRow.custom_wallpaper_url
        ? prefsRow.custom_wallpaper_url
        : undefined,
    fontFamily: (prefsRow?.font_family as AppearanceSettings['fontFamily']) ?? defaultAppearance.fontFamily,
    fontSize: normalizeFontSize(prefsRow?.font_size, defaultAppearance.fontSize),
    theme: (prefsRow?.theme as AppearanceSettings['theme']) ?? defaultAppearance.theme,
    accent: (prefsRow?.accent_color as AppearanceSettings['accent']) ?? defaultAppearance.accent,
    bubbleStyle: (prefsRow?.chat_bubble_style as AppearanceSettings['bubbleStyle']) ?? defaultAppearance.bubbleStyle,
    persona,
    activePlugins: Array.isArray(prefsRow?.active_plugins)
      ? prefsRow.active_plugins.map(String)
      : defaultPluginIds,
  };

  const createdIso = typeof profileRow?.created_at === 'string' ? profileRow.created_at : '';
  const createdDate = createdIso ? new Date(createdIso) : null;

  const profile: StudentProfile = {
    uid: authFallback.uid,
    name: String(profileRow?.full_name || authFallback.fullName || 'Student'),
    email: String(profileRow?.email || authFallback.email || ''),
    profilePictureUrl: String(profileRow?.avatar_url || authFallback.avatarUrl || ''),
    educationLevel,
    subjects: Array.isArray(lpRaw.subjects)
      ? lpRaw.subjects.map(String)
      : ['Computer Networks', 'Calculus III'],
    learningGoals:
      typeof lpRaw.learningGoals === 'string'
        ? lpRaw.learningGoals
        : 'Build mastery through structured study plans and active recall.',
    preferredStyle:
      typeof lpRaw.preferredStyle === 'string' ? lpRaw.preferredStyle : 'Step-by-step & clear',
    preferredLanguage: String(profileRow?.preferred_language || 'English'),
    tier: typeof lpRaw.tier === 'string' ? lpRaw.tier : 'Free',
    persona,
    dailyGoalMinutes: Number(lpRaw.dailyGoalMinutes ?? 120),
    createdAtLabel:
      createdDate && !Number.isNaN(createdDate.getTime())
        ? createdDate.toLocaleDateString()
        : undefined,
  };

  const learningProfile: LearningProfile = {
    educationLevel: String(nestedLp.educationLevel || educationLevel),
    strengths: Array.isArray(nestedLp.strengths) ? nestedLp.strengths.map(String) : [],
    weaknesses: Array.isArray(nestedLp.weaknesses) ? nestedLp.weaknesses.map(String) : [],
    recommendedFocus:
      typeof nestedLp.recommendedFocus === 'string'
        ? nestedLp.recommendedFocus
        : 'Complete a diagnostic assessment or start chatting to build your profile.',
  };

  return { profile, preferences, learningProfile };
}

export function mapConversationRow(row: Record<string, unknown>, nowMs = Date.now()): ChatSession {
  const rel = formatRelativeTime(
    typeof row.updated_at === 'string' ? row.updated_at : undefined,
    nowMs
  );
  return {
    id: String(row.id ?? ''),
    title: String(row.title || 'New Chat'),
    subject: String(row.subject ?? 'General Studies'),
    timeAgo: rel.label,
    updatedAt: rel.ms,
    pinned: Boolean(row.pinned),
    projectId: typeof row.project_id === 'string' && row.project_id ? row.project_id : undefined,
    lastMessagePreview:
      typeof row.last_message_preview === 'string' ? row.last_message_preview : undefined,
  };
}

export function mapMessageRow(row: Record<string, unknown>): ChatMessage {
  let embeddedReferenceImages: ReferenceImageItem[] | undefined;
  let embeddedDiagrams: DiagramSpec[] | undefined;
  let embeddedIntent: TutorIntentType | undefined;

  const rawAttachments: ChatAttachment[] = [];
  if (Array.isArray(row.attachments)) {
    for (const rawEntry of row.attachments as Array<Record<string, unknown>>) {
      if (!rawEntry || typeof rawEntry !== 'object') continue;
      if (rawEntry.__tutorVisuals === true) {
        if (Array.isArray(rawEntry.referenceImages) && rawEntry.referenceImages.length > 0) {
          embeddedReferenceImages = rawEntry.referenceImages as ReferenceImageItem[];
        }
        if (Array.isArray(rawEntry.diagrams) && rawEntry.diagrams.length > 0) {
          embeddedDiagrams = rawEntry.diagrams as DiagramSpec[];
        }
        if (typeof rawEntry.intent === 'string' && rawEntry.intent) {
          embeddedIntent = rawEntry.intent as TutorIntentType;
        }
        continue;
      }

      const storageUrl = typeof rawEntry.storageUrl === 'string' ? rawEntry.storageUrl : undefined;
      const storageRef =
        typeof rawEntry.storageRef === 'string'
          ? rawEntry.storageRef
          : storageUrl?.startsWith('sb://')
            ? storageUrl
            : undefined;

      rawAttachments.push({
        id: String(rawEntry.id ?? ''),
        name: String(rawEntry.name ?? 'attachment'),
        mimeType: String(rawEntry.mimeType ?? 'application/octet-stream'),
        kind: (rawEntry.kind === 'image' || rawEntry.kind === 'pdf'
          ? rawEntry.kind
          : 'document') as ChatAttachment['kind'],
        storageUrl,
        storageRef,
      });
    }
  }

  const colReferenceImages =
    Array.isArray(row.reference_images) && row.reference_images.length > 0
      ? (row.reference_images as ReferenceImageItem[])
      : undefined;
  const colDiagrams =
    Array.isArray(row.diagrams) && row.diagrams.length > 0
      ? (row.diagrams as DiagramSpec[])
      : undefined;
  const colIntent =
    typeof row.intent === 'string' && row.intent
      ? (row.intent as TutorIntentType)
      : undefined;

  return {
    id: String(row.id ?? ''),
    conversationId: String(row.conversation_id ?? ''),
    role: row.role === 'assistant' ? 'assistant' : 'user',
    content: String(row.content ?? ''),
    timestamp: formatTimestampLabel(typeof row.created_at === 'string' ? row.created_at : undefined),
    attachments: rawAttachments.length > 0 ? rawAttachments : undefined,
    referenceImages: colReferenceImages ?? embeddedReferenceImages,
    diagrams: colDiagrams ?? embeddedDiagrams,
    intent: colIntent ?? embeddedIntent,
    studyBlocks: Array.isArray(row.study_blocks) ? (row.study_blocks as StudyBlock[]) : undefined,
    followUpPrompt: typeof row.follow_up_prompt === 'string' ? row.follow_up_prompt : undefined,
    quiz: (row.quiz as ChatMessage['quiz']) ?? undefined,
    agentName: typeof row.agent_name === 'string' ? row.agent_name : undefined,
  };
}

export function mapStudyPlanRow(row: Record<string, unknown>): StudyPlanRecord {
  return {
    id: String(row.id ?? ''),
    subjects: Array.isArray(row.subjects) ? row.subjects.map(String) : [],
    examinationDate: String(row.examination_date ?? ''),
    dailyMinutes: Number(row.daily_minutes ?? 90),
    tasks: Array.isArray(row.tasks) ? (row.tasks as StudyTask[]) : [],
    scheduleSummary: String(row.schedule_summary ?? ''),
  };
}

export function mapAssessmentRow(row: Record<string, unknown>): AssessmentRecord {
  const createdIso = typeof row.created_at === 'string' ? row.created_at : '';
  const createdDate = createdIso ? new Date(createdIso) : null;
  return {
    id: String(row.id ?? ''),
    subject: String(row.subject ?? ''),
    score: Number(row.score ?? 0),
    strengths: Array.isArray(row.strengths) ? row.strengths.map(String) : [],
    weaknesses: Array.isArray(row.weaknesses) ? row.weaknesses.map(String) : [],
    summary: String(row.summary ?? ''),
    createdAtLabel:
      createdDate && !Number.isNaN(createdDate.getTime())
        ? createdDate.toLocaleDateString()
        : 'Today',
  };
}

export function mapExamAttemptRow(row: Record<string, unknown>): ExamAttemptRecord {
  const createdIso = typeof row.created_at === 'string' ? row.created_at : '';
  const createdDate = createdIso ? new Date(createdIso) : null;
  return {
    id: String(row.id ?? ''),
    subject: String(row.subject ?? ''),
    topic: String(row.topic ?? ''),
    mode: row.mode === 'mock-exam' ? 'mock-exam' : 'quiz',
    durationMinutes: Number(row.duration_minutes ?? 10),
    score: Number(row.score ?? 0),
    totalPoints: Number(row.total_points ?? 100),
    weakTopics: Array.isArray(row.weak_topics) ? row.weak_topics.map(String) : [],
    feedback: String(row.feedback ?? ''),
    createdAtLabel:
      createdDate && !Number.isNaN(createdDate.getTime())
        ? createdDate.toLocaleDateString()
        : 'Today',
  };
}

export function mapProgressRow(row: Record<string, unknown> | null): ProgressRecord {
  if (!row) {
    return {
      totalStudySessions: 0,
      completedTopics: [],
      subjectPerformance: {},
      learningStreakDays: 1,
      weakTopics: [],
      historyPoints: [],
      recommendations: [],
      plannerNotification: '',
    };
  }
  return {
    totalStudySessions: Number(row.study_sessions ?? 0),
    completedTopics: Array.isArray(row.completed_topics) ? row.completed_topics.map(String) : [],
    subjectPerformance:
      row.performance && typeof row.performance === 'object'
        ? (row.performance as Record<string, number>)
        : {},
    learningStreakDays: Number(row.learning_streak_days ?? 1),
    weakTopics: Array.isArray(row.weak_topics) ? row.weak_topics.map(String) : [],
    historyPoints: Array.isArray(row.history_points)
      ? (row.history_points as Array<{ label: string; score: number }>)
      : [],
    recommendations: Array.isArray(row.recommendations) ? row.recommendations.map(String) : [],
    plannerNotification: String(row.planner_notification ?? ''),
  };
}

export function mapProjectRow(row: Record<string, unknown>, nowMs = Date.now()): StudyProject {
  const rel = formatRelativeTime(
    typeof row.updated_at === 'string' ? row.updated_at : undefined,
    nowMs
  );
  return {
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    courseCode: String(row.course_code ?? 'STUDY'),
    description: String(row.description ?? ''),
    syllabusNotes: String(row.syllabus_notes ?? ''),
    sessionCount: Number(row.session_count ?? 0),
    lastStudied: rel.label,
  };
}

export function mapArtifactRow(row: Record<string, unknown>): StudyArtifact {
  return {
    id: String(row.id ?? ''),
    title: String(row.title ?? ''),
    kind: (row.kind as StudyArtifact['kind']) ?? 'study-plan',
    subject: String(row.subject ?? ''),
    createdAt: formatTimestampLabel(typeof row.created_at === 'string' ? row.created_at : undefined),
    content: String(row.content ?? ''),
    cards: Array.isArray(row.cards) ? (row.cards as Array<{ front: string; back: string }>) : undefined,
  };
}

export function mapCodeSnippetRow(row: Record<string, unknown>): CodeSnippet {
  return {
    id: String(row.id ?? ''),
    filename: String(row.filename ?? ''),
    language: String(row.language ?? 'text'),
    subject: String(row.subject ?? ''),
    description: String(row.description ?? ''),
    code: String(row.code ?? ''),
  };
}
