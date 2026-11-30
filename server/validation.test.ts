import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_VOICE_AUDIO_BYTES,
  validateIncomingAttachment,
  validateIncomingAudioPayload,
  validateIncomingFeedbackPayload,
  validateIncomingQuizPayload,
  validateDiagnosticEvaluationPayload,
  validateExamEvaluationPayload,
  sanitizeProgressAttemptsInput,
  validateIncomingTitlePayload,
} from './validation';

test('validateIncomingAttachment accepts valid PNG magic bytes', () => {
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const res = validateIncomingAttachment({
    name: 'diagram.png',
    mimeType: 'image/png',
    kind: 'image',
    dataBase64: pngHeader.toString('base64'),
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.attachment.kind, 'image');
    assert.equal(res.attachment.mimeType, 'image/png');
  }
});

test('validateIncomingAttachment rejects spoofed PNG bytes', () => {
  const fakePng = Buffer.from('NOT_A_PNG_FILE', 'utf8');
  const res = validateIncomingAttachment({
    name: 'spoof.png',
    mimeType: 'image/png',
    kind: 'image',
    dataBase64: fakePng.toString('base64'),
  });
  assert.equal(res.ok, false);
});

test('validateIncomingAttachment accepts valid PDF magic bytes', () => {
  const pdfBuf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj', 'utf8');
  const res = validateIncomingAttachment({
    name: 'notes.pdf',
    mimeType: 'application/pdf',
    kind: 'pdf',
    dataBase64: pdfBuf.toString('base64'),
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.attachment.kind, 'pdf');
  }
});

test('validateIncomingAttachment rejects unsupported mime types', () => {
  const res = validateIncomingAttachment({
    name: 'malware.exe',
    mimeType: 'application/x-msdownload',
    kind: 'document',
    textContent: 'MZ...',
  });
  assert.equal(res.ok, false);
});

test('validateIncomingAttachment preserves sb:// references and strips unsafe URL schemes', () => {
  const safeRes = validateIncomingAttachment({
    name: 'notes.txt',
    mimeType: 'text/plain',
    kind: 'document',
    textContent: 'TCP congestion window notes',
    storageUrl: 'sb://student-uploads/user-1/notes.txt',
  });
  assert.equal(safeRes.ok, true);
  if (safeRes.ok) {
    assert.equal(safeRes.attachment.storageUrl, 'sb://student-uploads/user-1/notes.txt');
  }

  const unsafeRes = validateIncomingAttachment({
    name: 'notes.txt',
    mimeType: 'text/plain',
    kind: 'document',
    textContent: 'TCP congestion window notes',
    storageUrl: 'javascript:alert(1)',
  });
  assert.equal(unsafeRes.ok, true);
  if (unsafeRes.ok) {
    assert.equal(unsafeRes.attachment.storageUrl, undefined);
  }
});

test('validateIncomingAudioPayload accepts valid audio MIME with codecs parameter and rejects unsupported or oversized payloads', () => {
  const validBuf = Buffer.from('RIFF....WAVEfmt ', 'utf8');
  const okRes = validateIncomingAudioPayload({
    mimeType: 'audio/webm;codecs=opus',
    dataBase64: validBuf.toString('base64'),
  });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.mimeType, 'audio/webm');
  }

  const badMime = validateIncomingAudioPayload({
    mimeType: 'video/mp4',
    dataBase64: validBuf.toString('base64'),
  });
  assert.equal(badMime.ok, false);

  const emptyPayload = validateIncomingAudioPayload({
    mimeType: 'audio/wav',
    dataBase64: '',
  });
  assert.equal(emptyPayload.ok, false);

  const oversizedBuf = Buffer.alloc(MAX_VOICE_AUDIO_BYTES + 16, 1);
  const tooBig = validateIncomingAudioPayload({
    mimeType: 'audio/webm',
    dataBase64: oversizedBuf.toString('base64'),
  });
  assert.equal(tooBig.ok, false);
});

test('validateIncomingFeedbackPayload validates categories, messageId, and description limits', () => {
  const ok = validateIncomingFeedbackPayload({
    messageId: 'msg-123',
    conversationId: 'conv-1',
    category: 'Incomplete explanation',
    description: 'Missing step 2 derivation',
    messageExcerpt: 'Here is step 1...',
  });
  assert.equal(ok.ok, true);

  const missingCat = validateIncomingFeedbackPayload({
    messageId: 'msg-123',
    category: 'Unknown',
    description: '',
  });
  assert.equal(missingCat.ok, false);

  const otherNeedsDetail = validateIncomingFeedbackPayload({
    messageId: 'msg-123',
    category: 'Other',
    description: 'ab',
  });
  assert.equal(otherNeedsDetail.ok, false);

  const missingMsg = validateIncomingFeedbackPayload({
    messageId: '   ',
    category: 'Inaccurate or misleading',
    description: '',
  });
  assert.equal(missingMsg.ok, false);

  const tooLong = validateIncomingFeedbackPayload({
    messageId: 'msg-123',
    category: 'Other',
    description: 'a'.repeat(1001),
  });
  assert.equal(tooLong.ok, false);
});

test('validateIncomingTitlePayload accepts text, attachment-only with valid image/doc, and rejects empty payloads', () => {
  const textOk = validateIncomingTitlePayload({
    firstMessage: 'Explain the OSI model with all seven layers.',
    subject: 'Computer Networks',
  });
  assert.equal(textOk.ok, true);

  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const attachmentOnly = validateIncomingTitlePayload({
    firstMessage: '',
    subject: 'Physics',
    attachments: [
      {
        name: 'circuit_diagram.png',
        kind: 'image',
        mimeType: 'image/png',
        dataBase64: pngHeader.toString('base64'),
      },
    ],
  });
  assert.equal(attachmentOnly.ok, true);
  if (attachmentOnly.ok) {
    assert.equal(attachmentOnly.payload.attachments[0].mimeType, 'image/png');
    assert.ok(attachmentOnly.payload.attachments[0].dataBase64);
  }

  const emptyBoth = validateIncomingTitlePayload({
    firstMessage: '   ',
    subject: 'General Studies',
    attachments: [],
  });
  assert.equal(emptyBoth.ok, false);
});

test('validateIncomingQuizPayload enforces string types and clamps context/topic lengths', () => {
  const ok = validateIncomingQuizPayload({
    topic: '  OSI Model  ',
    context: 'Layer 3 routing details',
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.topic, 'OSI Model');
  }

  const badTopic = validateIncomingQuizPayload({ topic: 123 });
  assert.equal(badTopic.ok, false);

  const badContext = validateIncomingQuizPayload({ topic: 'OSI', context: { bad: true } });
  assert.equal(badContext.ok, false);
});

test('validateDiagnosticEvaluationPayload rejects missing questions and clamps malformed options/correctIndex', () => {
  assert.equal(validateDiagnosticEvaluationPayload({ questions: [] }).ok, false);
  assert.equal(
    validateDiagnosticEvaluationPayload({
      questions: [{ question: 'Only one option', options: ['A'] }],
    }).ok,
    false
  );

  const res = validateDiagnosticEvaluationPayload({
    subject: 'Algorithms',
    questions: [
      {
        question: 'Time complexity of binary search?',
        options: ['O(1)', 'O(log n)', 'O(n)'],
        correctIndex: 99,
      },
    ],
    answers: [1],
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.questions[0].correctIndex, 2);
    assert.deepEqual(res.answers, [1]);
  }
});

test('validateExamEvaluationPayload enforces question integrity, points bounds, and typed answers', () => {
  assert.equal(validateExamEvaluationPayload(null).ok, false);
  assert.equal(validateExamEvaluationPayload({ questions: [] }).ok, false);

  const res = validateExamEvaluationPayload({
    subject: 'DBMS',
    questions: [
      {
        type: 'mcq',
        question: 'Which normal form removes transitive dependency?',
        options: ['1NF', '2NF', '3NF'],
        correctIndex: 2,
        points: 500,
      },
      {
        type: 'short-answer',
        question: 'Define ACID properties.',
        points: -5,
      },
    ],
    answers: ['not-a-number', 'Atomicity, Consistency, Isolation, Durability'],
  });

  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.questions[0].points, 100);
    assert.equal(res.questions[1].points, 1);
    assert.equal(res.answers[0], -1);
    assert.equal(res.answers[1], 'Atomicity, Consistency, Isolation, Durability');
  }
});

test('sanitizeProgressAttemptsInput drops invalid records and clamps scores to 0..100', () => {
  const sanitized = sanitizeProgressAttemptsInput([
    { subject: 'Networks', score: 140, weakTopics: ['BGP', '', 123] },
    { subject: 'DBMS', score: -15, weakTopics: ['3NF'] },
    { subject: '', score: 80 },
    { subject: 'OS', score: Number.NaN },
  ]);

  assert.equal(sanitized.length, 2);
  assert.equal(sanitized[0].score, 100);
  assert.deepEqual(sanitized[0].weakTopics, ['BGP']);
  assert.equal(sanitized[1].score, 0);
});



