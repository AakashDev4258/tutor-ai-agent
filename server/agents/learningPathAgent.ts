import { Type } from '@google/genai';
import { generateStructuredJson } from '../geminiClient.ts';
import type { StudentContext, StudyPlanOutput, StudyTaskItem } from './types.ts';

export function normalizeStudyPlanTasksWithBudget(
  rawTasks: Array<{
    day: string;
    timeSlot: string;
    subject: string;
    topic: string;
    durationMinutes: number;
    priority: string;
    reason?: string;
  }>,
  dailyMinutes: number
): StudyTaskItem[] {
  const safeDailyBudget = Math.max(15, Math.min(720, Math.round(dailyMinutes || 90)));
  const daySpent = new Map<string, number>();
  const batchSuffix = Math.random().toString(36).slice(2, 7);

  return rawTasks.map((t, idx) => {
    const dayLabel = (t.day || `Day ${idx + 1}`).trim();
    const dayKey = dayLabel.toLowerCase();
    const spent = daySpent.get(dayKey) ?? 0;
    const remaining = Math.max(15, safeDailyBudget - spent);
    const requested = Number.isFinite(t.durationMinutes) ? Math.round(t.durationMinutes) : 30;
    const bounded = Math.max(15, Math.min(240, safeDailyBudget, requested, remaining));
    daySpent.set(dayKey, spent + bounded);

    return {
      id: `task-${Date.now()}-${batchSuffix}-${idx}`,
      day: dayLabel,
      timeSlot: (t.timeSlot || 'Flexible').trim(),
      subject: (t.subject || 'General Studies').trim(),
      topic: (t.topic || 'Core Concept Review').trim(),
      durationMinutes: bounded,
      priority: t.priority === 'high' || t.priority === 'medium' ? t.priority : 'normal',
      completed: false,
      reason: t.reason,
    };
  });
}

export async function generatePersonalizedStudyPlan(params: {
  student: StudentContext;
  subjects: string[];
  topics: string[];
  examinationDate: string;
  dailyMinutes: number;
  weakTopics?: string[];
  plannerDirective?: string;
  existingTasks?: StudyTaskItem[];
}): Promise<StudyPlanOutput> {
  const combinedWeakTopics = Array.from(
    new Set([...(params.weakTopics ?? []), ...params.student.weaknesses])
  );

  const output = await generateStructuredJson<{
    scheduleSummary: string;
    tasks: Array<{
      day: string;
      timeSlot: string;
      subject: string;
      topic: string;
      durationMinutes: number;
      priority: 'high' | 'medium' | 'normal';
      reason: string;
    }>;
  }>({
    systemInstruction: [
      'You are the Learning Path Planner Agent for Tutor AI Agent.',
      'Build a realistic, balanced daily & weekly study schedule tailored to exam dates, daily available minutes, subject difficulty, and weak topics.',
      `Strictly respect the student daily study budget (${params.dailyMinutes} minutes per day total across all tasks scheduled on the same day).`,
      'Strictly allocate extra time and "high" priority to weak topics flagged by the Assessment or Progress Evaluation agents.',
      'Keep tasks concrete and actionable (6 to 10 tasks across upcoming days).',
    ].join('\n'),
    contents: [
      `Student: ${params.student.name} (${params.student.educationLevel || 'University'}, style: ${params.student.preferredStyle || 'Step-by-step & clear'})`,
      params.student.learningGoals ? `Learning Goals: ${params.student.learningGoals}` : '',
      `Subjects: ${params.subjects.join(', ')}`,
      `Topics to cover: ${params.topics.join(', ') || 'Core syllabus topics'}`,
      `Exam Target Date: ${params.examinationDate || 'Upcoming (next 14 days)'}`,
      `Daily Available Study Time: ${params.dailyMinutes} minutes/day`,
      combinedWeakTopics.length > 0
        ? `Prioritized Weak Topics (from Assessment/Progress Agents): ${combinedWeakTopics.join(', ')}`
        : 'No weak topics flagged yet.',
      params.plannerDirective ? `Progress Evaluation Agent Directive: ${params.plannerDirective}` : '',
      params.existingTasks && params.existingTasks.length > 0
        ? `Unfinished tasks to consider carrying over: ${params.existingTasks
            .filter((t) => !t.completed)
            .map((t) => `${t.subject}: ${t.topic}`)
            .join('; ')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        scheduleSummary: { type: Type.STRING },
        tasks: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              day: { type: Type.STRING },
              timeSlot: { type: Type.STRING },
              subject: { type: Type.STRING },
              topic: { type: Type.STRING },
              durationMinutes: { type: Type.INTEGER },
              priority: { type: Type.STRING },
              reason: { type: Type.STRING },
            },
            required: ['day', 'timeSlot', 'subject', 'topic', 'durationMinutes', 'priority', 'reason'],
          },
        },
      },
      required: ['scheduleSummary', 'tasks'],
    },
  });

  const normalizedTasks = normalizeStudyPlanTasksWithBudget(
    output.tasks ?? [],
    params.dailyMinutes
  );

  return {
    subjects: params.subjects,
    examinationDate: params.examinationDate,
    dailyMinutes: params.dailyMinutes,
    scheduleSummary: output.scheduleSummary,
    tasks: normalizedTasks,
  };
}
