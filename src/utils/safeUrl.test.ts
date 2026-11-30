import test from 'node:test';
import assert from 'node:assert/strict';
import { isSafeMarkdownHref, sanitizeMarkdownHref } from './safeUrl';

test('sanitizeMarkdownHref allows https, http, mailto, relative paths, and fragment anchors', () => {
  assert.equal(sanitizeMarkdownHref('https://en.wikipedia.org/wiki/OSI_model'), 'https://en.wikipedia.org/wiki/OSI_model');
  assert.equal(sanitizeMarkdownHref('http://localhost:3000/docs'), 'http://localhost:3000/docs');
  assert.equal(sanitizeMarkdownHref('mailto:tutor@example.com'), 'mailto:tutor@example.com');
  assert.equal(sanitizeMarkdownHref('#summary'), '#summary');
  assert.equal(sanitizeMarkdownHref('/study-guide'), '/study-guide');
});

test('sanitizeMarkdownHref rejects javascript:, data:, vbscript:, protocol-relative, and control char obfuscated URLs', () => {
  assert.equal(isSafeMarkdownHref('javascript:alert(1)'), false);
  assert.equal(isSafeMarkdownHref('  JaVaScRiPt:alert(1)'), false);
  assert.equal(isSafeMarkdownHref('java\nscript:alert(1)'), false);
  assert.equal(isSafeMarkdownHref('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeMarkdownHref('vbscript:msgbox(1)'), false);
  assert.equal(isSafeMarkdownHref('//evil.example.com/phish'), false);
  assert.equal(isSafeMarkdownHref(''), false);
});
