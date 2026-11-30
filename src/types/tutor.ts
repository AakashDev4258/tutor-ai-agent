export type NavSection =
  | 'chat'
  | 'search'
  | 'projects'
  | 'artifacts'
  | 'code'
  | 'plugins'
  | 'planner'
  | 'exams'
  | 'progress'
  | 'history';

export type WallpaperPreset = 'rain' | 'dark' | 'purple' | 'icons' | 'custom';
export type FontFamilyOption =
  | "'Courier New', Courier, monospace"
  | "'JetBrains Mono', ui-monospace, monospace"
  | "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif";
export type FontSizeOption = 'sm' | 'md' | 'lg' | 'xl';
export type ThemeMode = 'dark' | 'light';
export type AccentOption = 'purple' | 'indigo' | 'violet';
export type BubbleStyle = 'rounded' | 'sharp';

export interface StudyBlock {
  index: string;
  timeRange: string;
  label: string;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'pdf' | 'document';
  previewUrl?: string;
  storageUrl?: string;
  storageRef?: string;
  dataBase64?: string;
  textContent?: string;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface QuizPayload {
  title: string;
  questions: QuizQuestion[];
}

export type TutorIntentType =
  | 'simple_qa'
  | 'detailed_explanation'
  | 'diagram'
  | 'flowchart'
  | 'comparison_table'
  | 'math_solution'
  | 'code_example'
  | 'reference_image'
  | 'exam_notes'
  | 'practice_questions'
  | 'summary';

export interface DiagramSpec {
  id: string;
  title?: string;
  diagramType?: string;
  code: string;
}

export interface ReferenceImageItem {
  id: string;
  url: string;
  thumbnailUrl: string;
  title: string;
  caption: string;
  sourceName: string;
  sourceUrl: string;
  attribution: string;
  license?: string;
  width?: number;
  height?: number;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  studyBlocks?: StudyBlock[];
  followUpPrompt?: string;
  attachments?: ChatAttachment[];
  quiz?: QuizPayload;
  diagrams?: DiagramSpec[];
  referenceImages?: ReferenceImageItem[];
  expectingImages?: boolean;
  intent?: TutorIntentType;
  agentName?: string;
  isError?: boolean;
  isPartial?: boolean;
  errorNotice?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  subject: string;
  timeAgo: string;
  updatedAt: number;
  pinned?: boolean;
  projectId?: string;
  lastMessagePreview?: string;
}

export interface StudyProject {
  id: string;
  name: string;
  courseCode: string;
  description: string;
  syllabusNotes: string;
  sessionCount: number;
  lastStudied: string;
}

export interface StudyArtifact {
  id: string;
  title: string;
  kind: 'study-plan' | 'flashcards' | 'cheatsheet';
  subject: string;
  createdAt: string;
  content: string;
  cards?: Array<{ front: string; back: string }>;
}

export interface CodeSnippet {
  id: string;
  filename: string;
  language: string;
  subject: string;
  description: string;
  code: string;
}

export interface TutorPlugin {
  id: 'socratic' | 'planner' | 'flashcards' | 'code';
  name: string;
  description: string;
  enabled: boolean;
}

export interface AppearanceSettings {
  wallpaper: WallpaperPreset;
  customWallpaperUrl?: string;
  fontFamily: FontFamilyOption;
  fontSize: FontSizeOption;
  theme: ThemeMode;
  accent: AccentOption;
  bubbleStyle: BubbleStyle;
}

export interface StudentProfile {
  uid: string;
  name: string;
  email: string;
  profilePictureUrl: string;
  educationLevel: string;
  subjects: string[];
  learningGoals: string;
  preferredStyle: string;
  preferredLanguage: string;
  tier: string;
  persona: 'Adaptive Tutor' | 'Socratic Coach' | 'Exam Crammer' | 'Code Mentor';
  dailyGoalMinutes: number;
  createdAtLabel?: string;
}

export interface LearningProfile {
  educationLevel: string;
  strengths: string[];
  weaknesses: string[];
  recommendedFocus: string;
}

export interface StudyTask {
  id: string;
  day: string;
  timeSlot: string;
  subject: string;
  topic: string;
  durationMinutes: number;
  priority: 'high' | 'medium' | 'normal';
  completed: boolean;
  reason?: string;
}

export interface StudyPlanRecord {
  id: string;
  subjects: string[];
  examinationDate: string;
  dailyMinutes: number;
  tasks: StudyTask[];
  scheduleSummary: string;
}

export interface DiagnosticQuestion {
  id: string;
  topic: string;
  difficulty: 'foundational' | 'intermediate' | 'advanced';
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface AssessmentRecord {
  id: string;
  subject: string;
  score: number;
  strengths: string[];
  weaknesses: string[];
  summary: string;
  createdAtLabel: string;
}

export interface ExamQuestion {
  id: string;
  type: 'mcq' | 'short-answer' | 'long-answer';
  topic: string;
  points: number;
  question: string;
  options?: string[];
  correctIndex?: number;
  modelAnswer: string;
  explanation: string;
}

export interface ExamAttemptRecord {
  id: string;
  subject: string;
  topic: string;
  mode: 'quiz' | 'mock-exam';
  durationMinutes: number;
  score: number;
  totalPoints: number;
  weakTopics: string[];
  feedback: string;
  createdAtLabel: string;
}

export interface ProgressRecord {
  totalStudySessions: number;
  completedTopics: string[];
  subjectPerformance: Record<string, number>;
  learningStreakDays: number;
  weakTopics: string[];
  historyPoints: Array<{ label: string; score: number }>;
  recommendations: string[];
  plannerNotification: string;
}
