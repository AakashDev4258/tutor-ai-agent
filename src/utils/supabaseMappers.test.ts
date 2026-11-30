import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatRelativeTime,
  mapAssessmentRow,
  mapConversationRow,
  mapExamAttemptRow,
  mapMessageRow,
  mapProfileAndPrefsFromRows,
  mapProgressRow,
  mapStudyPlanRow,
} from './supabaseMappers';
import { INITIAL_APPEARANCE, INITIAL_PLUGINS } from '../data/initialData';

test('formatRelativeTime formats minutes, hours, and days cleanly', () => {
  const now = new Date('2026-11-26T12:00:00Z').getTime();
  assert.equal(formatRelativeTime('2026-11-26T11:59:30Z', now).label, 'now');
  assert.equal(formatRelativeTime('2026-11-26T11:45:00Z', now).label, '15m');
  assert.equal(formatRelativeTime('2026-11-26T09:00:00Z', now).label, '3h');
  assert.equal(formatRelativeTime('2026-11-24T12:00:00Z', now).label, '2d');
});

test('mapProfileAndPrefsFromRows merges profile, preferences, and learningProfile defaults', () => {
  const mapped = mapProfileAndPrefsFromRows(
    {
      id: 'user-1',
      full_name: 'Ada Lovelace',
      email: 'ada@uni.edu',
      avatar_url: 'sb://profile-avatars/user-1/avatar.png',
      education_level: 'Graduate',
      preferred_language: 'English',
      learning_preferences: {
        subjects: ['Algorithms', 'Distributed Systems'],
        dailyGoalMinutes: 150,
        learningProfile: {
          educationLevel: 'Graduate',
          strengths: ['Graph Theory'],
          weaknesses: ['Paxos'],
          recommendedFocus: 'Review consensus invariants.',
        },
      },
      created_at: '2026-11-01T10:00:00Z',
    },
    {
      user_id: 'user-1',
      theme: 'light',
      accent_color: 'indigo',
      chat_wallpaper: 'custom',
      custom_wallpaper_url: 'sb://chat-wallpapers/user-1/wall.jpg',
      font_size: 'lg',
      chat_bubble_style: 'sharp',
      persona: 'Code Mentor',
      active_plugins: ['socratic', 'code'],
    },
    { uid: 'user-1' },
    INITIAL_APPEARANCE,
    INITIAL_PLUGINS
  );

  assert.equal(mapped.profile.name, 'Ada Lovelace');
  assert.equal(mapped.profile.educationLevel, 'Graduate');
  assert.equal(mapped.profile.persona, 'Code Mentor');
  assert.deepEqual(mapped.profile.subjects, ['Algorithms', 'Distributed Systems']);
  assert.equal(mapped.preferences.theme, 'light');
  assert.equal(mapped.preferences.accent, 'indigo');
  assert.equal(mapped.preferences.customWallpaperUrl, 'sb://chat-wallpapers/user-1/wall.jpg');
  assert.deepEqual(mapped.preferences.activePlugins, ['socratic', 'code']);
  assert.deepEqual(mapped.learningProfile.weaknesses, ['Paxos']);
});

test('mapConversationRow and mapMessageRow preserve sb:// attachment references', () => {
  const now = new Date('2026-11-26T12:00:00Z').getTime();
  const conv = mapConversationRow(
    {
      id: 'conv_1',
      title: 'TCP Review',
      subject: 'Computer Networks',
      pinned: true,
      project_id: 'proj_1',
      last_message_preview: 'AIMD decreases cwnd...',
      updated_at: '2026-11-26T11:50:00Z',
    },
    now
  );
  assert.equal(conv.timeAgo, '10m');
  assert.equal(conv.pinned, true);
  assert.equal(conv.projectId, 'proj_1');

  const msg = mapMessageRow({
    id: 'msg_1',
    conversation_id: 'conv_1',
    role: 'user',
    content: 'Check my notes',
    attachments: [
      {
        id: 'att_1',
        name: 'notes.pdf',
        mimeType: 'application/pdf',
        kind: 'pdf',
        storageUrl: 'sb://student-uploads/user-1/notes.pdf',
      },
    ],
    created_at: '2026-11-26T11:50:00Z',
  });
  assert.equal(msg.attachments?.[0].storageRef, 'sb://student-uploads/user-1/notes.pdf');
});

test('mapStudyPlanRow, mapAssessmentRow, mapExamAttemptRow, and mapProgressRow map snake_case fields', () => {
  const plan = mapStudyPlanRow({
    id: 'plan_1',
    subjects: ['Calculus III'],
    examination_date: '2026-12-15',
    daily_minutes: 120,
    tasks: [{ id: 't1', day: 'Mon', timeSlot: '6 PM', subject: 'Calculus III', topic: 'Stokes', durationMinutes: 45, priority: 'high', completed: false }],
    schedule_summary: 'Focus on vector calculus.',
  });
  assert.equal(plan.dailyMinutes, 120);
  assert.equal(plan.tasks.length, 1);

  const assess = mapAssessmentRow({
    id: 'a1',
    subject: 'Calculus III',
    score: 82,
    strengths: ['Partial Derivatives'],
    weaknesses: ['Stokes Theorem'],
    summary: 'Good foundation.',
  });
  assert.equal(assess.score, 82);

  const attempt = mapExamAttemptRow({
    id: 'e1',
    subject: 'Calculus III',
    topic: 'Curl',
    mode: 'mock-exam',
    duration_minutes: 30,
    score: 88,
    total_points: 100,
    weak_topics: ['Line Integrals'],
    feedback: 'Solid work.',
  });
  assert.equal(attempt.mode, 'mock-exam');
  assert.equal(attempt.durationMinutes, 30);

  const prog = mapProgressRow({
    study_sessions: 7,
    completed_topics: ['Divergence'],
    performance: { 'Calculus III': 85 },
    learning_streak_days: 4,
    weak_topics: ['Line Integrals'],
    history_points: [{ label: 'Quiz 1', score: 85 }],
    recommendations: ['Practice flux integrals'],
    planner_notification: 'Updated plan.',
  });
  assert.equal(prog.totalStudySessions, 7);
  assert.equal(prog.subjectPerformance['Calculus III'], 85);
});

test('mapMessageRow hydrates __tutorVisuals and dedicated visual columns without polluting attachments', () => {
  const msgWithEmbedded = mapMessageRow({
    id: 'msg_vis_1',
    conversation_id: 'conv_1',
    role: 'assistant',
    content: 'Here is the human heart structure.',
    attachments: [
      {
        id: 'att_1',
        name: 'heart.png',
        mimeType: 'image/png',
        kind: 'image',
        storageUrl: 'sb://student-uploads/user-1/heart.png',
      },
      {
        __tutorVisuals: true,
        intent: 'reference_image',
        referenceImages: [
          {
            id: 'wiki_1',
            url: 'https://upload.wikimedia.org/heart.svg',
            thumbnailUrl: 'https://thumb.wikimedia.org/heart.png',
            title: 'Human Heart Diagram',
            caption: 'Four chambers and valves',
            sourceName: 'Wikimedia Commons',
            sourceUrl: 'https://commons.wikimedia.org/wiki/File:Heart.svg',
            attribution: 'Artist · CC BY-SA 4.0',
          },
        ],
      },
    ],
  });

  assert.equal(msgWithEmbedded.intent, 'reference_image');
  assert.equal(msgWithEmbedded.referenceImages?.length, 1);
  assert.equal(msgWithEmbedded.referenceImages?.[0].title, 'Human Heart Diagram');
  assert.equal(msgWithEmbedded.attachments?.length, 1);
  assert.equal(msgWithEmbedded.attachments?.[0].id, 'att_1');

  const msgWithColumns = mapMessageRow({
    id: 'msg_vis_2',
    conversation_id: 'conv_1',
    role: 'assistant',
    content: 'Photosynthesis visuals.',
    attachments: [],
    intent: 'reference_image',
    reference_images: [
      {
        id: 'wiki_2',
        url: 'https://upload.wikimedia.org/photo.svg',
        thumbnailUrl: 'https://thumb.wikimedia.org/photo.png',
        title: 'Photosynthesis',
        caption: 'Chloroplast reactions',
        sourceName: 'Wikimedia Commons',
        sourceUrl: 'https://commons.wikimedia.org/wiki/File:Photo.svg',
        attribution: 'Bio · CC0',
      },
    ],
  });
  assert.equal(msgWithColumns.referenceImages?.length, 1);
  assert.equal(msgWithColumns.referenceImages?.[0].id, 'wiki_2');
});

