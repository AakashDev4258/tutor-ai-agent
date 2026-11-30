import type { User as SupabaseUser } from '@supabase/supabase-js';
import {
  AppearanceSettings,
  AssessmentRecord,
  ChatMessage,
  ChatSession,
  CodeSnippet,
  DiagnosticQuestion,
  ExamAttemptRecord,
  ExamQuestion,
  LearningProfile,
  ProgressRecord,
  StudentProfile,
  StudyArtifact,
  StudyPlanRecord,
  StudyProject,
  TutorPlugin,
} from '../types/tutor';
import {
  addMessageToSupabase,
  clearConversationMessages as clearConversationMessagesSupabase,
  createArtifactDoc as createArtifactDocSupabase,
  createCodeSnippetDoc as createCodeSnippetDocSupabase,
  createConversation as createConversationSupabase,
  createProjectDoc as createProjectDocSupabase,
  deleteAllConversations as deleteAllConversationsSupabase,
  deleteConversationAndMessages as deleteConversationAndMessagesSupabase,
  ensureStudentDocuments as ensureStudentDocumentsSupabase,
  saveAssessmentDoc as saveAssessmentDocSupabase,
  saveExamAttemptDoc as saveExamAttemptDocSupabase,
  saveLearningProfile as saveLearningProfileSupabase,
  saveProgressDoc as saveProgressDocSupabase,
  saveStudentProfile as saveStudentProfileSupabase,
  saveStudyPlanDoc as saveStudyPlanDocSupabase,
  saveUserPreferences as saveUserPreferencesSupabase,
  subscribeArtifacts as subscribeArtifactsSupabase,
  subscribeAssessments as subscribeAssessmentsSupabase,
  subscribeCodeSnippets as subscribeCodeSnippetsSupabase,
  subscribeConversations as subscribeConversationsSupabase,
  subscribeExamAttempts as subscribeExamAttemptsSupabase,
  subscribeMessages as subscribeMessagesSupabase,
  subscribeProgress as subscribeProgressSupabase,
  subscribeProjects as subscribeProjectsSupabase,
  subscribeStudyPlans as subscribeStudyPlansSupabase,
  updateConversationMeta as updateConversationMetaSupabase,
} from './supabaseService';

export type AuthProviderKind = 'supabase';

export interface ActiveAuthIdentity {
  provider: AuthProviderKind;
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  supabaseUser: SupabaseUser;
}

export async function ensureStudentWorkspaceDocs(
  identity: ActiveAuthIdentity,
  defaultAppearance: AppearanceSettings,
  defaultPlugins: TutorPlugin[]
) {
  return ensureStudentDocumentsSupabase(
    identity.supabaseUser,
    defaultAppearance,
    defaultPlugins
  );
}

export function subscribeWorkspaceData(
  _provider: AuthProviderKind,
  uid: string,
  callbacks: {
    onConversations: (items: ChatSession[]) => void;
    onProjects: (items: StudyProject[]) => void;
    onArtifacts: (items: StudyArtifact[]) => void;
    onCodeSnippets: (items: CodeSnippet[]) => void;
    onStudyPlans: (items: StudyPlanRecord[]) => void;
    onAssessments: (items: AssessmentRecord[]) => void;
    onExamAttempts: (items: ExamAttemptRecord[]) => void;
    onProgress: (item: ProgressRecord) => void;
  }
): Array<() => void> {
  return [
    subscribeConversationsSupabase(uid, callbacks.onConversations),
    subscribeProjectsSupabase(uid, callbacks.onProjects),
    subscribeArtifactsSupabase(uid, callbacks.onArtifacts),
    subscribeCodeSnippetsSupabase(uid, callbacks.onCodeSnippets),
    subscribeStudyPlansSupabase(uid, callbacks.onStudyPlans),
    subscribeAssessmentsSupabase(uid, callbacks.onAssessments),
    subscribeExamAttemptsSupabase(uid, callbacks.onExamAttempts),
    subscribeProgressSupabase(uid, callbacks.onProgress),
  ];
}

export function subscribeConversationMessages(
  _provider: AuthProviderKind,
  uid: string,
  conversationId: string,
  onData: (msgs: ChatMessage[]) => void
): () => void {
  return subscribeMessagesSupabase(uid, conversationId, onData);
}

export async function createTutorConversation(
  _provider: AuthProviderKind,
  uid: string,
  params: { title: string; subject: string; projectId?: string }
): Promise<string> {
  return createConversationSupabase(uid, params);
}

export async function updateTutorConversationMeta(
  _provider: AuthProviderKind,
  conversationId: string,
  patch: Partial<{ title: string; subject: string; lastMessagePreview: string; pinned: boolean }>,
  uid?: string,
  options?: { preserveTimestamp?: boolean }
): Promise<void> {
  await updateConversationMetaSupabase(conversationId, patch, uid, options);
}

export async function deleteTutorConversationAndMessages(
  _provider: AuthProviderKind,
  uid: string,
  conversationId: string
): Promise<void> {
  await deleteConversationAndMessagesSupabase(uid, conversationId);
}

export async function deleteAllTutorConversations(
  _provider: AuthProviderKind,
  uid: string
): Promise<void> {
  await deleteAllConversationsSupabase(uid);
}

export async function addTutorMessage(
  _provider: AuthProviderKind,
  uid: string,
  conversationId: string,
  message: Omit<ChatMessage, 'id' | 'conversationId' | 'timestamp'>
): Promise<string> {
  return addMessageToSupabase(uid, conversationId, message);
}

export async function clearTutorConversationMessages(
  _provider: AuthProviderKind,
  uid: string,
  conversationId: string
): Promise<void> {
  await clearConversationMessagesSupabase(uid, conversationId);
}

export async function saveTutorPreferences(
  _provider: AuthProviderKind,
  uid: string,
  appearance: AppearanceSettings,
  persona: StudentProfile['persona'],
  activePlugins: string[]
): Promise<void> {
  await saveUserPreferencesSupabase(uid, appearance, persona, activePlugins);
}

export async function saveTutorProfile(
  _provider: AuthProviderKind,
  uid: string,
  partial: Partial<StudentProfile>
): Promise<void> {
  await saveStudentProfileSupabase(uid, partial);
}

export async function saveTutorLearningProfile(
  _provider: AuthProviderKind,
  uid: string,
  lp: LearningProfile
): Promise<void> {
  await saveLearningProfileSupabase(uid, lp);
}

export async function createTutorProject(
  _provider: AuthProviderKind,
  uid: string,
  project: Omit<StudyProject, 'id' | 'lastStudied' | 'sessionCount'>
): Promise<string> {
  return createProjectDocSupabase(uid, project);
}

export async function createTutorArtifact(
  _provider: AuthProviderKind,
  uid: string,
  artifact: Omit<StudyArtifact, 'id' | 'createdAt'>
): Promise<string> {
  return createArtifactDocSupabase(uid, artifact);
}

export async function createTutorCodeSnippet(
  _provider: AuthProviderKind,
  uid: string,
  snippet: Omit<CodeSnippet, 'id'>
): Promise<string> {
  return createCodeSnippetDocSupabase(uid, snippet);
}

export async function saveTutorStudyPlan(
  _provider: AuthProviderKind,
  uid: string,
  plan: Omit<StudyPlanRecord, 'id'>,
  existingId?: string
): Promise<string> {
  return saveStudyPlanDocSupabase(uid, plan, existingId);
}

export async function saveTutorAssessment(
  _provider: AuthProviderKind,
  uid: string,
  data: {
    subject: string;
    questions: DiagnosticQuestion[];
    answers: number[];
    score: number;
    strengths: string[];
    weaknesses: string[];
    summary: string;
  }
): Promise<string> {
  return saveAssessmentDocSupabase(uid, data);
}

export async function saveTutorExamAttempt(
  _provider: AuthProviderKind,
  uid: string,
  data: {
    subject: string;
    topic: string;
    mode: 'quiz' | 'mock-exam';
    durationMinutes: number;
    questions: ExamQuestion[];
    answers: Array<number | string>;
    score: number;
    totalPoints: number;
    weakTopics: string[];
    feedback: string;
  }
): Promise<string> {
  return saveExamAttemptDocSupabase(uid, data);
}

export async function saveTutorProgress(
  _provider: AuthProviderKind,
  uid: string,
  progress: ProgressRecord
): Promise<void> {
  await saveProgressDocSupabase(uid, progress);
}
