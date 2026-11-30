export interface StudentContext {
  uid: string;
  name: string;
  educationLevel: string;
  preferredStyle: string;
  preferredLanguage: string;
  persona: string;
  subjects: string[];
  learningGoals: string;
  strengths: string[];
  weaknesses: string[];
  recommendedFocus?: string;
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

export interface DiagnosticEvaluation {
  subject: string;
  score: number;
  understandingLevel: string;
  strengths: string[];
  weaknesses: string[];
  summary: string;
  recommendedFocus: string;
}

export interface StudyTaskItem {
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

export interface StudyPlanOutput {
  subjects: string[];
  examinationDate: string;
  dailyMinutes: number;
  scheduleSummary: string;
  tasks: StudyTaskItem[];
}

export interface ExamQuestionItem {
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

export interface GeneratedExamOutput {
  subject: string;
  topic: string;
  mode: 'quiz' | 'mock-exam';
  durationMinutes: number;
  questions: ExamQuestionItem[];
  revisionNotes: string;
  flashcards: Array<{ front: string; back: string }>;
}

export interface ExamEvaluationOutput {
  score: number;
  earnedPoints: number;
  totalPoints: number;
  weakTopics: string[];
  feedback: string;
  questionFeedback: Array<{
    questionId: string;
    earnedPoints: number;
    maxPoints: number;
    correct: boolean;
    comment: string;
  }>;
}

export interface ProgressEvaluationOutput {
  subjectPerformance: Record<string, number>;
  weakTopics: string[];
  recommendations: string[];
  notifyPlanner: boolean;
  plannerDirective: string;
}
