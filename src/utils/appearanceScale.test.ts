import test from 'node:test';
import assert from 'node:assert/strict';
import { getFontScale, normalizeFontSize } from './appearanceScale';

test('normalizeFontSize accepts valid options and falls back cleanly', () => {
  assert.equal(normalizeFontSize('sm'), 'sm');
  assert.equal(normalizeFontSize('MD'), 'md');
  assert.equal(normalizeFontSize(' lg '), 'lg');
  assert.equal(normalizeFontSize('xl'), 'xl');
  assert.equal(normalizeFontSize('huge'), 'md');
  assert.equal(normalizeFontSize(null, 'lg'), 'lg');
});

test('getFontScale returns strictly increasing px values across Small, Medium, Large, and XL', () => {
  const sm = getFontScale('sm');
  const md = getFontScale('md');
  const lg = getFontScale('lg');
  const xl = getFontScale('xl');

  assert.ok(sm.px < md.px && md.px < lg.px && lg.px < xl.px);
  assert.equal(sm.px, 12);
  assert.equal(md.px, 14);
  assert.equal(lg.px, 16);
  assert.equal(xl.px, 19);
  assert.notEqual(sm.bodyClass, md.bodyClass);
  assert.notEqual(md.bodyClass, lg.bodyClass);
  assert.notEqual(lg.bodyClass, xl.bodyClass);
  assert.notEqual(lg.composerClass, xl.composerClass);
});
