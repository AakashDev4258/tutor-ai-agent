import { Type } from '@google/genai';
import { generateStructuredJson } from '../geminiClient.ts';
import type {
  ExamEvaluationOutput,
  ExamQuestionItem,
  GeneratedExamOutput,
  StudentContext,
} from './types.ts';

export async function generateExamPackage(params: {
  student: StudentContext;
  subject: string;
  topic: string;
  mode: 'quiz' | 'mock-exam';
  durationMinutes?: number;
}): Promise<GeneratedExamOutput> {
  const isMock = params.mode === 'mock-exam';
  const durationMinutes = params.durationMinutes ?? (isMock ? 30 : 10);

  const generated = await generateStructuredJson<{
    questions: Array<{
      id: string;
      type: 'mcq' | 'short-answer' | 'long-answer';
      topic: string;
      points: number;
      question: string;
      options: string[];
      correctIndex: number;
      modelAnswer: string;
      explanation: string;
    }>;
    revisionNotes: string;
    flashcards: Array<{ front: string; back: string }>;
  }>({
    systemInstruction: [
      'You are the Exam Preparation Agent for Tutor AI Agent.',
      `Target student: ${params.student.name} (${params.student.educationLevel || 'University'}, style: ${params.student.preferredStyle || 'Step-by-step & clear'}).`,
      isMock
        ? 'Generate a balanced mock exam containing 3 multiple-choice questions (type: "mcq"), 1 short-answer question (type: "short-answer"), and 1 long-answer question (type: "long-answer"). For short-answer and long-answer, set options to [] and correctIndex to 0, and provide a thorough modelAnswer.'
        : 'Generate a focused 4-question multiple-choice quiz (all type: "mcq", 4 options each).',
      'Also generate structured high-yield revisionNotes in Markdown (headings, key bullets, formulas/tables, and optionally 1 clean ```mermaid diagram if a flow/architecture visual clarifies the topic) and 4 active-recall flashcards.',
    ].join('\n'),
    contents: [
      `Subject: ${params.subject}`,
      `Topic Focus: ${params.topic || 'Core concepts & exam essentials'}`,
      params.student.learningGoals ? `Learning Goals: ${params.student.learningGoals}` : '',
      params.student.weaknesses.length > 0
        ? `Prioritize areas needing reinforcement: ${params.student.weaknesses.join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              type: { type: Type.STRING },
              topic: { type: Type.STRING },
              points: { type: Type.INTEGER },
              question: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correctIndex: { type: Type.INTEGER },
              modelAnswer: { type: Type.STRING },
              explanation: { type: Type.STRING },
            },
            required: ['id', 'type', 'topic', 'points', 'question', 'options', 'correctIndex', 'modelAnswer', 'explanation'],
          },
        },
        revisionNotes: { type: Type.STRING },
        flashcards: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              front: { type: Type.STRING },
              back: { type: Type.STRING },
            },
            required: ['front', 'back'],
          },
        },
      },
      required: ['questions', 'revisionNotes', 'flashcards'],
    },
  });

  const normalizedQuestions: ExamQuestionItem[] = (generated.questions ?? []).map((q, idx) => {
    const safePoints =
      typeof q.points === 'number' && Number.isFinite(q.points)
        ? Math.max(1, Math.min(100, Math.round(q.points)))
        : q.type === 'long-answer'
          ? 10
          : q.type === 'short-answer'
            ? 5
            : 2;
    const options = Array.isArray(q.options) ? q.options : [];
    const safeCorrectIndex =
      options.length > 0
        ? Math.max(0, Math.min(options.length - 1, Math.trunc(q.correctIndex ?? 0)))
        : 0;
    return {
      ...q,
      id: q.id || `exam-q-${idx + 1}`,
      points: safePoints,
      options,
      correctIndex: safeCorrectIndex,
    };
  });

  return {
    subject: params.subject,
    topic: params.topic,
    mode: params.mode,
    durationMinutes,
    questions: normalizedQuestions,
    revisionNotes: generated.revisionNotes || '',
    flashcards: Array.isArray(generated.flashcards) ? generated.flashcards : [],
  };
}

export async function evaluateExamSubmission(params: {
  student: StudentContext;
  subject: string;
  questions: ExamQuestionItem[];
  answers: Array<number | string>;
}): Promise<ExamEvaluationOutput> {
  const mcqResults: ExamEvaluationOutput['questionFeedback'] = [];
  const openEndedItems: Array<{
    question: ExamQuestionItem;
    studentAnswer: string;
  }> = [];

  for (let i = 0; i < params.questions.length; i++) {
    const q = params.questions[i];
    const ans = params.answers[i];
    if (q.type === 'mcq') {
      const correct = typeof ans === 'number' && ans === q.correctIndex;
      mcqResults.push({
        questionId: q.id,
        earnedPoints: correct ? q.points : 0,
        maxPoints: q.points,
        correct,
        comment: correct
          ? `Correct! ${q.explanation}`
          : `Expected "${q.options?.[q.correctIndex ?? 0] ?? ''}". ${q.explanation}`,
      });
    } else {
      openEndedItems.push({
        question: q,
        studentAnswer: typeof ans === 'string' ? ans : String(ans ?? ''),
      });
    }
  }

  let openFeedback: ExamEvaluationOutput['questionFeedback'] = [];
  let overallFeedback = '';
  let aiWeakTopics: string[] = [];

  if (openEndedItems.length > 0) {
    const graded = await generateStructuredJson<{
      questionFeedback: Array<{
        questionId: string;
        earnedPoints: number;
        maxPoints: number;
        correct: boolean;
        comment: string;
      }>;
      weakTopics: string[];
      feedback: string;
    }>({
      systemInstruction:
        'You are the Exam Preparation Agent. Grade each short-answer and long-answer response fairly against the modelAnswer, award partial credit accurately, and summarize overall feedback and weak topics.',
      contents: JSON.stringify(
        openEndedItems.map((item) => ({
          questionId: item.question.id,
          topic: item.question.topic,
          maxPoints: item.question.points,
          question: item.question.question,
          modelAnswer: item.question.modelAnswer,
          studentAnswer: item.studentAnswer || '(No answer provided)',
        })),
        null,
        2
      ),
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          questionFeedback: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                questionId: { type: Type.STRING },
                earnedPoints: { type: Type.INTEGER },
                maxPoints: { type: Type.INTEGER },
                correct: { type: Type.BOOLEAN },
                comment: { type: Type.STRING },
              },
              required: ['questionId', 'earnedPoints', 'maxPoints', 'correct', 'comment'],
            },
          },
          weakTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
          feedback: { type: Type.STRING },
        },
        required: ['questionFeedback', 'weakTopics', 'feedback'],
      },
    });
    openFeedback = graded.questionFeedback;
    aiWeakTopics = graded.weakTopics;
    overallFeedback = graded.feedback;
  }

  const allFeedback = params.questions.map((q) => {
    const maxPoints = Math.max(1, Math.round(q.points || 1));
    const mcqFb = mcqResults.find((f) => f.questionId === q.id);
    if (mcqFb) {
      return {
        ...mcqFb,
        maxPoints,
        earnedPoints: Math.max(0, Math.min(maxPoints, Math.round(mcqFb.earnedPoints))),
      };
    }
    const openFb = openFeedback.find((f) => f.questionId === q.id);
    if (openFb) {
      const clampedEarned = Math.max(
        0,
        Math.min(maxPoints, Number.isFinite(openFb.earnedPoints) ? Math.round(openFb.earnedPoints) : 0)
      );
      return {
        questionId: q.id,
        earnedPoints: clampedEarned,
        maxPoints,
        correct: Boolean(openFb.correct) && clampedEarned >= Math.ceil(maxPoints * 0.6),
        comment: openFb.comment || q.explanation,
      };
    }
    return {
      questionId: q.id,
      earnedPoints: 0,
      maxPoints,
      correct: false,
      comment: q.explanation,
    };
  });

  const earnedPoints = allFeedback.reduce((sum, f) => sum + f.earnedPoints, 0);
  const totalPoints = allFeedback.reduce((sum, f) => sum + f.maxPoints, 0);
  const score =
    totalPoints > 0
      ? Math.max(0, Math.min(100, Math.round((earnedPoints / totalPoints) * 100)))
      : 0;

  const missedMcqTopics = params.questions
    .filter((q) => {
      const fb = allFeedback.find((f) => f.questionId === q.id);
      return fb && !fb.correct;
    })
    .map((q) => q.topic);

  const weakTopics = Array.from(new Set([...missedMcqTopics, ...aiWeakTopics]));

  return {
    score,
    earnedPoints,
    totalPoints,
    weakTopics,
    feedback:
      overallFeedback ||
      (score >= 80
        ? `Strong performance in ${params.subject} (${score}%). Keep reinforcing key concepts.`
        : `You scored ${score}% in ${params.subject}. Focus next on: ${weakTopics.join(', ') || 'core fundamentals'}.`),
    questionFeedback: allFeedback,
  };
}
