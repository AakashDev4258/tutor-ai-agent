import { evaluateDiagnosticAssessment, generateDiagnosticAssessment } from './assessmentAgent.ts';
import { evaluateExamSubmission, generateExamPackage } from './examPrepAgent.ts';
import { generatePersonalizedStudyPlan } from './learningPathAgent.ts';
import {
  analyzeVisualIntentWithGemini,
  generateConversationTitle,
  generatePersonalTutorResponse,
  streamPersonalTutorResponse,
} from './personalTutorAgent.ts';
import type {
  TutorChatMessageInput,
  TutorChatResponseResult,
  TutorStreamResult,
  VisualIntentPlan,
} from './personalTutorAgent.ts';
import { classifyTutorIntent } from '../../src/utils/tutorIntent.ts';
import type { TutorIntentType } from '../../src/types/tutor.ts';
import { evaluateStudentProgress } from './progressAgent.ts';
import type { ProgressInputAttempt } from './progressAgent.ts';
import type {
  DiagnosticEvaluation,
  DiagnosticQuestion,
  ExamEvaluationOutput,
  ExamQuestionItem,
  ProgressEvaluationOutput,
  StudentContext,
  StudyPlanOutput,
  StudyTaskItem,
} from './types.ts';

/**
 * Central Multi-Agent Orchestrator
 * Coordinates communication between:
 *  1. Student Assessment Agent
 *  2. Personal Tutor Agent
 *  3. Learning Path Planner Agent
 *  4. Exam Preparation Agent
 *  5. Progress Evaluation Agent
 */

export const AgentOrchestrator = {
  // Workflow A: Personal Tutor Chat enriched with Assessment/Progress learning profile
  async generateTutorChat(params: {
    student: StudentContext;
    subject: string;
    projectContext?: string;
    activePlugins: string[];
    messages: TutorChatMessageInput[];
  }): Promise<TutorChatResponseResult> {
    return generatePersonalTutorResponse(params);
  },

  async streamTutorChat(params: {
    student: StudentContext;
    subject: string;
    projectContext?: string;
    activePlugins: string[];
    messages: TutorChatMessageInput[];
    requestId?: string;
    signal?: AbortSignal;
    onIntent?: (intent: TutorIntentType) => void;
    onChunk: (chunk: string) => void;
  }): Promise<TutorStreamResult> {
    return streamPersonalTutorResponse(params);
  },

  async analyzeVisualIntent(params: {
    prompt: string;
    subject: string;
    deterministicIntent: ReturnType<typeof classifyTutorIntent>;
  }): Promise<VisualIntentPlan> {
    return analyzeVisualIntentWithGemini(params);
  },

  async createChatTitle(params: {
    firstMessage: string;
    subject: string;
    attachments?: Array<{
      name: string;
      kind: 'image' | 'pdf' | 'document';
      mimeType?: string;
      textExcerpt?: string;
      dataBase64?: string;
    }>;
  }): Promise<string> {
    return generateConversationTitle(params);
  },

  // Workflow B: Diagnostic Assessment -> Progress Evaluation -> Learning Path Planner
  async generateAssessment(params: {
    student: StudentContext;
    subject: string;
    questionCount?: number;
  }) {
    return generateDiagnosticAssessment(params);
  },

  async completeAssessmentAndAdaptPlan(params: {
    student: StudentContext;
    subject: string;
    questions: DiagnosticQuestion[];
    answers: number[];
    existingAttempts: ProgressInputAttempt[];
    completedTopics: string[];
    activeStudyPlan?: {
      subjects: string[];
      examinationDate: string;
      dailyMinutes: number;
      tasks: StudyTaskItem[];
    };
  }): Promise<{
    evaluation: DiagnosticEvaluation;
    progressUpdate: ProgressEvaluationOutput;
    adaptedStudyPlan: StudyPlanOutput | null;
    agentLog: string[];
  }> {
    const agentLog: string[] = [];

    // Step 1: Student Assessment Agent evaluates responses
    const evaluation = await evaluateDiagnosticAssessment({
      student: params.student,
      subject: params.subject,
      questions: params.questions,
      answers: params.answers,
    });
    agentLog.push(`Assessment Agent evaluated ${params.subject}: ${evaluation.score}% (${evaluation.understandingLevel}).`);

    // Step 2: Progress Evaluation Agent updates subject mastery & identifies directives
    const updatedAttempts: ProgressInputAttempt[] = [
      {
        subject: params.subject,
        score: evaluation.score,
        weakTopics: evaluation.weaknesses,
      },
      ...params.existingAttempts,
    ];
    const progressUpdate = await evaluateStudentProgress({
      student: {
        ...params.student,
        strengths: Array.from(new Set([...params.student.strengths, ...evaluation.strengths])),
        weaknesses: Array.from(new Set([...params.student.weaknesses, ...evaluation.weaknesses])),
      },
      completedTopics: params.completedTopics,
      attempts: updatedAttempts,
      studyPlanCompletionPct: 0,
    });
    agentLog.push(`Progress Evaluation Agent updated mastery and flagged ${progressUpdate.weakTopics.length} priority topic(s).`);

    // Step 3: If weaknesses exist, notify Learning Path Planner Agent to adapt the student's schedule
    let adaptedStudyPlan: StudyPlanOutput | null = null;
    if (progressUpdate.notifyPlanner || evaluation.weaknesses.length > 0) {
      const targetSubjects = params.activeStudyPlan?.subjects?.length
        ? Array.from(new Set([...params.activeStudyPlan.subjects, params.subject]))
        : [params.subject];

      adaptedStudyPlan = await generatePersonalizedStudyPlan({
        student: {
          ...params.student,
          weaknesses: Array.from(new Set([...evaluation.weaknesses, ...progressUpdate.weakTopics])),
        },
        subjects: targetSubjects,
        topics: evaluation.weaknesses,
        examinationDate: params.activeStudyPlan?.examinationDate ?? '',
        dailyMinutes: params.activeStudyPlan?.dailyMinutes ?? 90,
        weakTopics: evaluation.weaknesses,
        plannerDirective: progressUpdate.plannerDirective,
        existingTasks: params.activeStudyPlan?.tasks,
      });
      agentLog.push('Learning Path Planner Agent generated an adapted schedule prioritizing weak areas.');
    }

    return { evaluation, progressUpdate, adaptedStudyPlan, agentLog };
  },

  // Workflow C: Exam Prep Generation & Evaluation -> Progress Evaluation -> Learning Path Planner
  async generateExam(params: {
    student: StudentContext;
    subject: string;
    topic: string;
    mode: 'quiz' | 'mock-exam';
    durationMinutes?: number;
  }) {
    return generateExamPackage(params);
  },

  async submitExamAndOrchestrate(params: {
    student: StudentContext;
    subject: string;
    questions: ExamQuestionItem[];
    answers: Array<number | string>;
    existingAttempts: ProgressInputAttempt[];
    completedTopics: string[];
    activeStudyPlan?: {
      subjects: string[];
      examinationDate: string;
      dailyMinutes: number;
      tasks: StudyTaskItem[];
    };
  }): Promise<{
    examEvaluation: ExamEvaluationOutput;
    progressUpdate: ProgressEvaluationOutput;
    adaptedStudyPlan: StudyPlanOutput | null;
    agentLog: string[];
  }> {
    const agentLog: string[] = [];

    // Step 1: Exam Preparation Agent grades submission
    const examEvaluation = await evaluateExamSubmission({
      student: params.student,
      subject: params.subject,
      questions: params.questions,
      answers: params.answers,
    });
    agentLog.push(`Exam Preparation Agent scored ${examEvaluation.score}% (${examEvaluation.earnedPoints}/${examEvaluation.totalPoints} pts).`);

    // Step 2: Progress Evaluation Agent processes exam performance
    const updatedAttempts: ProgressInputAttempt[] = [
      {
        subject: params.subject,
        score: examEvaluation.score,
        weakTopics: examEvaluation.weakTopics,
      },
      ...params.existingAttempts,
    ];
    const progressUpdate = await evaluateStudentProgress({
      student: params.student,
      completedTopics: params.completedTopics,
      attempts: updatedAttempts,
      studyPlanCompletionPct: 0,
    });
    agentLog.push('Progress Evaluation Agent analyzed recurring mistakes and updated subject performance.');

    // Step 3: Notify Learning Path Planner Agent if score < 75% or weak topics identified
    let adaptedStudyPlan: StudyPlanOutput | null = null;
    if (progressUpdate.notifyPlanner && (examEvaluation.score < 75 || examEvaluation.weakTopics.length > 0)) {
      const targetSubjects = params.activeStudyPlan?.subjects?.length
        ? Array.from(new Set([...params.activeStudyPlan.subjects, params.subject]))
        : [params.subject];

      adaptedStudyPlan = await generatePersonalizedStudyPlan({
        student: {
          ...params.student,
          weaknesses: Array.from(new Set([...params.student.weaknesses, ...examEvaluation.weakTopics])),
        },
        subjects: targetSubjects,
        topics: examEvaluation.weakTopics,
        examinationDate: params.activeStudyPlan?.examinationDate ?? '',
        dailyMinutes: params.activeStudyPlan?.dailyMinutes ?? 90,
        weakTopics: examEvaluation.weakTopics,
        plannerDirective: progressUpdate.plannerDirective,
        existingTasks: params.activeStudyPlan?.tasks,
      });
      agentLog.push('Learning Path Planner Agent reprioritized study tasks based on exam gaps.');
    }

    return { examEvaluation, progressUpdate, adaptedStudyPlan, agentLog };
  },

  // Workflow D: Explicit Study Plan Generation
  async createStudyPlan(params: {
    student: StudentContext;
    subjects: string[];
    topics: string[];
    examinationDate: string;
    dailyMinutes: number;
    weakTopics?: string[];
    plannerDirective?: string;
    existingTasks?: StudyTaskItem[];
  }): Promise<StudyPlanOutput> {
    return generatePersonalizedStudyPlan(params);
  },

  // Workflow E: Progress Evaluation -> Optional Planner Sync
  async syncProgressAndRecommend(params: {
    student: StudentContext;
    completedTopics: string[];
    attempts: ProgressInputAttempt[];
    studyPlanCompletionPct: number;
  }): Promise<ProgressEvaluationOutput> {
    return evaluateStudentProgress(params);
  },
};
