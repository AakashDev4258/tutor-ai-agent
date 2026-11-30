import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedStorageBucket,
  isSafeOwnedObjectPath,
  parseStorageRef,
} from './storageHelpers';

test('isAllowedStorageBucket only permits configured Tutor AI buckets', () => {
  assert.equal(isAllowedStorageBucket('student-uploads'), true);
  assert.equal(isAllowedStorageBucket('chat-wallpapers'), true);
  assert.equal(isAllowedStorageBucket('profile-avatars'), true);
  assert.equal(isAllowedStorageBucket('other-bucket'), false);
});

test('isSafeOwnedObjectPath blocks traversal and cross-user paths', () => {
  const uid = 'user-123-abc';
  assert.equal(isSafeOwnedObjectPath(`${uid}/170000_notes.pdf`, uid), true);
  assert.equal(isSafeOwnedObjectPath(`other-user/170000_notes.pdf`, uid), false);
  assert.equal(isSafeOwnedObjectPath(`${uid}/../other/secret.pdf`, uid), false);
  assert.equal(isSafeOwnedObjectPath(`/absolute/${uid}/file.png`, uid), false);
  assert.equal(isSafeOwnedObjectPath(`${uid}`, uid), false);
});

test('parseStorageRef parses valid sb:// references and rejects unsafe ones', () => {
  const parsed = parseStorageRef('sb://student-uploads/uid-1/diagram.png');
  assert.deepEqual(parsed, {
    bucket: 'student-uploads',
    path: 'uid-1/diagram.png',
  });

  assert.equal(parseStorageRef('sb://unknown-bucket/uid-1/file.png'), null);
  assert.equal(parseStorageRef('sb://student-uploads/uid-1/../hack.png'), null);
  assert.equal(parseStorageRef('https://example.com/file.png'), null);
});
