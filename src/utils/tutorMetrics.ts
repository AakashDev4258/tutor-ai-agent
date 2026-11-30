import {
  AssessmentRecord,
  ChatSession,
  ExamAttemptRecord,
  ProgressRecord,
  StudyArtifact,
  StudyPlanRecord,
} from '../types/tutor';

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60)
    .toString()
    .padStart(2, '0');
  const secs = (clamped % 60).toString().padStart(2, '0');
  return `${mins}:${secs}`;
}

export function computeStudyPlanCompletionPct(plan?: StudyPlanRecord | null): number {
  if (!plan || plan.tasks.length === 0) return 0;
  const doneCount = plan.tasks.filter((t) => t.completed).length;
  return Math.round((doneCount / plan.tasks.length) * 100);
}

export function computeIncompleteTaskCount(plan?: StudyPlanRecord | null): number {
  if (!plan) return 0;
  return plan.tasks.filter((t) => !t.completed).length;
}

export function filterWorkspaceChats(chats: ChatSession[], query: string): ChatSession[] {
  const q = query.trim().toLowerCase();
  if (!q) return chats;
  return chats.filter(
    (c) =>
      c.title.toLowerCase().includes(q) ||
      c.subject.toLowerCase().includes(q) ||
      (c.lastMessagePreview ?? '').toLowerCase().includes(q)
  );
}

export function filterWorkspaceArtifacts(
  artifacts: StudyArtifact[],
  query: string
): StudyArtifact[] {
  const q = query.trim().toLowerCase();
  if (!q) return artifacts;
  return artifacts.filter(
    (a) =>
      a.title.toLowerCase().includes(q) ||
      a.content.toLowerCase().includes(q) ||
      a.subject.toLowerCase().includes(q)
  );
}

export function buildProgressSnapshot(params: {
  existing: ProgressRecord;
  assessments: AssessmentRecord[];
  examAttempts: ExamAttemptRecord[];
  studyPlans: StudyPlanRecord[];
}): ProgressRecord {
  const { existing, assessments, examAttempts, studyPlans } = params;

  const subjectScores: Record<string, number[]> = {};
  for (const a of assessments) {
    if (!a.subject) continue;
    subjectScores[a.subject] = subjectScores[a.subject] || [];
    subjectScores[a.subject].push(a.score);
  }
  for (const ex of examAttempts) {
    if (!ex.subject) continue;
    subjectScores[ex.subject] = subjectScores[ex.subject] || [];
    subjectScores[ex.subject].push(ex.score);
  }

  const computedSubjectPerf: Record<string, number> = { ...existing.subjectPerformance };
  for (const [subj, scores] of Object.entries(subjectScores)) {
    const avg = Math.round(scores.reduce((s, v) => s + v, 0) / scores.length);
    computedSubjectPerf[subj] = avg;
  }

  const completedTopicsSet = new Set(existing.completedTopics);
  for (const plan of studyPlans) {
    for (const task of plan.tasks) {
      if (task.completed && task.topic) {
        completedTopicsSet.add(task.topic);
      }
    }
  }

  const historyPoints: Array<{ label: string; score: number }> = [
    ...assessments.slice(0, 6).reverse().map((a, idx) => ({
      label: `Diag ${idx + 1}`,
      score: a.score,
    })),
    ...examAttempts.slice(0, 8).reverse().map((e, idx) => ({
      label: `${e.mode === 'mock-exam' ? 'Exam' : 'Quiz'} ${idx + 1}`,
      score: e.score,
    })),
  ].slice(-10);

  return {
    ...existing,
    completedTopics: Array.from(completedTopicsSet),
    subjectPerformance: computedSubjectPerf,
    historyPoints: historyPoints.length > 0 ? historyPoints : existing.historyPoints,
  };
}
