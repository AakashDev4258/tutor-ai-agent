import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDiagramDownloadFilename,
  inspectStreamingMermaidFences,
  isValidMermaidSyntaxHeader,
  sanitizeMermaidCode,
  sanitizeSvgMarkup,
} from './diagramUtils';

test('inspectStreamingMermaidFences detects incomplete trailing mermaid blocks and complete blocks', () => {
  const partial = 'Here is the flow:\n```mermaid\nflowchart TD\nA --> B';
  const state1 = inspectStreamingMermaidFences(partial);
  assert.equal(state1.hasIncompleteMermaidFence, true);
  assert.equal(state1.completeBlocks.length, 0);

  const complete = 'Here is the flow:\n```mermaid\nflowchart TD\nA --> B\n```\nDone.';
  const state2 = inspectStreamingMermaidFences(complete);
  assert.equal(state2.hasIncompleteMermaidFence, false);
  assert.equal(state2.completeBlocks.length, 1);
  assert.ok(state2.completeBlocks[0].includes('flowchart TD'));
});

test('sanitizeMermaidCode normalizes smart quotes and wraps unquoted flowchart labels', () => {
  const raw = '```mermaid\ngraph\nA[Application Layer (HTTP)] --> B[\u201CTransport Layer\u201D]\n```';
  const cleaned = sanitizeMermaidCode(raw);
  assert.ok(cleaned.startsWith('graph TD'));
  assert.ok(cleaned.includes('A["Application Layer (HTTP)"]'));
  assert.ok(!cleaned.includes('\u201C'));
});

test('isValidMermaidSyntaxHeader accepts supported diagrams and rejects arbitrary text', () => {
  assert.equal(isValidMermaidSyntaxHeader('flowchart TD\nA --> B'), true);
  assert.equal(isValidMermaidSyntaxHeader('sequenceDiagram\nClient->>Server: SYN'), true);
  assert.equal(isValidMermaidSyntaxHeader('erDiagram\nSTUDENT ||--o{ ENROLLMENT : has'), true);
  assert.equal(isValidMermaidSyntaxHeader('Just a regular paragraph of text'), false);
  assert.equal(isValidMermaidSyntaxHeader(''), false);
});

test('sanitizeSvgMarkup strips script, foreignObject, inline handlers, and javascript URIs', () => {
  const unsafeSvg =
    '<svg viewBox="0 0 100 100" onload="alert(1)"><script>alert(1)</script><foreignObject><div>x</div></foreignObject><a href="javascript:alert(2)"><rect onclick="evil()" width="10" height="10"/></a></svg>';
  const safe = sanitizeSvgMarkup(unsafeSvg);
  assert.ok(safe.startsWith('<svg'));
  assert.equal(safe.toLowerCase().includes('<script'), false);
  assert.equal(safe.toLowerCase().includes('<foreignobject'), false);
  assert.equal(safe.toLowerCase().includes('onload='), false);
  assert.equal(safe.toLowerCase().includes('onclick='), false);
  assert.equal(safe.toLowerCase().includes('javascript:'), false);
  assert.ok(safe.includes('href="#"'));
});

test('buildDiagramDownloadFilename builds clean slug filenames', () => {
  assert.equal(buildDiagramDownloadFilename('OSI Model (7 Layers)!', 'png'), 'osi_model_7_layers.png');
  assert.equal(buildDiagramDownloadFilename(undefined, 'svg'), 'tutor_diagram.svg');
});
