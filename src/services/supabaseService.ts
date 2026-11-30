import type { User } from '@supabase/supabase-js';
import { requireSupabaseClient } from '../lib/supabase';
import {
  AppearanceSettings,
  AssessmentRecord,
  ChatMessage,
  ChatSession,
  CodeSnippet,
  ExamAttemptRecord,
  LearningProfile,
  ProgressRecord,
  StudentProfile,
  StudyArtifact,
  StudyPlanRecord,
  StudyProject,
  TutorPlugin,
} from '../types/tutor';
import {
  mapArtifactRow,
  mapAssessmentRow,
  mapCodeSnippetRow,
  mapConversationRow,
  mapExamAttemptRow,
  mapMessageRow,
  mapProfileAndPrefsFromRows,
  mapProgressRow,
  mapProjectRow,
  mapStudyPlanRow,
} from '../utils/supabaseMappers';

function safeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

// Lightweight local refresh emitter so writes update UI immediately even if Realtime is disabled
const refreshListeners = new Map<string, Set<() => void>>();

function subscribeLocalRefresh(key: string, fn: () => void): () => void {
  let set = refreshListeners.get(key);
  if (!set) {
    set = new Set();
    refreshListeners.set(key, set);
  }
  set.add(fn);
  return () => {
    set?.delete(fn);
  };
}

function notifyLocalRefresh(key: string): void {
  const set = refreshListeners.get(key);
  if (!set) return;
  set.forEach((fn) => fn());
}

function createRealtimeTableSubscription<T>(params: {
  channelName: string;
  table: string;
  refreshKey: string;
  filterColumn: string;
  filterValue: string;
  fetchRows: () => Promise<T>;
  onData: (data: T) => void;
}): () => void {
  const supabase = requireSupabaseClient();
  let active = true;

  const load = async () => {
    try {
      const data = await params.fetchRows();
      if (active) params.onData(data);
    } catch (err) {
      console.error(`Supabase load failed (${params.table}):`, err);
    }
  };

  void load();

  const unsubLocal = subscribeLocalRefresh(params.refreshKey, () => {
    void load();
  });

  const channel = supabase
    .channel(`${params.channelName}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: params.table,
        filter: `${params.filterColumn}=eq.${params.filterValue}`,
      },
      () => {
        void load();
      }
    )
    .subscribe();

  return () => {
    active = false;
    unsubLocal();
    void supabase.removeChannel(channel);
  };
}

export async function ensureStudentDocuments(
  user: User,
  defaultAppearance: AppearanceSettings,
  defaultPlugins: TutorPlugin[]
): Promise<{
  profile: StudentProfile;
  preferences: AppearanceSettings & {
    persona: StudentProfile['persona'];
    activePlugins: string[];
  };
  learningProfile: LearningProfile;
}> {
  const supabase = requireSupabaseClient();
  const uid = user.id;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const displayName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    user.email?.split('@')[0] ||
    'Student';
  const avatarFallback =
    typeof meta.avatar_url === 'string' ? meta.avatar_url.slice(0, 2048) : '';

  const [
    { data: existingProfile, error: profErr },
    { data: existingPrefs, error: prefsErr },
    { data: existingProg, error: progErr },
  ] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', uid).maybeSingle(),
    supabase.from('user_preferences').select('*').eq('user_id', uid).maybeSingle(),
    supabase
      .from('student_progress')
      .select('id')
      .eq('user_id', uid)
      .eq('subject', 'Overall')
      .maybeSingle(),
  ]);
  if (profErr) throw new Error(profErr.message);
  if (prefsErr) throw new Error(prefsErr.message);
  if (progErr) throw new Error(progErr.message);

  let profileRow = existingProfile as Record<string, unknown> | null;

  if (!profileRow) {
    const { data: insertedProfile, error: insertProfErr } = await supabase
      .from('profiles')
      .upsert(
        {
          id: uid,
          full_name: displayName.slice(0, 100),
          email: (user.email || '').slice(0, 254),
          avatar_url: avatarFallback,
          education_level: 'University',
          preferred_language: 'English',
        },
        { onConflict: 'id' }
      )
      .select('*')
      .single();
    if (insertProfErr) throw new Error(insertProfErr.message);
    profileRow = insertedProfile as Record<string, unknown>;
  } else {
    const patch: Record<string, unknown> = {};
    const currentAvatar = typeof profileRow.avatar_url === 'string' ? profileRow.avatar_url.trim() : '';
    const currentName = typeof profileRow.full_name === 'string' ? profileRow.full_name.trim() : '';
    const currentEmail = typeof profileRow.email === 'string' ? profileRow.email.trim() : '';

    if (!currentAvatar && avatarFallback) {
      patch.avatar_url = avatarFallback;
    }
    if ((!currentName || currentName === 'Student') && displayName && displayName !== 'Student') {
      patch.full_name = displayName.slice(0, 100);
    }
    if (!currentEmail && user.email) {
      patch.email = user.email.slice(0, 254);
    }

    if (Object.keys(patch).length > 0) {
      const { data: updatedProfile, error: updateProfErr } = await supabase
        .from('profiles')
        .update(patch)
        .eq('id', uid)
        .select('*')
        .single();
      if (!updateProfErr && updatedProfile) {
        profileRow = updatedProfile as Record<string, unknown>;
      }
    }
  }

  let prefsRow = existingPrefs as Record<string, unknown> | null;

  if (!prefsRow) {
    const defaultPluginIds = defaultPlugins.filter((p) => p.enabled).map((p) => p.id);
    const { data: insertedPrefs, error: insertPrefsErr } = await supabase
      .from('user_preferences')
      .upsert(
        {
          user_id: uid,
          font_family: defaultAppearance.fontFamily,
          font_size: defaultAppearance.fontSize,
          theme: defaultAppearance.theme,
          accent_color: defaultAppearance.accent,
          chat_wallpaper: defaultAppearance.wallpaper,
          custom_wallpaper_url: defaultAppearance.customWallpaperUrl || null,
          chat_bubble_style: defaultAppearance.bubbleStyle,
          persona: 'Adaptive Tutor',
          active_plugins: defaultPluginIds,
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();
    if (insertPrefsErr) throw new Error(insertPrefsErr.message);
    prefsRow = insertedPrefs as Record<string, unknown>;
  }

  if (!existingProg) {
    const { error: insertProgErr } = await supabase.from('student_progress').upsert(
      {
        user_id: uid,
        subject: 'Overall',
        completed_topics: [],
        performance: {},
        study_sessions: 0,
        learning_streak_days: 1,
        weak_topics: [],
        history_points: [],
        recommendations: [],
        planner_notification: '',
      },
      { onConflict: 'user_id,subject' }
    );
    if (insertProgErr) throw new Error(insertProgErr.message);
  }

  return mapProfileAndPrefsFromRows(
    profileRow,
    prefsRow,
    {
      uid,
      email: user.email,
      fullName: displayName,
      avatarUrl: avatarFallback,
    },
    defaultAppearance,
    defaultPlugins
  );
}

export async function saveStudentProfile(
  uid: string,
  partial: Partial<StudentProfile>
): Promise<void> {
  const supabase = requireSupabaseClient();
  const { data: current } = await supabase
    .from('profiles')
    .select('learning_preferences')
    .eq('id', uid)
    .maybeSingle();

  const existingLp =
    current && typeof current.learning_preferences === 'object' && current.learning_preferences !== null
      ? { ...(current.learning_preferences as Record<string, unknown>) }
      : {};

  if (Array.isArray(partial.subjects)) {
    existingLp.subjects = partial.subjects.slice(0, 25);
  }
  if (typeof partial.learningGoals === 'string') {
    existingLp.learningGoals = partial.learningGoals.slice(0, 1000);
  }
  if (typeof partial.preferredStyle === 'string') {
    existingLp.preferredStyle = partial.preferredStyle.slice(0, 80);
  }
  if (typeof partial.tier === 'string') {
    existingLp.tier = partial.tier.slice(0, 40);
  }
  if (typeof partial.persona === 'string') {
    existingLp.persona = partial.persona;
  }
  if (typeof partial.dailyGoalMinutes === 'number') {
    existingLp.dailyGoalMinutes = Math.max(10, Math.min(720, Math.round(partial.dailyGoalMinutes)));
  }

  const updatePayload: Record<string, unknown> = {
    learning_preferences: existingLp,
  };
  if (typeof partial.name === 'string') updatePayload.full_name = partial.name.slice(0, 100);
  if (typeof partial.profilePictureUrl === 'string') {
    updatePayload.avatar_url = partial.profilePictureUrl.slice(0, 2048);
  }
  if (typeof partial.educationLevel === 'string') {
    updatePayload.education_level = partial.educationLevel.slice(0, 80);
  }
  if (typeof partial.preferredLanguage === 'string') {
    updatePayload.preferred_language = partial.preferredLanguage.slice(0, 60);
  }

  const { error } = await supabase.from('profiles').update(updatePayload).eq('id', uid);
  if (error) throw new Error(error.message);
}

export async function saveUserPreferences(
  uid: string,
  appearance: AppearanceSettings,
  persona: StudentProfile['persona'],
  activePlugins: string[]
): Promise<void> {
  const supabase = requireSupabaseClient();
  const payload = {
    user_id: uid,
    font_family: appearance.fontFamily,
    font_size: appearance.fontSize,
    theme: appearance.theme,
    accent_color: appearance.accent,
    chat_wallpaper: appearance.wallpaper,
    custom_wallpaper_url:
      appearance.customWallpaperUrl && appearance.customWallpaperUrl.length <= 2048
        ? appearance.customWallpaperUrl
        : null,
    chat_bubble_style: appearance.bubbleStyle,
    persona,
    active_plugins: activePlugins.slice(0, 10),
  };

  const { error } = await supabase
    .from('user_preferences')
    .upsert(payload, { onConflict: 'user_id' });
  if (error) throw new Error(error.message);
}

export async function saveLearningProfile(
  uid: string,
  lp: LearningProfile
): Promise<void> {
  const supabase = requireSupabaseClient();
  const { data: current } = await supabase
    .from('profiles')
    .select('learning_preferences')
    .eq('id', uid)
    .maybeSingle();

  const existingLp =
    current && typeof current.learning_preferences === 'object' && current.learning_preferences !== null
      ? { ...(current.learning_preferences as Record<string, unknown>) }
      : {};

  existingLp.learningProfile = {
    educationLevel: lp.educationLevel.slice(0, 80),
    strengths: lp.strengths.slice(0, 30),
    weaknesses: lp.weaknesses.slice(0, 30),
    recommendedFocus: lp.recommendedFocus.slice(0, 1500),
  };

  const { error } = await supabase
    .from('profiles')
    .update({
      education_level: lp.educationLevel.slice(0, 80),
      learning_preferences: existingLp,
    })
    .eq('id', uid);
  if (error) throw new Error(error.message);
}

// Conversations
export function subscribeConversations(
  uid: string,
  onData: (items: ChatSession[]) => void
): () => void {
  const supabase = requireSupabaseClient();
  return createRealtimeTableSubscription({
    channelName: `conversations_${uid}`,
    table: 'conversations',
    refreshKey: `conversations:${uid}`,
    filterColumn: 'user_id',
    filterValue: uid,
    fetchRows: async () => {
      const { data, error } = await supabase
        .from('conversations')
        .select('*')
        .eq('user_id', uid)
        .order('updated_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => mapConversationRow(row as Record<string, unknown>));
    },
    onData,
  });
}

export async function createConversation(
  uid: string,
  params: { title: string; subject: string; projectId?: string }
): Promise<string> {
  const supabase = requireSupabaseClient();
  const id = safeId('conv');
  const { error } = await supabase.from('conversations').insert({
    id,
    user_id: uid,
    title: params.title.slice(0, 160),
    subject: params.subject.slice(0, 100),
    project_id: params.projectId ? params.projectId.slice(0, 128) : null,
    pinned: false,
    last_message_preview: '',
  });
  if (error) throw new Error(error.message);
  notifyLocalRefresh(`conversations:${uid}`);
  return id;
}

export async function updateConversationMeta(
  conversationId: string,
  partial: { title?: string; subject?: string; lastMessagePreview?: string; pinned?: boolean },
  uid?: string,
  options?: { preserveTimestamp?: boolean }
): Promise<void> {
  const supabase = requireSupabaseClient();
  const payload: Record<string, unknown> = {};
  if (!options?.preserveTimestamp) {
    payload.updated_at = new Date().toISOString();
  }
  if (typeof partial.title === 'string') payload.title = partial.title.slice(0, 160);
  if (typeof partial.subject === 'string') payload.subject = partial.subject.slice(0, 100);
  if (typeof partial.lastMessagePreview === 'string') {
    payload.last_message_preview = partial.lastMessagePreview.slice(0, 300);
  }
  if (typeof partial.pinned === 'boolean') payload.pinned = partial.pinned;

  if (Object.keys(payload).length === 0) return;

  let query = supabase.from('conversations').update(payload).eq('id', conversationId);
  if (uid) {
    query = query.eq('user_id', uid);
  }
  const { error } = await query;
  if (error) throw new Error(error.message);
  if (uid) notifyLocalRefresh(`conversations:${uid}`);
}

export async function deleteConversationAndMessages(
  uid: string,
  conversationId: string
): Promise<void> {
  const supabase = requireSupabaseClient();
  const { error } = await supabase
    .from('conversations')
    .delete()
    .eq('id', conversationId)
    .eq('user_id', uid);
  if (error) throw new Error(error.message);
  notifyLocalRefresh(`conversations:${uid}`);
  notifyLocalRefresh(`messages:${conversationId}`);
}

export async function deleteAllConversations(uid: string): Promise<void> {
  const supabase = requireSupabaseClient();
  const { error } = await supabase.from('conversations').delete().eq('user_id', uid);
  if (error) throw new Error(error.message);
  notifyLocalRefresh(`conversations:${uid}`);
}

// Messages
export function subscribeMessages(
  uid: string,
  conversationId: string,
  onData: (items: ChatMessage[]) => void
): () => void {
  const supabase = requireSupabaseClient();
  return createRealtimeTableSubscription({
    channelName: `messages_${conversationId}`,
    table: 'messages',
    refreshKey: `messages:${conversationId}`,
    filterColumn: 'conversation_id',
    filterValue: conversationId,
    fetchRows: async () => {
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('user_id', uid)
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true });
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => mapMessageRow(row as Record<string, unknown>));
    },
    onData,
  });
}

export async function addMessageToSupabase(
  uid: string,
  conversationId: string,
  msg: Omit<ChatMessage, 'id' | 'timestamp' | 'conversationId'>
): Promise<string> {
  const supabase = requireSupabaseClient();
  const id = safeId('msg');

  // Persist canonical sb:// storage reference rather than transient signed/base64 payloads
  const sanitizedAtts: Array<Record<string, unknown>> = (msg.attachments ?? [])
    .slice(0, 10)
    .map((att) => ({
      id: att.id,
      name: att.name.slice(0, 120),
      mimeType: att.mimeType.slice(0, 80),
      kind: att.kind,
      ...(att.storageRef
        ? { storageRef: att.storageRef.slice(0, 2048), storageUrl: att.storageRef.slice(0, 2048) }
        : att.storageUrl
          ? { storageUrl: att.storageUrl.slice(0, 2048) }
          : {}),
    }));

  const hasVisuals =
    Boolean(msg.referenceImages && msg.referenceImages.length > 0) ||
    Boolean(msg.diagrams && msg.diagrams.length > 0) ||
    Boolean(msg.intent);

  if (hasVisuals) {
    sanitizedAtts.push({
      __tutorVisuals: true,
      ...(msg.intent ? { intent: msg.intent } : {}),
      ...(msg.referenceImages && msg.referenceImages.length > 0
        ? {
            referenceImages: msg.referenceImages.slice(0, 4).map((img) => ({
              id: img.id.slice(0, 80),
              url: img.url.slice(0, 1024),
              thumbnailUrl: img.thumbnailUrl.slice(0, 1024),
              title: img.title.slice(0, 160),
              caption: img.caption.slice(0, 260),
              sourceName: img.sourceName.slice(0, 80),
              sourceUrl: img.sourceUrl.slice(0, 1024),
              attribution: img.attribution.slice(0, 140),
              ...(img.license ? { license: img.license.slice(0, 60) } : {}),
              ...(typeof img.width === 'number' ? { width: img.width } : {}),
              ...(typeof img.height === 'number' ? { height: img.height } : {}),
            })),
          }
        : {}),
      ...(msg.diagrams && msg.diagrams.length > 0
        ? { diagrams: msg.diagrams.slice(0, 4) }
        : {}),
    });
  }

  const { error } = await supabase.from('messages').insert({
    id,
    conversation_id: conversationId,
    user_id: uid,
    role: msg.role,
    content: msg.content.slice(0, 50000),
    attachments: sanitizedAtts,
    study_blocks: msg.studyBlocks ?? null,
    follow_up_prompt: msg.followUpPrompt ? msg.followUpPrompt.slice(0, 1000) : null,
    quiz: msg.quiz ?? null,
    agent_name: msg.agentName ? msg.agentName.slice(0, 80) : null,
  });
  if (error) throw new Error(error.message);

  notifyLocalRefresh(`messages:${conversationId}`);
  return id;
}

export async function clearConversationMessages(
  uid: string,
  conversationId: string
): Promise<void> {
  const supabase = requireSupabaseClient();
  const { error } = await supabase
    .from('messages')
    .delete()
    .eq('user_id', uid)
    .eq('conversation_id', conversationId);
  if (error) throw new Error(error.message);
  notifyLocalRefresh(`messages:${conversationId}`);
}

// Projects
export function subscribeProjects(
  uid: string,
  onData: (items: StudyProject[]) => void
): () => void {
  const supabase = requireSupabaseClient();
  return createRealtimeTableSubscription({
    channelName: `study_projects_${uid}`,
    table: 'study_projects',
    refreshKey: `study_projects:${uid}`,
    filterColumn: 'user_id',
    filterValue: uid,
    fetchRows: async () => {
      const { data, error } = await supabase
        .from('study_projects')
        .select('*')
        .eq('user_id', uid)
        .order('updated_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => mapProjectRow(row as Record<string, unknown>));
    },
    onData,
  });
}

export async function createProjectDoc(
  uid: string,
  proj: Omit<StudyProject, 'id' | 'sessionCount' | 'lastStudied'>
): Promise<string> {
  const supabase = requireSupabaseClient();
  const id = safeId('proj');
  const { error } = await supabase.from('study_projects').insert({
    id,
    user_id: uid,
    name: proj.name.slice(0, 120),
    course_code: proj.courseCode.slice(0, 40),
    description: proj.description.slice(0, 600),
    syllabus_notes: proj.syllabusNotes.slice(0, 4000),
    session_count: 0,
  });
  if (error) throw new Error(error.message);
  notifyLocalRefresh(`study_projects:${uid}`);
  return id;
}

// Artifacts
export function subscribeArtifacts(
  uid: string,
  onData: (items: StudyArtifact[]) => void
): () => void {
  const supabase = requireSupabaseClient();
  return createRealtimeTableSubscription({
    channelName: `study_artifacts_${uid}`,
    table: 'study_artifacts',
    refreshKey: `study_artifacts:${uid}`,
    filterColumn: 'user_id',
    filterValue: uid,
    fetchRows: async () => {
      const { data, error } = await supabase
        .from('study_artifacts')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => mapArtifactRow(row as Record<string, unknown>));
    },
    onData,
  });
}

export async function createArtifactDoc(
  uid: string,
  art: Omit<StudyArtifact, 'id' | 'createdAt'>
): Promise<string> {
  const supabase = requireSupabaseClient();
  const id = safeId('art');
  const { error } = await supabase.from('study_artifacts').insert({
    id,
    user_id: uid,
    title: art.title.slice(0, 160),
    kind: art.kind,
    subject: art.subject.slice(0, 100) || 'General Studies',
    content: art.content.slice(0, 30000),
    cards: art.cards && art.cards.length > 0 ? art.cards.slice(0, 50) : null,
  });
  if (error) throw new Error(error.message);
  notifyLocalRefresh(`study_artifacts:${uid}`);
  return id;
}

// Code Snippets
export function subscribeCodeSnippets(
  uid: string,
  onData: (items: CodeSnippet[]) => void
): () => void {
  const supabase = requireSupabaseClient();
  return createRealtimeTableSubscription({
    channelName: `code_snippets_${uid}`,
    table: 'code_snippets',
    refreshKey: `code_snippets:${uid}`,
    filterColumn: 'user_id',
    filterValue: uid,
    fetchRows: async () => {
      const { data, error } = await supabase
        .from('code_snippets')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => mapCodeSnippetRow(row as Record<string, unknown>));
    },
    onData,
  });
}

export async function createCodeSnippetDoc(
  uid: string,
  snip: Omit<CodeSnippet, 'id'>
): Promise<string> {
  const supabase = requireSupabaseClient();
  const id = safeId('code');
  const { error } = await supabase.from('code_snippets').insert({
    id,
    user_id: uid,
    filename: snip.filename.slice(0, 120),
    language: snip.language.slice(0, 40),
    subject: snip.subject.slice(0, 100),
    description: snip.description.slice(0, 500),
    code: snip.code.slice(0, 30000),
  });
  if (error) throw new Error(error.message);
  notifyLocalRefresh(`code_snippets:${uid}`);
  return id;
}

// Study Plans
export function subscribeStudyPlans(
  uid: string,
  onData: (items: StudyPlanRecord[]) => void
): () => void {
  const supabase = requireSupabaseClient();
  return createRealtimeTableSubscription({
    channelName: `study_plans_${uid}`,
    table: 'study_plans',
    refreshKey: `study_plans:${uid}`,
    filterColumn: 'user_id',
    filterValue: uid,
    fetchRows: async () => {
      const { data, error } = await supabase
        .from('study_plans')
        .select('*')
        .eq('user_id', uid)
        .order('updated_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => mapStudyPlanRow(row as Record<string, unknown>));
    },
    onData,
  });
}

export async function saveStudyPlanDoc(
  uid: string,
  plan: Omit<StudyPlanRecord, 'id'>,
  existingId?: string
): Promise<string> {
  const supabase = requireSupabaseClient();
  const id = existingId || safeId('plan');
  const payload = {
    id,
    user_id: uid,
    title: plan.subjects[0] ? `${plan.subjects[0]} Study Plan` : 'Personalized Study Plan',
    subjects: plan.subjects.slice(0, 20),
    examination_date: plan.examinationDate.slice(0, 40),
    daily_minutes: Math.max(15, Math.min(720, Math.round(plan.dailyMinutes))),
    tasks: plan.tasks.slice(0, 100),
    schedule_summary: plan.scheduleSummary.slice(0, 3000),
  };

  const { error } = existingId
    ? await supabase.from('study_plans').update(payload).eq('id', id).eq('user_id', uid)
    : await supabase.from('study_plans').insert(payload);

  if (error) throw new Error(error.message);
  notifyLocalRefresh(`study_plans:${uid}`);
  return id;
}

// Assessments
export function subscribeAssessments(
  uid: string,
  onData: (items: AssessmentRecord[]) => void
): () => void {
  const supabase = requireSupabaseClient();
  return createRealtimeTableSubscription({
    channelName: `assessments_${uid}`,
    table: 'assessments',
    refreshKey: `assessments:${uid}`,
    filterColumn: 'user_id',
    filterValue: uid,
    fetchRows: async () => {
      const { data, error } = await supabase
        .from('assessments')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => mapAssessmentRow(row as Record<string, unknown>));
    },
    onData,
  });
}

export async function saveAssessmentDoc(
  uid: string,
  data: {
    subject: string;
    questions: unknown[];
    answers: number[];
    score: number;
    strengths: string[];
    weaknesses: string[];
    summary: string;
  }
): Promise<string> {
  const supabase = requireSupabaseClient();
  const id = safeId('assess');
  const { error } = await supabase.from('assessments').insert({
    id,
    user_id: uid,
    subject: data.subject.slice(0, 100),
    questions: data.questions.slice(0, 30),
    answers: data.answers.slice(0, 30),
    score: Math.max(0, Math.min(100, data.score)),
    strengths: data.strengths.slice(0, 20),
    weaknesses: data.weaknesses.slice(0, 20),
    summary: data.summary.slice(0, 2000),
  });
  if (error) throw new Error(error.message);
  notifyLocalRefresh(`assessments:${uid}`);
  return id;
}

// Exam Attempts
export function subscribeExamAttempts(
  uid: string,
  onData: (items: ExamAttemptRecord[]) => void
): () => void {
  const supabase = requireSupabaseClient();
  return createRealtimeTableSubscription({
    channelName: `exam_attempts_${uid}`,
    table: 'exam_attempts',
    refreshKey: `exam_attempts:${uid}`,
    filterColumn: 'user_id',
    filterValue: uid,
    fetchRows: async () => {
      const { data, error } = await supabase
        .from('exam_attempts')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => mapExamAttemptRow(row as Record<string, unknown>));
    },
    onData,
  });
}

export async function saveExamAttemptDoc(
  uid: string,
  data: {
    subject: string;
    topic: string;
    mode: 'quiz' | 'mock-exam';
    durationMinutes: number;
    questions: unknown[];
    answers: Array<number | string>;
    score: number;
    totalPoints: number;
    weakTopics: string[];
    feedback: string;
  }
): Promise<string> {
  const supabase = requireSupabaseClient();
  const id = safeId('exam');
  const { error } = await supabase.from('exam_attempts').insert({
    id,
    user_id: uid,
    subject: data.subject.slice(0, 100),
    topic: data.topic.slice(0, 160),
    mode: data.mode,
    duration_minutes: Math.max(1, Math.min(300, Math.round(data.durationMinutes))),
    questions: data.questions.slice(0, 50),
    answers: data.answers.slice(0, 50),
    score: Math.max(0, Math.min(100, data.score)),
    total_points: data.totalPoints,
    weak_topics: data.weakTopics.slice(0, 30),
    feedback: data.feedback.slice(0, 4000),
  });
  if (error) throw new Error(error.message);
  notifyLocalRefresh(`exam_attempts:${uid}`);
  return id;
}

// Progress
export function subscribeProgress(
  uid: string,
  onData: (progress: ProgressRecord) => void
): () => void {
  const supabase = requireSupabaseClient();
  return createRealtimeTableSubscription({
    channelName: `student_progress_${uid}`,
    table: 'student_progress',
    refreshKey: `student_progress:${uid}`,
    filterColumn: 'user_id',
    filterValue: uid,
    fetchRows: async () => {
      const { data, error } = await supabase
        .from('student_progress')
        .select('*')
        .eq('user_id', uid)
        .eq('subject', 'Overall')
        .maybeSingle();
      if (error) throw new Error(error.message);
      return mapProgressRow((data as Record<string, unknown>) ?? null);
    },
    onData,
  });
}

export async function saveProgressDoc(
  uid: string,
  progress: ProgressRecord
): Promise<void> {
  const supabase = requireSupabaseClient();
  const { error } = await supabase.from('student_progress').upsert(
    {
      user_id: uid,
      subject: 'Overall',
      study_sessions: Math.max(0, Math.round(progress.totalStudySessions)),
      completed_topics: progress.completedTopics.slice(0, 200),
      performance: progress.subjectPerformance,
      learning_streak_days: Math.max(0, Math.round(progress.learningStreakDays)),
      weak_topics: progress.weakTopics.slice(0, 50),
      history_points: progress.historyPoints.slice(0, 100),
      recommendations: progress.recommendations.slice(0, 20),
      planner_notification: progress.plannerNotification.slice(0, 1000),
    },
    { onConflict: 'user_id,subject' }
  );
  if (error) throw new Error(error.message);
  notifyLocalRefresh(`student_progress:${uid}`);
}
