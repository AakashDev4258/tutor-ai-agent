import { Type } from '@google/genai';
import { generateStructuredJson } from '../geminiClient.ts';
import type { ProgressEvaluationOutput, StudentContext } from './types.ts';

export interface ProgressInputAttempt {
  subject: string;
  score: number;
  weakTopics: string[];
  createdAt?: string;
}

export function aggregateProgressMetrics(attempts: ProgressInputAttempt[]): {
  subjectPerformance: Record<string, number>;
  recurringWeaknesses: string[];
} {
  const subjectBuckets: Record<string, number[]> = {};
  const weaknessFreq: Record<string, number> = {};

  for (const att of attempts) {
    const subj = typeof att.subject === 'string' ? att.subject.trim() : '';
    if (!subj || typeof att.score !== 'number' || !Number.isFinite(att.score)) continue;
    const clampedScore = Math.max(0, Math.min(100, Math.round(att.score)));
    if (!subjectBuckets[subj]) subjectBuckets[subj] = [];
    subjectBuckets[subj].push(clampedScore);
    if (Array.isArray(att.weakTopics)) {
      for (const wt of att.weakTopics) {
        if (typeof wt === 'string' && wt.trim()) {
          const cleanTopic = wt.trim();
          weaknessFreq[cleanTopic] = (weaknessFreq[cleanTopic] ?? 0) + 1;
        }
      }
    }
  }

  const subjectPerformance: Record<string, number> = {};
  for (const [subj, scores] of Object.entries(subjectBuckets)) {
    const avg = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
    subjectPerformance[subj] = avg;
  }

  const recurringWeaknesses = Object.entries(weaknessFreq)
    .sort((a, b) => b[1] - a[1])
    .map(([topic]) => topic)
    .slice(0, 8);

  return { subjectPerformance, recurringWeaknesses };
}

export async function evaluateStudentProgress(params: {
  student: StudentContext;
  completedTopics: string[];
  attempts: ProgressInputAttempt[];
  studyPlanCompletionPct: number;
}): Promise<ProgressEvaluationOutput> {
  // Compute deterministic subject-wise average scores from real student attempts
  const { subjectPerformance, recurringWeaknesses } = aggregateProgressMetrics(params.attempts);

  const aiEval = await generateStructuredJson<{
    recommendations: string[];
    notifyPlanner: boolean;
    plannerDirective: string;
  }>({
    systemInstruction: [
      'You are the Progress Evaluation Agent for Tutor AI Agent.',
      'Analyze real student quiz/exam history, completed topics, and study plan completion.',
      'Recommend concrete next steps and emit notifyPlanner=true with a clear plannerDirective whenever weak topics or scores below 75% require schedule adjustment by the Learning Path Planner Agent.',
    ].join('\n'),
    contents: JSON.stringify(
      {
        studentName: params.student.name,
        educationLevel: params.student.educationLevel,
        preferredStyle: params.student.preferredStyle,
        learningGoals: params.student.learningGoals,
        strengths: params.student.strengths,
        completedTopics: params.completedTopics,
        subjectPerformance,
        recurringWeaknesses,
        studyPlanCompletionPct: params.studyPlanCompletionPct,
        recentAttempts: params.attempts.slice(0, 12),
      },
      null,
      2
    ),
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        recommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
        notifyPlanner: { type: Type.BOOLEAN },
        plannerDirective: { type: Type.STRING },
      },
      required: ['recommendations', 'notifyPlanner', 'plannerDirective'],
    },
  });

  return {
    subjectPerformance,
    weakTopics: recurringWeaknesses,
    recommendations: aiEval.recommendations,
    notifyPlanner: aiEval.notifyPlanner || recurringWeaknesses.length > 0,
    plannerDirective: aiEval.plannerDirective,
  };
}
