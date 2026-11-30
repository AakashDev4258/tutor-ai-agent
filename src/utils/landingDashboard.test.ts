import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExplainTopicStarterPrompt,
  computeSphereMotionState,
  formatStudentFirstName,
  getLandingQuickActions,
} from './landingDashboard';

test('formatStudentFirstName extracts clean first name or falls back to Student', () => {
  assert.equal(formatStudentFirstName('Aakash Kumar'), 'Aakash');
  assert.equal(formatStudentFirstName('  Maya   Patel  '), 'Maya');
  assert.equal(formatStudentFirstName(''), 'Student');
  assert.equal(formatStudentFirstName('   '), 'Student');
  assert.equal(formatStudentFirstName(null), 'Student');
  assert.equal(formatStudentFirstName(undefined), 'Student');
  assert.equal(formatStudentFirstName('priya.sharma@university.edu'), 'Priya');
});

test('getLandingQuickActions returns the three expected quick-action cards', () => {
  const actions = getLandingQuickActions();
  assert.equal(actions.length, 3);
  assert.deepEqual(
    actions.map((a) => a.title),
    ['Create Study Plan', 'Prepare for Exams', 'Explain a Topic']
  );
  for (const action of actions) {
    assert.ok(action.description.length > 20);
  }
});

test('buildExplainTopicStarterPrompt incorporates active subject or clean fallback', () => {
  const networked = buildExplainTopicStarterPrompt('Computer Networks');
  assert.match(networked, /Computer Networks/);

  const general = buildExplainTopicStarterPrompt('General Studies');
  assert.match(general, /foundational concept/i);
});

test('computeSphereMotionState returns static neutral pose under reduced motion and continuous values otherwise', () => {
  const reduced = computeSphereMotionState(5, 0.8, -0.5, true);
  assert.equal(reduced.rotYSpeed, 0);
  assert.equal(reduced.floatY, 0);
  assert.equal(reduced.breathScale, 1);

  const live = computeSphereMotionState(1.2, 0.5, -0.25, false);
  assert.ok(live.rotYSpeed > 0);
  assert.ok(live.breathScale >= 0.97 && live.breathScale <= 1.03);
  assert.ok(Math.abs(live.floatY) <= 0.05);
});
