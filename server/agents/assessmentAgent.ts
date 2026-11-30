import { Type } from '@google/genai';
import { generateStructuredJson } from '../geminiClient.ts';
import type {
  DiagnosticEvaluation,
  DiagnosticQuestion,
  StudentContext,
} from './types.ts';

export async function generateDiagnosticAssessment(params: {
  student: StudentContext;
  subject: string;
  questionCount?: number;
}): Promise<{ subject: string; questions: DiagnosticQuestion[] }> {
  const count = Math.min(Math.max(params.questionCount ?? 5, 3), 10);

  return generateStructuredJson<{ subject: string; questions: DiagnosticQuestion[] }>({
    systemInstruction: [
      'You are the Student Assessment Agent for Tutor AI Agent.',
      `Design a diagnostic assessment tailored to ${params.student.name} (${params.student.educationLevel || 'University'}, style: ${params.student.preferredStyle || 'Step-by-step & clear'}).`,
      'Include a balanced mix of foundational, intermediate, and advanced conceptual questions to map strengths and gaps.',
    ].join('\n'),
    contents: [
      `Create ${count} multiple-choice diagnostic questions for "${params.subject}". Each question must test a distinct sub-topic and include 4 options, correctIndex (0-3), difficulty, topic name, and a clear explanation.`,
      params.student.learningGoals ? `Student goals: ${params.student.learningGoals}` : '',
      params.student.weaknesses.length > 0
        ? `Known weak areas to probe: ${params.student.weaknesses.join(', ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        subject: { type: Type.STRING },
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              topic: { type: Type.STRING },
              difficulty: { type: Type.STRING },
              question: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correctIndex: { type: Type.INTEGER },
              explanation: { type: Type.STRING },
            },
            required: ['id', 'topic', 'difficulty', 'question', 'options', 'correctIndex', 'explanation'],
          },
        },
      },
      required: ['subject', 'questions'],
    },
  });
}

export async function evaluateDiagnosticAssessment(params: {
  student: StudentContext;
  subject: string;
  questions: DiagnosticQuestion[];
  answers: number[];
}): Promise<DiagnosticEvaluation> {
  let correct = 0;
  const breakdown = params.questions.map((q, idx) => {
    const picked = params.answers[idx];
    const options = Array.isArray(q.options) ? q.options : [];
    const safeCorrectIndex =
      options.length > 0
        ? Math.max(0, Math.min(options.length - 1, Math.trunc(q.correctIndex ?? 0)))
        : 0;
    const isCorrect = typeof picked === 'number' && picked === safeCorrectIndex;
    if (isCorrect) correct += 1;
    return {
      topic: q.topic,
      difficulty: q.difficulty,
      isCorrect,
      pickedOption:
        typeof picked === 'number' && picked >= 0 && picked < options.length
          ? options[picked]
          : 'Unanswered',
      correctOption: options[safeCorrectIndex] ?? '',
    };
  });

  const score =
    params.questions.length > 0
      ? Math.max(0, Math.min(100, Math.round((correct / params.questions.length) * 100)))
      : 0;

  const analysis = await generateStructuredJson<Omit<DiagnosticEvaluation, 'subject' | 'score'>>({
    systemInstruction:
      'You are the Student Assessment Agent. Analyze diagnostic quiz responses objectively and output strengths, weaknesses, understanding level, summary, and recommended focus.',
    contents: [
      `Student: ${params.student.name} (${params.student.educationLevel || 'University'})`,
      `Subject: ${params.subject}`,
      `Score: ${score}% (${correct}/${params.questions.length})`,
      `Breakdown:\n${JSON.stringify(breakdown, null, 2)}`,
    ].join('\n\n'),
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        understandingLevel: { type: Type.STRING },
        strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
        weaknesses: { type: Type.ARRAY, items: { type: Type.STRING } },
        summary: { type: Type.STRING },
        recommendedFocus: { type: Type.STRING },
      },
      required: ['understandingLevel', 'strengths', 'weaknesses', 'summary', 'recommendedFocus'],
    },
  });

  return {
    subject: params.subject,
    score,
    ...analysis,
  };
}
