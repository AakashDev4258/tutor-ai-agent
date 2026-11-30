import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  ArrowLeft,
  Award,
  BarChart3,
  BookmarkPlus,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Flame,
  Loader2,
  RefreshCw,
  Sparkles,
  Target,
} from 'lucide-react';
import { authorizedPost } from '../services/apiClient';
import { sanitizeMarkdownHref } from '../utils/safeUrl';

const LazyDiagramBlock = React.lazy(() =>
  import('./DiagramBlock').then((m) => ({ default: m.DiagramBlock }))
);
import {
  AssessmentRecord,
  DiagnosticQuestion,
  ExamAttemptRecord,
  ExamQuestion,
  LearningProfile,
  ProgressRecord,
  StudentProfile,
  StudyArtifact,
  StudyPlanRecord,
} from '../types/tutor';
import {
  buildProgressSnapshot,
  computeIncompleteTaskCount,
  computeStudyPlanCompletionPct,
  formatCountdown,
} from '../utils/tutorMetrics';

interface AgentViewsProps {
  section: 'planner' | 'exams' | 'progress';
  theme?: 'dark' | 'light';
  profile: StudentProfile;
  learningProfile: LearningProfile;
  studyPlans: StudyPlanRecord[];
  assessments: AssessmentRecord[];
  examAttempts: ExamAttemptRecord[];
  progress: ProgressRecord;
  onBackToChat: () => void;
  onSaveStudyPlan: (plan: Omit<StudyPlanRecord, 'id'>, existingId?: string) => Promise<void>;
  onSaveAssessment: (data: {
    subject: string;
    questions: DiagnosticQuestion[];
    answers: number[];
    score: number;
    strengths: string[];
    weaknesses: string[];
    summary: string;
  }) => Promise<void>;
  onSaveExamAttempt: (data: {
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
  }) => Promise<void>;
  onSaveProgress: (prog: ProgressRecord) => Promise<void>;
  onSaveLearningProfile: (lp: LearningProfile) => Promise<void>;
  onSaveArtifact: (art: Omit<StudyArtifact, 'id' | 'createdAt'>) => Promise<void>;
  onStartTopicChat: (subject: string, prompt: string) => void;
}

function buildStudentContextPayload(profile: StudentProfile, lp: LearningProfile) {
  return {
    name: profile.name,
    educationLevel: lp.educationLevel || profile.educationLevel,
    preferredStyle: profile.preferredStyle,
    preferredLanguage: profile.preferredLanguage,
    persona: profile.persona,
    subjects: profile.subjects,
    learningGoals: profile.learningGoals,
    strengths: lp.strengths,
    weaknesses: lp.weaknesses,
    recommendedFocus: lp.recommendedFocus,
  };
}

export const AgentViews: React.FC<AgentViewsProps> = ({
  section,
  theme = 'dark',
  profile,
  learningProfile,
  studyPlans,
  assessments,
  examAttempts,
  progress,
  onBackToChat,
  onSaveStudyPlan,
  onSaveAssessment,
  onSaveExamAttempt,
  onSaveProgress,
  onSaveLearningProfile,
  onSaveArtifact,
  onStartTopicChat,
}) => {
  const activePlan = studyPlans[0] ?? null;

  // Study Planner state
  const [planSubjects, setPlanSubjects] = useState(
    activePlan?.subjects.join(', ') || profile.subjects.join(', ') || 'Computer Networks'
  );
  const [planTopics, setPlanTopics] = useState('');
  const [planExamDate, setPlanExamDate] = useState(activePlan?.examinationDate || '');
  const [planDailyMins, setPlanDailyMins] = useState<number>(
    activePlan?.dailyMinutes || profile.dailyGoalMinutes || 90
  );
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null);
  const planFormDirtyRef = useRef(false);
  const subjectDirtyRef = useRef(false);
  const diagSubmitInFlightRef = useRef(false);
  const examSubmitInFlightRef = useRef(false);

  // Exams & Diagnostic state
  const [examTab, setExamTab] = useState<'exam' | 'diagnostic'>('exam');
  const [subjectInput, setSubjectInput] = useState(profile.subjects[0] || 'Computer Networks');
  const [topicInput, setTopicInput] = useState('');
  const [examMode, setExamMode] = useState<'quiz' | 'mock-exam'>('quiz');
  const [diagCount, setDiagCount] = useState<3 | 5>(5);
  const [genLoading, setGenLoading] = useState(false);
  const [evalLoading, setEvalLoading] = useState(false);
  const [examError, setExamError] = useState<string | null>(null);

  // Active Diagnostic session
  const [diagQuestions, setDiagQuestions] = useState<DiagnosticQuestion[]>([]);
  const [diagAnswers, setDiagAnswers] = useState<Record<number, number>>({});
  const [diagResult, setDiagResult] = useState<{
    score: number;
    understandingLevel: string;
    strengths: string[];
    weaknesses: string[];
    summary: string;
    recommendedFocus: string;
    agentLog: string[];
  } | null>(null);

  // Active Exam session
  const [examQuestions, setExamQuestions] = useState<ExamQuestion[]>([]);
  const [examAnswers, setExamAnswers] = useState<Record<number, number | string>>({});
  const [examMeta, setExamMeta] = useState<{
    subject: string;
    topic: string;
    mode: 'quiz' | 'mock-exam';
    durationMinutes: number;
    revisionNotes: string;
    flashcards: Array<{ front: string; back: string }>;
  } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [timerActive, setTimerActive] = useState(false);
  const [examResult, setExamResult] = useState<{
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
    agentLog: string[];
  } | null>(null);
  const [cardsSaved, setCardsSaved] = useState(false);
  const [flippedCard, setFlippedCard] = useState<Record<number, boolean>>({});

  // Progress Evaluation state
  const [progressLoading, setProgressLoading] = useState(false);
  const [progressError, setProgressError] = useState<string | null>(null);

  useEffect(() => {
    if (planFormDirtyRef.current) return;
    setPlanSubjects(
      activePlan?.subjects.join(', ') || profile.subjects.join(', ') || 'Computer Networks'
    );
    setPlanExamDate(activePlan?.examinationDate || '');
    setPlanDailyMins(activePlan?.dailyMinutes || profile.dailyGoalMinutes || 90);
  }, [activePlan?.id, activePlan?.subjects, activePlan?.examinationDate, activePlan?.dailyMinutes, profile.subjects, profile.dailyGoalMinutes]);

  useEffect(() => {
    if (subjectDirtyRef.current) return;
    if (profile.subjects[0]) {
      setSubjectInput(profile.subjects[0]);
    }
  }, [profile.subjects]);

  useEffect(() => {
    if (!timerActive || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerActive(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerActive, secondsLeft]);

  const headerBar = (title: string, subtitle: string) => (
    <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b dark:border-[#24263a] border-slate-200">
      <div className="min-w-0">
        <h2 className="fluid-heading font-bold dark:text-white text-slate-900 [overflow-wrap:anywhere]">
          {title}
        </h2>
        <p className="text-xs dark:text-gray-400 text-slate-500 mt-0.5">{subtitle}</p>
      </div>
      <button
        type="button"
        onClick={onBackToChat}
        className="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg dark:bg-[#1b1c2a] bg-slate-100 border dark:border-[#2d2f45] border-slate-300 text-xs dark:text-purple-200 text-purple-800 hover:border-purple-500 flex items-center gap-1.5 transition whitespace-nowrap"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Back to Chat</span>
      </button>
    </div>
  );

  // ---------------- STUDY PLANNER (Agent 3) ----------------
  if (section === 'planner') {
    const completionPct = computeStudyPlanCompletionPct(activePlan);
    const remainingCount = computeIncompleteTaskCount(activePlan);

    const handleGeneratePlan = async (e: React.FormEvent) => {
      e.preventDefault();
      setPlanError(null);
      const parsedSubjects = planSubjects
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (parsedSubjects.length === 0) {
        setPlanError('Please enter at least one subject.');
        return;
      }

      setPlanLoading(true);
      try {
        const res = await authorizedPost<{
          subjects: string[];
          examinationDate: string;
          dailyMinutes: number;
          scheduleSummary: string;
          tasks: StudyPlanRecord['tasks'];
        }>('/api/agents/planner/generate', {
          studentContext: buildStudentContextPayload(profile, learningProfile),
          subjects: parsedSubjects,
          topics: planTopics
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          examinationDate: planExamDate,
          dailyMinutes: planDailyMins,
          weakTopics: learningProfile.weaknesses,
          existingTasks: activePlan?.tasks,
        });

        await onSaveStudyPlan(
          {
            subjects: res.subjects,
            examinationDate: res.examinationDate,
            dailyMinutes: res.dailyMinutes,
            scheduleSummary: res.scheduleSummary,
            tasks: res.tasks,
          },
          activePlan?.id
        );
      } catch (err) {
        setPlanError(err instanceof Error ? err.message : 'Failed to generate study plan.');
      } finally {
        setPlanLoading(false);
      }
    };

    const handleToggleTask = async (taskId: string) => {
      if (!activePlan || togglingTaskId) return;
      setPlanError(null);
      setTogglingTaskId(taskId);
      try {
        const updatedTasks = activePlan.tasks.map((t) =>
          t.id === taskId ? { ...t, completed: !t.completed } : t
        );
        await onSaveStudyPlan(
          {
            subjects: activePlan.subjects,
            examinationDate: activePlan.examinationDate,
            dailyMinutes: activePlan.dailyMinutes,
            scheduleSummary: activePlan.scheduleSummary,
            tasks: updatedTasks,
          },
          activePlan.id
        );

        const newlyCompleted = updatedTasks.find((t) => t.id === taskId && t.completed);
        if (newlyCompleted && !progress.completedTopics.includes(newlyCompleted.topic)) {
          await onSaveProgress({
            ...progress,
            completedTopics: [...progress.completedTopics, newlyCompleted.topic],
          });
        }
      } catch (err) {
        setPlanError(err instanceof Error ? err.message : 'Unable to update task completion.');
      } finally {
        setTogglingTaskId(null);
      }
    };

    return (
      <div className="w-full max-w-4xl mx-auto p-3.5 sm:p-6 rounded-2xl dark:bg-[#141520]/90 bg-white/95 backdrop-blur-md border dark:border-[#26283d] border-slate-200 shadow-2xl space-y-5 min-w-0">
        {headerBar(
          'Adaptive Study Planner',
          'Agent 3 builds daily schedules from your subjects, exam dates, and weak topics'
        )}

        {progress.plannerNotification && (
          <div className="p-3.5 rounded-xl dark:bg-purple-950/40 bg-purple-50 border dark:border-purple-500/40 border-purple-200 text-xs dark:text-purple-200 text-purple-900 flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Agent Coordination Notice</p>
              <p className="mt-0.5 leading-relaxed">{progress.plannerNotification}</p>
            </div>
          </div>
        )}

        <form
          onSubmit={(e) => void handleGeneratePlan(e)}
          className="p-4 rounded-xl dark:bg-[#0e0f17] bg-slate-50 border dark:border-[#282a3e] border-slate-200 space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase dark:text-gray-400 text-slate-500 mb-1">
                Subjects (comma-separated)
              </label>
              <input
                type="text"
                value={planSubjects}
                onChange={(e) => {
                  planFormDirtyRef.current = true;
                  setPlanSubjects(e.target.value);
                }}
                placeholder="Computer Networks, Calculus III"
                required
                className="w-full px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase dark:text-gray-400 text-slate-500 mb-1">
                Target Topics (optional)
              </label>
              <input
                type="text"
                value={planTopics}
                onChange={(e) => setPlanTopics(e.target.value)}
                placeholder="TCP Congestion, CIDR Subnetting"
                className="w-full px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-[10px] font-bold uppercase dark:text-gray-400 text-slate-500 mb-1">
                Exam Date (optional)
              </label>
              <input
                type="date"
                value={planExamDate}
                onChange={(e) => {
                  planFormDirtyRef.current = true;
                  setPlanExamDate(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase dark:text-gray-400 text-slate-500 mb-1">
                Daily Study Time
              </label>
              <select
                value={planDailyMins}
                onChange={(e) => {
                  planFormDirtyRef.current = true;
                  setPlanDailyMins(Number(e.target.value));
                }}
                className="w-full px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
              >
                <option value={30}>30 minutes / day</option>
                <option value={60}>60 minutes / day</option>
                <option value={90}>90 minutes / day</option>
                <option value={120}>120 minutes / day</option>
                <option value={180}>180 minutes / day</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={planLoading}
              className="purple-glow-btn px-4 py-2 rounded-lg text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {planLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CalendarCheck className="w-4 h-4" />
              )}
              <span>{activePlan ? 'Regenerate Plan' : 'Generate Plan'}</span>
            </button>
          </div>

          {planError && (
            <p role="alert" className="text-rose-400 text-[11px]">
              {planError}
            </p>
          )}
        </form>

        {activePlan ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold dark:text-white text-slate-900">
                  Current Roadmap ({completionPct}% Complete)
                </span>
                <span className="text-[11px] dark:text-purple-300 text-purple-700 tabular-nums">
                  {remainingCount} unfinished task{remainingCount === 1 ? '' : 's'}
                </span>
              </div>
              <div className="h-2 w-full rounded-full dark:bg-[#0e0f17] bg-slate-200 overflow-hidden">
                <div
                  className="h-full bg-purple-500 transition-all duration-300"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
              <p className="text-xs dark:text-gray-300 text-slate-600 leading-relaxed">
                {activePlan.scheduleSummary}
              </p>
            </div>

            <div className="space-y-2">
              {activePlan.tasks.map((task) => (
                <div
                  key={task.id}
                  className={`p-3.5 rounded-xl border transition flex items-start justify-between gap-3 ${
                    task.completed
                      ? 'dark:bg-[#12131d]/70 bg-slate-100/70 dark:border-emerald-500/30 border-emerald-300 opacity-80'
                      : 'dark:bg-[#181926] bg-white dark:border-[#2a2c40] border-slate-200'
                  }`}
                >
                  <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={task.completed}
                      onChange={() => void handleToggleTask(task.id)}
                      className="mt-1 accent-purple-500 w-4 h-4 shrink-0"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-bold dark:text-purple-300 text-purple-700">
                          {task.day} • {task.timeSlot}
                        </span>
                        <span className="px-1.5 py-0.5 rounded dark:bg-[#0e0f17] bg-slate-100 text-[10px] dark:text-gray-300 text-slate-700">
                          {task.subject}
                        </span>
                        {task.priority === 'high' && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 dark:text-rose-300 text-rose-800 text-[10px] uppercase">
                            Priority
                          </span>
                        )}
                      </div>
                      <p
                        className={`text-xs font-semibold ${
                          task.completed
                            ? 'line-through dark:text-gray-400 text-slate-500'
                            : 'dark:text-white text-slate-900'
                        }`}
                      >
                        {task.topic} ({task.durationMinutes} min)
                      </p>
                      {task.reason && (
                        <p className="text-[11px] dark:text-gray-400 text-slate-500">
                          {task.reason}
                        </p>
                      )}
                    </div>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      onStartTopicChat(
                        task.subject,
                        `Help me study "${task.topic}" in ${task.subject} step by step.`
                      )
                    }
                    className="px-2.5 py-1 rounded-lg dark:bg-purple-950/60 bg-purple-100 dark:text-purple-200 text-purple-800 text-[11px] shrink-0 hover:border-purple-400 border border-transparent"
                  >
                    Study →
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="p-6 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 text-center text-xs dark:text-gray-400 text-slate-500">
            No study plan yet. Enter your subjects and daily time above to generate your personalized roadmap.
          </div>
        )}
      </div>
    );
  }

  // ---------------- EXAM PREP & DIAGNOSTIC ASSESSMENT (Agents 1 & 4) ----------------
  if (section === 'exams') {
    const handleGenerateDiagnostic = async (e: React.FormEvent) => {
      e.preventDefault();
      setExamError(null);
      setDiagResult(null);
      setGenLoading(true);
      try {
        const res = await authorizedPost<{
          subject: string;
          questions: DiagnosticQuestion[];
        }>('/api/agents/assessment/generate', {
          studentContext: buildStudentContextPayload(profile, learningProfile),
          subject: subjectInput.trim() || 'Computer Networks',
          questionCount: diagCount,
        });
        setDiagQuestions(res.questions);
        setDiagAnswers({});
      } catch (err) {
        setExamError(err instanceof Error ? err.message : 'Failed to generate diagnostic.');
      } finally {
        setGenLoading(false);
      }
    };

    const handleSubmitDiagnostic = async () => {
      if (diagSubmitInFlightRef.current || evalLoading) return;
      diagSubmitInFlightRef.current = true;
      setExamError(null);
      setEvalLoading(true);
      try {
        const orderedAnswers = diagQuestions.map((_, i) => diagAnswers[i] ?? -1);
        const existingAttempts = [
          ...assessments.map((a) => ({
            subject: a.subject,
            score: a.score,
            weakTopics: a.weaknesses,
          })),
          ...examAttempts.map((e) => ({
            subject: e.subject,
            score: e.score,
            weakTopics: e.weakTopics,
          })),
        ];

        const res = await authorizedPost<{
          evaluation: {
            subject: string;
            score: number;
            understandingLevel: string;
            strengths: string[];
            weaknesses: string[];
            summary: string;
            recommendedFocus: string;
          };
          progressUpdate: {
            subjectPerformance: Record<string, number>;
            weakTopics: string[];
            recommendations: string[];
            notifyPlanner: boolean;
            plannerDirective: string;
          };
          adaptedStudyPlan: {
            subjects: string[];
            examinationDate: string;
            dailyMinutes: number;
            scheduleSummary: string;
            tasks: StudyPlanRecord['tasks'];
          } | null;
          agentLog: string[];
        }>('/api/agents/assessment/evaluate', {
          studentContext: buildStudentContextPayload(profile, learningProfile),
          subject: subjectInput.trim() || 'Computer Networks',
          questions: diagQuestions,
          answers: orderedAnswers,
          existingAttempts,
          completedTopics: progress.completedTopics,
          activeStudyPlan: activePlan
            ? {
                subjects: activePlan.subjects,
                examinationDate: activePlan.examinationDate,
                dailyMinutes: activePlan.dailyMinutes,
                tasks: activePlan.tasks,
              }
            : undefined,
        });

        await onSaveAssessment({
          subject: res.evaluation.subject,
          questions: diagQuestions,
          answers: orderedAnswers,
          score: res.evaluation.score,
          strengths: res.evaluation.strengths,
          weaknesses: res.evaluation.weaknesses,
          summary: res.evaluation.summary,
        });

        await onSaveLearningProfile({
          educationLevel: profile.educationLevel,
          strengths: Array.from(
            new Set([...learningProfile.strengths, ...res.evaluation.strengths])
          ),
          weaknesses: Array.from(new Set(res.progressUpdate.weakTopics)),
          recommendedFocus: res.evaluation.recommendedFocus,
        });

        await onSaveProgress({
          ...progress,
          totalStudySessions: progress.totalStudySessions + 1,
          subjectPerformance: {
            ...progress.subjectPerformance,
            ...res.progressUpdate.subjectPerformance,
          },
          weakTopics: res.progressUpdate.weakTopics,
          recommendations: res.progressUpdate.recommendations,
          plannerNotification: res.progressUpdate.plannerDirective || '',
        });

        if (res.adaptedStudyPlan) {
          await onSaveStudyPlan(
            {
              subjects: res.adaptedStudyPlan.subjects,
              examinationDate: res.adaptedStudyPlan.examinationDate,
              dailyMinutes: res.adaptedStudyPlan.dailyMinutes,
              scheduleSummary: res.adaptedStudyPlan.scheduleSummary,
              tasks: res.adaptedStudyPlan.tasks,
            },
            activePlan?.id
          );
        }

        setDiagResult({
          ...res.evaluation,
          agentLog: res.agentLog,
        });
      } catch (err) {
        setExamError(err instanceof Error ? err.message : 'Diagnostic evaluation failed.');
      } finally {
        diagSubmitInFlightRef.current = false;
        setEvalLoading(false);
      }
    };

    const handleGenerateExam = async (e: React.FormEvent) => {
      e.preventDefault();
      setExamError(null);
      setExamResult(null);
      setCardsSaved(false);
      setGenLoading(true);
      try {
        const res = await authorizedPost<{
          subject: string;
          topic: string;
          mode: 'quiz' | 'mock-exam';
          durationMinutes: number;
          questions: ExamQuestion[];
          revisionNotes: string;
          flashcards: Array<{ front: string; back: string }>;
        }>('/api/agents/exam/generate', {
          studentContext: buildStudentContextPayload(profile, learningProfile),
          subject: subjectInput.trim() || 'Computer Networks',
          topic: topicInput.trim(),
          mode: examMode,
          durationMinutes: examMode === 'mock-exam' ? 30 : 10,
        });
        setExamQuestions(res.questions);
        setExamAnswers({});
        setExamMeta({
          subject: res.subject,
          topic: res.topic,
          mode: res.mode,
          durationMinutes: res.durationMinutes,
          revisionNotes: res.revisionNotes,
          flashcards: res.flashcards,
        });
        setSecondsLeft(res.durationMinutes * 60);
        setTimerActive(true);
      } catch (err) {
        setExamError(err instanceof Error ? err.message : 'Failed to generate exam.');
      } finally {
        setGenLoading(false);
      }
    };

    const handleSubmitExam = async () => {
      if (!examMeta || examSubmitInFlightRef.current || evalLoading) return;
      examSubmitInFlightRef.current = true;
      setTimerActive(false);
      setExamError(null);
      setEvalLoading(true);
      try {
        const orderedAnswers = examQuestions.map((q, i) => {
          const val = examAnswers[i];
          if (q.type === 'mcq') return typeof val === 'number' ? val : -1;
          return typeof val === 'string' ? val : '';
        });

        const existingAttempts = [
          ...assessments.map((a) => ({
            subject: a.subject,
            score: a.score,
            weakTopics: a.weaknesses,
          })),
          ...examAttempts.map((e) => ({
            subject: e.subject,
            score: e.score,
            weakTopics: e.weakTopics,
          })),
        ];

        const res = await authorizedPost<{
          examEvaluation: {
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
          };
          progressUpdate: {
            subjectPerformance: Record<string, number>;
            weakTopics: string[];
            recommendations: string[];
            notifyPlanner: boolean;
            plannerDirective: string;
          };
          adaptedStudyPlan: {
            subjects: string[];
            examinationDate: string;
            dailyMinutes: number;
            scheduleSummary: string;
            tasks: StudyPlanRecord['tasks'];
          } | null;
          agentLog: string[];
        }>('/api/agents/exam/evaluate', {
          studentContext: buildStudentContextPayload(profile, learningProfile),
          subject: examMeta.subject,
          questions: examQuestions,
          answers: orderedAnswers,
          existingAttempts,
          completedTopics: progress.completedTopics,
          activeStudyPlan: activePlan
            ? {
                subjects: activePlan.subjects,
                examinationDate: activePlan.examinationDate,
                dailyMinutes: activePlan.dailyMinutes,
                tasks: activePlan.tasks,
              }
            : undefined,
        });

        await onSaveExamAttempt({
          subject: examMeta.subject,
          topic: examMeta.topic,
          mode: examMeta.mode,
          durationMinutes: examMeta.durationMinutes,
          questions: examQuestions,
          answers: orderedAnswers,
          score: res.examEvaluation.score,
          totalPoints: res.examEvaluation.totalPoints,
          weakTopics: res.examEvaluation.weakTopics,
          feedback: res.examEvaluation.feedback,
        });

        await onSaveLearningProfile({
          ...learningProfile,
          weaknesses: Array.from(new Set(res.progressUpdate.weakTopics)),
          recommendedFocus:
            res.progressUpdate.recommendations[0] || learningProfile.recommendedFocus,
        });

        await onSaveProgress({
          ...progress,
          totalStudySessions: progress.totalStudySessions + 1,
          subjectPerformance: {
            ...progress.subjectPerformance,
            ...res.progressUpdate.subjectPerformance,
          },
          weakTopics: res.progressUpdate.weakTopics,
          recommendations: res.progressUpdate.recommendations,
          plannerNotification: res.progressUpdate.plannerDirective || '',
        });

        if (res.adaptedStudyPlan) {
          await onSaveStudyPlan(
            {
              subjects: res.adaptedStudyPlan.subjects,
              examinationDate: res.adaptedStudyPlan.examinationDate,
              dailyMinutes: res.adaptedStudyPlan.dailyMinutes,
              scheduleSummary: res.adaptedStudyPlan.scheduleSummary,
              tasks: res.adaptedStudyPlan.tasks,
            },
            activePlan?.id
          );
        }

        setExamResult({
          ...res.examEvaluation,
          agentLog: res.agentLog,
        });
      } catch (err) {
        setExamError(err instanceof Error ? err.message : 'Exam grading failed.');
      } finally {
        examSubmitInFlightRef.current = false;
        setEvalLoading(false);
      }
    };

    return (
      <div className="w-full max-w-4xl mx-auto p-3.5 sm:p-6 rounded-2xl dark:bg-[#141520]/90 bg-white/95 backdrop-blur-md border dark:border-[#26283d] border-slate-200 shadow-2xl space-y-5 min-w-0">
        {headerBar(
          'Exam Prep & Diagnostic Center',
          'Agent 1 diagnoses weak areas & Agent 4 runs timed quizzes, mock exams, and flashcards'
        )}

        {/* Sub-tab toggle */}
        <div className="grid grid-cols-1 sm:inline-flex w-full sm:w-auto gap-1 rounded-xl dark:bg-[#0e0f17] bg-slate-100 p-1 border dark:border-[#282a3e] border-slate-200 text-xs">
          <button
            type="button"
            onClick={() => setExamTab('exam')}
            className={`min-h-[40px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-lg font-semibold transition text-center ${
              examTab === 'exam'
                ? 'bg-purple-600 text-white shadow'
                : 'dark:text-gray-400 text-slate-600'
            }`}
          >
            Quiz &amp; Mock Exam (Agent 4)
          </button>
          <button
            type="button"
            onClick={() => setExamTab('diagnostic')}
            className={`min-h-[40px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-lg font-semibold transition text-center ${
              examTab === 'diagnostic'
                ? 'bg-purple-600 text-white shadow'
                : 'dark:text-gray-400 text-slate-600'
            }`}
          >
            Diagnostic Assessment (Agent 1)
          </button>
        </div>

        {examError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs"
          >
            {examError}
          </div>
        )}

        {examTab === 'diagnostic' ? (
          <div className="space-y-4">
            <form
              onSubmit={(e) => void handleGenerateDiagnostic(e)}
              className="p-4 rounded-xl dark:bg-[#0e0f17] bg-slate-50 border dark:border-[#282a3e] border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end text-xs"
            >
              <div>
                <label className="block text-[10px] font-bold uppercase dark:text-gray-400 text-slate-500 mb-1">
                  Subject
                </label>
                <input
                  type="text"
                  required
                  value={subjectInput}
                  onChange={(e) => {
                    subjectDirtyRef.current = true;
                    setSubjectInput(e.target.value);
                  }}
                  placeholder="Computer Networks"
                  className="w-full px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase dark:text-gray-400 text-slate-500 mb-1">
                  Question Count
                </label>
                <select
                  value={diagCount}
                  onChange={(e) => setDiagCount(Number(e.target.value) as 3 | 5)}
                  className="w-full px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
                >
                  <option value={3}>3 Quick Questions</option>
                  <option value={5}>5 Comprehensive Questions</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={genLoading}
                className="purple-glow-btn px-4 py-2 rounded-lg text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {genLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Target className="w-4 h-4" />}
                <span>Start Diagnostic</span>
              </button>
            </form>

            {diagQuestions.length > 0 && (
              <div className="p-4 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 space-y-4">
                {diagQuestions.map((q, qIdx) => (
                  <div key={q.id || qIdx} className="space-y-2">
                    <p className="text-xs font-bold dark:text-white text-slate-900">
                      {qIdx + 1}. {q.question}{' '}
                      <span className="text-[10px] font-normal dark:text-purple-300 text-purple-700">
                        ({q.topic} · {q.difficulty})
                      </span>
                    </p>
                    <div className="space-y-1.5">
                      {q.options.map((opt, optIdx) => {
                        const selected = diagAnswers[qIdx] === optIdx;
                        const isCorrect = q.correctIndex === optIdx;
                        let style =
                          'dark:bg-[#0e0f17] bg-white dark:border-gray-700 border-slate-200 dark:text-gray-300 text-slate-700';
                        if (diagResult) {
                          if (isCorrect) style = 'dark:bg-emerald-950/60 bg-emerald-50 border-emerald-500 dark:text-emerald-200 text-emerald-900';
                          else if (selected) style = 'dark:bg-rose-950/60 bg-rose-50 border-rose-500 dark:text-rose-200 text-rose-900';
                        } else if (selected) {
                          style = 'dark:bg-purple-900/50 bg-purple-100 border-purple-500 dark:text-white text-purple-950 font-semibold';
                        }
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={Boolean(diagResult)}
                            onClick={() => setDiagAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))}
                            className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition ${style}`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    {diagResult && (
                      <p className="text-[11px] dark:text-purple-300 text-purple-800">
                        {q.explanation}
                      </p>
                    )}
                  </div>
                ))}

                {!diagResult ? (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={evalLoading || Object.keys(diagAnswers).length < diagQuestions.length}
                      onClick={() => void handleSubmitDiagnostic()}
                      className="purple-glow-btn px-4 py-2 rounded-lg text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-45"
                    >
                      {evalLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Evaluate &amp; Sync Learning Profile</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl dark:bg-[#0e0f17] bg-white border border-purple-500/40 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold dark:text-white text-slate-900">
                        Diagnostic Result: {diagResult.understandingLevel}
                      </span>
                      <span className="font-bold text-purple-400 tabular-nums">
                        {diagResult.score}%
                      </span>
                    </div>
                    <p className="dark:text-gray-300 text-slate-600">{diagResult.summary}</p>
                    {diagResult.weaknesses.length > 0 && (
                      <p className="text-[11px] dark:text-amber-300 text-amber-800">
                        Focus Areas: {diagResult.weaknesses.join(', ')}
                      </p>
                    )}
                    <div className="pt-2 border-t dark:border-gray-800 border-slate-200 space-y-1">
                      {diagResult.agentLog.map((line, i) => (
                        <p key={i} className="text-[10px] dark:text-emerald-300 text-emerald-700">
                          • {line}
                        </p>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {assessments.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider dark:text-gray-400 text-slate-500">
                  Past Diagnostic Assessments ({assessments.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {assessments.slice(0, 4).map((a) => (
                    <div
                      key={a.id}
                      className="p-3 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span className="dark:text-white text-slate-900">{a.subject}</span>
                        <span className="text-purple-400 tabular-nums">{a.score}%</span>
                      </div>
                      <p className="text-[11px] dark:text-gray-400 text-slate-500 line-clamp-2">
                        {a.summary}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <form
              onSubmit={(e) => void handleGenerateExam(e)}
              className="p-3.5 sm:p-4 rounded-xl dark:bg-[#0e0f17] bg-slate-50 border dark:border-[#282a3e] border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end text-xs"
            >
              <div>
                <label className="block text-[10px] font-bold uppercase dark:text-gray-400 text-slate-500 mb-1">
                  Subject
                </label>
                <input
                  type="text"
                  required
                  value={subjectInput}
                  onChange={(e) => {
                    subjectDirtyRef.current = true;
                    setSubjectInput(e.target.value);
                  }}
                  className="w-full px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase dark:text-gray-400 text-slate-500 mb-1">
                  Topic Focus
                </label>
                <input
                  type="text"
                  value={topicInput}
                  onChange={(e) => setTopicInput(e.target.value)}
                  placeholder="Optional topic"
                  className="w-full px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase dark:text-gray-400 text-slate-500 mb-1">
                  Mode
                </label>
                <select
                  value={examMode}
                  onChange={(e) => setExamMode(e.target.value as 'quiz' | 'mock-exam')}
                  className="w-full px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
                >
                  <option value="quiz">Quick Quiz (10 min)</option>
                  <option value="mock-exam">Mock Exam (30 min)</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={genLoading}
                className="purple-glow-btn px-4 py-2 rounded-lg text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {genLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ClipboardCheck className="w-4 h-4" />}
                <span>Generate Paper</span>
              </button>
            </form>

            {examMeta && examQuestions.length > 0 && (
              <div className="space-y-4">
                <div className="p-4 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b dark:border-white/10 border-slate-200">
                    <div>
                      <h3 className="text-sm font-bold dark:text-white text-slate-900">
                        {examMeta.subject} · {examMeta.mode === 'mock-exam' ? 'Timed Mock Exam' : 'Practice Quiz'}
                      </h3>
                      <p className="text-[11px] dark:text-gray-400 text-slate-500">
                        {examMeta.topic || 'Core Syllabus Coverage'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 px-3 py-1 rounded-lg dark:bg-[#0e0f17] bg-white border dark:border-purple-500/30 border-purple-200 text-xs font-bold dark:text-purple-300 text-purple-700 tabular-nums">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{formatCountdown(secondsLeft)}</span>
                    </div>
                  </div>

                  {examQuestions.map((q, qIdx) => {
                    const qfb = examResult?.questionFeedback.find((f) => f.questionId === q.id);
                    return (
                      <div key={q.id || qIdx} className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold dark:text-white text-slate-900">
                            {qIdx + 1}. {q.question}
                          </p>
                          <span className="text-[10px] dark:text-purple-300 text-purple-700 shrink-0 tabular-nums">
                            {q.points} pts · {q.type}
                          </span>
                        </div>

                        {q.type === 'mcq' && q.options ? (
                          <div className="space-y-1.5">
                            {q.options.map((opt, optIdx) => {
                              const picked = examAnswers[qIdx] === optIdx;
                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  disabled={Boolean(examResult)}
                                  onClick={() =>
                                    setExamAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))
                                  }
                                  className={`w-full min-h-[44px] sm:min-h-0 text-left px-3 py-2 rounded-lg border text-xs transition [overflow-wrap:anywhere] ${
                                    picked
                                      ? 'dark:bg-purple-900/50 bg-purple-100 border-purple-500 dark:text-white text-purple-950 font-semibold'
                                      : 'dark:bg-[#0e0f17] bg-white dark:border-gray-700 border-slate-200 dark:text-gray-300 text-slate-700'
                                  }`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <textarea
                            rows={q.type === 'long-answer' ? 4 : 2}
                            disabled={Boolean(examResult)}
                            value={typeof examAnswers[qIdx] === 'string' ? (examAnswers[qIdx] as string) : ''}
                            onChange={(e) =>
                              setExamAnswers((prev) => ({ ...prev, [qIdx]: e.target.value }))
                            }
                            placeholder="Write your structured answer..."
                            className="w-full p-2.5 rounded-lg dark:bg-[#0e0f17] bg-white border dark:border-gray-700 border-slate-300 text-xs dark:text-white text-slate-900"
                          />
                        )}

                        {qfb && (
                          <div className="p-2.5 rounded-lg dark:bg-[#0e0f17] bg-white border dark:border-purple-500/25 border-purple-200 text-[11px] space-y-1">
                            <p
                              className={
                                qfb.correct
                                  ? 'dark:text-emerald-400 text-emerald-700 font-semibold'
                                  : 'dark:text-amber-300 text-amber-800 font-semibold'
                              }
                            >
                              {qfb.earnedPoints}/{qfb.maxPoints} pts — {qfb.comment}
                            </p>
                            <p className="dark:text-gray-400 text-slate-600">
                              Model answer: {q.modelAnswer}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {!examResult ? (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={evalLoading}
                        onClick={() => void handleSubmitExam()}
                        className="purple-glow-btn px-4 py-2 rounded-lg text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50"
                      >
                        {evalLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Submit &amp; Grade Exam</span>
                      </button>
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl dark:bg-[#0e0f17] bg-white border border-purple-500/40 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold dark:text-white text-slate-900">
                          Exam Grade ({examResult.earnedPoints}/{examResult.totalPoints} pts)
                        </span>
                        <span className="font-bold text-purple-400 tabular-nums">
                          {examResult.score}%
                        </span>
                      </div>
                      <p className="dark:text-gray-300 text-slate-600">{examResult.feedback}</p>
                      <div className="pt-2 border-t dark:border-gray-800 border-slate-200 space-y-1">
                        {examResult.agentLog.map((line, i) => (
                          <p key={i} className="text-[10px] dark:text-emerald-300 text-emerald-700">
                            • {line}
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Revision Notes & Interactive Flashcards */}
                {(examMeta.revisionNotes || examMeta.flashcards.length > 0) && (
                  <div className="p-4 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold dark:text-white text-slate-900">
                        Revision Summary &amp; Flashcards
                      </span>
                      {examMeta.flashcards.length > 0 && (
                        <button
                          type="button"
                          disabled={cardsSaved}
                          onClick={async () => {
                            await onSaveArtifact({
                              title: `${examMeta.subject} Exam Flashcards`,
                              kind: 'flashcards',
                              subject: examMeta.subject,
                              content: examMeta.revisionNotes,
                              cards: examMeta.flashcards,
                            });
                            setCardsSaved(true);
                          }}
                          className="px-2.5 py-1 rounded-lg dark:bg-purple-950/60 bg-purple-100 border dark:border-purple-500/30 border-purple-300 dark:text-purple-200 text-purple-900 text-[11px] flex items-center gap-1"
                        >
                          <BookmarkPlus className="w-3 h-3" />
                          <span>{cardsSaved ? 'Saved to Artifacts' : 'Save Flashcards'}</span>
                        </button>
                      )}
                    </div>

                    {examMeta.revisionNotes && (
                      <div className="dark:text-gray-200 text-slate-700 text-xs leading-relaxed space-y-2 chat-prose">
                        <ReactMarkdown
                          components={{
                            a: ({ href, children }: { href?: string; children?: React.ReactNode }) => {
                              const safeHref = sanitizeMarkdownHref(href);
                              if (!safeHref) {
                                return <span className="dark:text-purple-300 text-purple-700">{children}</span>;
                              }
                              const isExternal = safeHref.startsWith('http://') || safeHref.startsWith('https://');
                              return (
                                <a
                                  href={safeHref}
                                  target={isExternal ? '_blank' : undefined}
                                  rel={isExternal ? 'noopener noreferrer' : undefined}
                                  className="underline decoration-purple-400/60 hover:decoration-purple-400 dark:text-purple-300 text-purple-700"
                                >
                                  {children}
                                </a>
                              );
                            },
                            code: ({ className, children }: { className?: string; children?: React.ReactNode }) => {
                              const codeText = String(children).replace(/\n$/, '');
                              const isBlock = Boolean(className) || codeText.includes('\n');
                              const lang = className?.replace('language-', '').trim().toLowerCase() || '';
                              if (isBlock && lang === 'mermaid') {
                                return (
                                  <React.Suspense
                                    fallback={
                                      <div className="p-3 rounded-lg border dark:border-purple-500/20 border-slate-200 text-xs dark:text-purple-300 text-purple-700">
                                        Loading diagram renderer...
                                      </div>
                                    }
                                  >
                                    <LazyDiagramBlock code={codeText} theme={theme} />
                                  </React.Suspense>
                                );
                              }
                              if (!isBlock) {
                                return (
                                  <code className="px-1.5 py-0.5 rounded dark:bg-[#0e0f17] bg-slate-200 dark:text-purple-300 text-purple-800 font-mono">
                                    {children}
                                  </code>
                                );
                              }
                              return (
                                <pre className="p-3 rounded-lg dark:bg-[#0b0c12] bg-slate-900 text-gray-100 overflow-x-auto font-mono text-[11px]">
                                  <code>{codeText}</code>
                                </pre>
                              );
                            },
                          }}
                        >
                          {examMeta.revisionNotes}
                        </ReactMarkdown>
                      </div>
                    )}

                    {examMeta.flashcards.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {examMeta.flashcards.map((card, idx) => {
                          const flipped = Boolean(flippedCard[idx]);
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() =>
                                setFlippedCard((prev) => ({ ...prev, [idx]: !prev[idx] }))
                              }
                              className="text-left p-3 rounded-xl dark:bg-[#0e0f17] bg-white border dark:border-purple-500/25 border-purple-200 hover:border-purple-400 transition min-h-[88px]"
                            >
                              <span className="text-[10px] uppercase tracking-wider dark:text-purple-400 text-purple-600 font-bold">
                                {flipped ? 'Answer' : `Flashcard ${idx + 1} · Tap to Flip`}
                              </span>
                              <p className="text-xs dark:text-gray-200 text-slate-800 mt-1">
                                {flipped ? card.back : card.front}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {examAttempts.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider dark:text-gray-400 text-slate-500">
                  Recent Exam Attempts ({examAttempts.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {examAttempts.slice(0, 4).map((ex) => (
                    <div
                      key={ex.id}
                      className="p-3 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span className="dark:text-white text-slate-900">
                          {ex.subject} ({ex.mode})
                        </span>
                        <span className="text-purple-400 tabular-nums">{ex.score}%</span>
                      </div>
                      <p className="text-[11px] dark:text-gray-400 text-slate-500 line-clamp-2">
                        {ex.feedback}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ---------------- MY PROGRESS (Agent 5) ----------------
  const merged = buildProgressSnapshot({
    existing: progress,
    assessments,
    examAttempts,
    studyPlans,
  });
  const planCompletion = computeStudyPlanCompletionPct(activePlan);

  const handleSyncProgress = async () => {
    setProgressError(null);
    setProgressLoading(true);
    try {
      const attempts = [
        ...assessments.map((a) => ({
          subject: a.subject,
          score: a.score,
          weakTopics: a.weaknesses,
        })),
        ...examAttempts.map((e) => ({
          subject: e.subject,
          score: e.score,
          weakTopics: e.weakTopics,
        })),
      ];

      const res = await authorizedPost<{
        subjectPerformance: Record<string, number>;
        weakTopics: string[];
        recommendations: string[];
        notifyPlanner: boolean;
        plannerDirective: string;
      }>('/api/agents/progress/evaluate', {
        studentContext: buildStudentContextPayload(profile, learningProfile),
        completedTopics: merged.completedTopics,
        attempts,
        studyPlanCompletionPct: planCompletion,
      });

      await onSaveProgress({
        ...merged,
        subjectPerformance: {
          ...merged.subjectPerformance,
          ...res.subjectPerformance,
        },
        weakTopics: res.weakTopics,
        recommendations: res.recommendations,
        plannerNotification: res.notifyPlanner ? res.plannerDirective : '',
      });
    } catch (err) {
      setProgressError(err instanceof Error ? err.message : 'Progress evaluation failed.');
    } finally {
      setProgressLoading(false);
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto p-3.5 sm:p-6 rounded-2xl dark:bg-[#141520]/90 bg-white/95 backdrop-blur-md border dark:border-[#26283d] border-slate-200 shadow-2xl space-y-5 min-w-0">
      {headerBar(
        'Progress & Mastery Analytics',
        'Agent 5 evaluates performance history, identifies weak topics, and coordinates study plans'
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] dark:text-gray-400 text-slate-500">
          {assessments.length} diagnostic(s) · {examAttempts.length} exam attempt(s)
        </span>
        <button
          type="button"
          disabled={progressLoading}
          onClick={() => void handleSyncProgress()}
          className="min-h-[40px] sm:min-h-0 purple-glow-btn px-3.5 py-2 rounded-xl text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
        >
          {progressLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>Sync &amp; Analyze Progress</span>
        </button>
      </div>

      {progressError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs"
        >
          {progressError}
        </div>
      )}

      {merged.plannerNotification && (
        <div className="p-3.5 rounded-xl dark:bg-purple-950/40 bg-purple-50 border dark:border-purple-500/40 border-purple-200 text-xs dark:text-purple-200 text-purple-900 flex items-start gap-2.5">
          <Sparkles className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-bold">Planner Directive</p>
            <p className="mt-0.5 [overflow-wrap:anywhere]">{merged.plannerNotification}</p>
          </div>
        </div>
      )}

      {/* Top KPI Grid */}
      <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        <div className="p-3 sm:p-3.5 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200">
          <div className="flex items-center justify-between text-[10px] uppercase dark:text-gray-400 text-slate-500 font-bold gap-1">
            <span className="truncate">Study Sessions</span>
            <BarChart3 className="w-3.5 h-3.5 text-purple-400 shrink-0" />
          </div>
          <p className="text-lg font-bold dark:text-white text-slate-900 mt-1 tabular-nums">
            {merged.totalStudySessions}
          </p>
        </div>
        <div className="p-3 sm:p-3.5 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200">
          <div className="flex items-center justify-between text-[10px] uppercase dark:text-gray-400 text-slate-500 font-bold gap-1">
            <span className="truncate">Topics Mastered</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          </div>
          <p className="text-lg font-bold dark:text-white text-slate-900 mt-1 tabular-nums">
            {merged.completedTopics.length}
          </p>
        </div>
        <div className="p-3 sm:p-3.5 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200">
          <div className="flex items-center justify-between text-[10px] uppercase dark:text-gray-400 text-slate-500 font-bold gap-1">
            <span className="truncate">Streak</span>
            <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          </div>
          <p className="text-lg font-bold dark:text-white text-slate-900 mt-1 tabular-nums">
            {merged.learningStreakDays} day{merged.learningStreakDays === 1 ? '' : 's'}
          </p>
        </div>
        <div className="p-3 sm:p-3.5 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200">
          <div className="flex items-center justify-between text-[10px] uppercase dark:text-gray-400 text-slate-500 font-bold gap-1">
            <span className="truncate">Plan Progress</span>
            <Award className="w-3.5 h-3.5 text-purple-400 shrink-0" />
          </div>
          <p className="text-lg font-bold dark:text-white text-slate-900 mt-1 tabular-nums">
            {planCompletion}%
          </p>
        </div>
      </div>

      {/* Subject Performance */}
      <div className="p-4 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 space-y-3">
        <h3 className="text-xs font-bold dark:text-white text-slate-900">
          Subject-wise Performance
        </h3>
        {Object.keys(merged.subjectPerformance).length === 0 ? (
          <p className="text-xs dark:text-gray-400 text-slate-500">
            Complete a diagnostic assessment or practice quiz in Exam Prep to populate subject mastery scores.
          </p>
        ) : (
          <div className="space-y-2.5">
            {Object.entries(merged.subjectPerformance).map(([subj, score]) => (
              <div key={subj} className="space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="dark:text-gray-200 text-slate-800">{subj}</span>
                  <span className="font-bold text-purple-400 tabular-nums">{score}%</span>
                </div>
                <div className="h-2 w-full rounded-full dark:bg-[#0e0f17] bg-slate-200 overflow-hidden">
                  <div
                    className="h-full bg-purple-500 transition-all duration-300"
                    style={{ width: `${Math.max(0, Math.min(100, score))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Weak Topics + Recommendations */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 space-y-2.5">
          <h3 className="text-xs font-bold dark:text-white text-slate-900">
            Topics Needing Attention
          </h3>
          {merged.weakTopics.length === 0 ? (
            <p className="text-xs dark:text-gray-400 text-slate-500">
              No weak topics flagged yet.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {merged.weakTopics.map((topic) => (
                <button
                  key={topic}
                  type="button"
                  onClick={() =>
                    onStartTopicChat(
                      profile.subjects[0] || 'General Studies',
                      `Explain "${topic}" from first principles and give me 2 practice examples.`
                    )
                  }
                  className="px-2.5 py-1 rounded-lg dark:bg-amber-950/40 bg-amber-50 border border-amber-500/40 text-[11px] dark:text-amber-200 text-amber-900 hover:border-purple-400 transition"
                >
                  {topic} → Study
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 space-y-2.5">
          <h3 className="text-xs font-bold dark:text-white text-slate-900">
            AI Recommendations
          </h3>
          {merged.recommendations.length === 0 ? (
            <p className="text-xs dark:text-gray-400 text-slate-500">
              Click &ldquo;Sync &amp; Analyze Progress&rdquo; after completing an assessment or chat session.
            </p>
          ) : (
            <ul className="space-y-1.5 text-xs dark:text-gray-300 text-slate-700 list-disc pl-4">
              {merged.recommendations.map((rec, i) => (
                <li key={i}>{rec}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {merged.historyPoints.length > 0 && (
        <div className="p-3.5 sm:p-4 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 space-y-3">
          <h3 className="text-xs font-bold dark:text-white text-slate-900">
            Recent Assessment &amp; Exam Trend
          </h3>
          <div className="overflow-x-auto pb-1">
            <div className="flex items-end gap-2 h-24 pt-2 min-w-[260px]">
              {merged.historyPoints.map((pt, idx) => (
                <div key={idx} className="flex-1 flex flex-col items-center gap-1 min-w-[44px]">
                  <span className="text-[10px] dark:text-purple-300 text-purple-700 tabular-nums">
                    {pt.score}%
                  </span>
                  <div
                    className="w-full max-w-[36px] rounded-t-md bg-purple-600/80 border border-purple-400/40"
                    style={{ height: `${Math.max(8, Math.round(pt.score * 0.55))}px` }}
                  />
                  <span className="text-[9px] dark:text-gray-400 text-slate-500 truncate w-full text-center">
                    {pt.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
