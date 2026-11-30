import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMessagePdfDocument, wrapPdfLines } from './pdfExport';

test('wrapPdfLines splits long paragraphs and unbroken tokens cleanly', () => {
  const longWord = 'A'.repeat(100);
  const lines = wrapPdfLines(`First line (with parens)\n\n${longWord}`, 40);
  assert.equal(lines[0], 'First line (with parens)');
  assert.equal(lines[1], '');
  assert.equal(lines[2].length, 40);
  assert.equal(lines[3].length, 40);
  assert.equal(lines[4].length, 20);
});

test('buildMessagePdfDocument generates valid PDF header, escaped parens, and multi-page structure', () => {
  const manyLines = Array.from({ length: 120 }, (_, i) => `Line ${i + 1}: f(x) = \\theta_${i}`).join('\n');
  const pdf = buildMessagePdfDocument({
    title: 'TCP Review',
    subject: 'Computer Networks',
    timestamp: '10:30 AM',
    author: 'Personal Tutor Agent',
    content: manyLines,
  });

  assert.ok(pdf.startsWith('%PDF-1.4\n'));
  assert.ok(pdf.includes('%%EOF'));
  assert.ok(pdf.includes('/Type /Catalog'));
  assert.ok(pdf.includes('/Count 3'));
  assert.ok(pdf.includes('f\\(x\\) = \\\\theta_0'));
});
