import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProgressSnapshot,
  computeIncompleteTaskCount,
  computeStudyPlanCompletionPct,
  filterWorkspaceArtifacts,
  filterWorkspaceChats,
  formatCountdown,
} from './tutorMetrics';

test('formatCountdown formats minutes and seconds with zero padding', () => {
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(65), '01:05');
  assert.equal(formatCountdown(1500), '25:00');
  assert.equal(formatCountdown(-12), '00:00');
});

test('study plan completion and incomplete counts compute accurately', () => {
  assert.equal(computeStudyPlanCompletionPct(null), 0);
  const plan = {
    id: 'p1',
    subjects: ['CS'],
    examinationDate: '2026-12-01',
    dailyMinutes: 60,
    scheduleSummary: 'Summary',
    tasks: [
      { id: 't1', day: 'Day 1', timeSlot: '18:00', subject: 'CS', topic: 'TCP', durationMinutes: 30, priority: 'high' as const, completed: true },
      { id: 't2', day: 'Day 2', timeSlot: '18:00', subject: 'CS', topic: 'UDP', durationMinutes: 30, priority: 'normal' as const, completed: false },
      { id: 't3', day: 'Day 3', timeSlot: '18:00', subject: 'CS', topic: 'DNS', durationMinutes: 30, priority: 'medium' as const, completed: false },
    ],
  };
  assert.equal(computeStudyPlanCompletionPct(plan), 33);
  assert.equal(computeIncompleteTaskCount(plan), 2);
});

test('workspace search filters chats and artifacts by title, subject, or preview', () => {
  const chats = [
    { id: 'c1', title: 'TCP Handshake', subject: 'Networks', timeAgo: '2m', updatedAt: 2, lastMessagePreview: 'SYN ACK' },
    { id: 'c2', title: 'Jacobians', subject: 'Calculus', timeAgo: '1h', updatedAt: 1, lastMessagePreview: 'spherical coords' },
  ];
  assert.equal(filterWorkspaceChats(chats, 'syn').length, 1);
  assert.equal(filterWorkspaceChats(chats, 'calculus')[0].id, 'c2');
  assert.equal(filterWorkspaceChats(chats, '').length, 2);

  const artifacts = [
    { id: 'a1', title: 'TCP Sheet', kind: 'cheatsheet' as const, subject: 'Networks', createdAt: 'Today', content: 'Window scaling' },
  ];
  assert.equal(filterWorkspaceArtifacts(artifacts, 'scaling').length, 1);
  assert.equal(filterWorkspaceArtifacts(artifacts, 'organic').length, 0);
});

test('buildProgressSnapshot aggregates assessments, exam attempts, and completed study tasks', () => {
  const snap = buildProgressSnapshot({
    existing: {
      totalStudySessions: 3,
      completedTopics: ['OSI'],
      subjectPerformance: {},
      learningStreakDays: 2,
      weakTopics: [],
      historyPoints: [],
      recommendations: [],
      plannerNotification: '',
    },
    assessments: [
      { id: 'a1', subject: 'Networks', score: 80, strengths: ['OSI'], weaknesses: ['BGP'], summary: 'Good', createdAtLabel: 'Today' },
    ],
    examAttempts: [
      { id: 'e1', subject: 'Networks', topic: 'TCP', mode: 'quiz', durationMinutes: 10, score: 60, totalPoints: 100, weakTopics: ['TCP'], feedback: 'Review', createdAtLabel: 'Today' },
    ],
    studyPlans: [
      {
        id: 'sp1',
        subjects: ['Networks'],
        examinationDate: '',
        dailyMinutes: 60,
        scheduleSummary: '',
        tasks: [
          { id: 't1', day: 'Day 1', timeSlot: '10:00', subject: 'Networks', topic: 'CIDR', durationMinutes: 30, priority: 'high', completed: true },
        ],
      },
    ],
  });

  assert.equal(snap.subjectPerformance.Networks, 70);
  assert.deepEqual(snap.completedTopics.sort(), ['CIDR', 'OSI']);
  assert.equal(snap.historyPoints.length, 2);
});
