import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIntentResponseGuidance,
  classifyTutorIntent,
  extractCleanImageQuery,
} from './tutorIntent';

test('classifies trivial greeting and simple arithmetic as simple_qa without diagrams or images', () => {
  const greeting = classifyTutorIntent('Hello!');
  assert.equal(greeting.primaryIntent, 'simple_qa');
  assert.equal(greeting.shouldGenerateDiagram, false);
  assert.equal(greeting.shouldFetchReferenceImages, false);
  assert.equal(greeting.complexity, 'simple');

  const math = classifyTutorIntent('What is 12 * 8?');
  assert.equal(math.primaryIntent, 'simple_qa');
  assert.equal(math.shouldGenerateDiagram, false);
  assert.equal(math.shouldFetchReferenceImages, false);
});

test('classifies short definition question without triggering images or diagrams', () => {
  const res = classifyTutorIntent('What is photosynthesis?');
  assert.equal(res.shouldGenerateDiagram, false);
  assert.equal(res.shouldFetchReferenceImages, false);
  assert.equal(res.lengthGuidance, 'concise');
});

test('classifies OSI model and TCP handshake for diagram generation', () => {
  const osi = classifyTutorIntent('Explain the OSI model layers with a diagram', 'Computer Networks');
  assert.equal(osi.shouldGenerateDiagram, true);
  assert.equal(osi.recommendedDiagramType, 'architecture');
  assert.equal(osi.primaryIntent, 'diagram');

  const tcp = classifyTutorIntent('Explain the TCP 3-way handshake');
  assert.equal(tcp.shouldGenerateDiagram, true);
  assert.equal(tcp.recommendedDiagramType, 'sequenceDiagram');
});

test('classifies flowchart, comparison table, math solution, code, and exam notes intents', () => {
  const flow = classifyTutorIntent('Show a flowchart of the SDLC phases');
  assert.equal(flow.primaryIntent, 'flowchart');
  assert.equal(flow.shouldGenerateDiagram, true);

  const cmp = classifyTutorIntent('Compare TCP vs UDP');
  assert.equal(cmp.primaryIntent, 'comparison_table');

  const math = classifyTutorIntent('Solve the quadratic equation x^2 - 5x + 6 = 0 step by step');
  assert.equal(math.primaryIntent, 'math_solution');

  const code = classifyTutorIntent('Implement binary search in Python');
  assert.equal(code.primaryIntent, 'code_example');

  const notes = classifyTutorIntent('Give me exam revision notes for operating systems');
  assert.equal(notes.primaryIntent, 'exam_notes');
});

test('triggers reference image retrieval only when explicitly requested or visually beneficial', () => {
  const explicitImg = classifyTutorIntent('Show me a reference image of human heart anatomy');
  assert.equal(explicitImg.shouldFetchReferenceImages, true);
  assert.equal(explicitImg.primaryIntent, 'reference_image');
  assert.ok(explicitImg.imageQuery.toLowerCase().includes('heart'));

  const visualTopic = classifyTutorIntent(
    'Explain the structure and working of mitochondria in detail',
    'Biology'
  );
  assert.equal(visualTopic.shouldFetchReferenceImages, true);
});

test('extractCleanImageQuery strips conversational filler cleanly', () => {
  const query = extractCleanImageQuery('Please show me a reference image of human brain?', 'Biology');
  assert.equal(query.toLowerCase().includes('please'), false);
  assert.equal(query.toLowerCase().includes('reference image'), false);
  assert.ok(query.toLowerCase().includes('human brain'));
});

test('buildIntentResponseGuidance emits Mermaid rules when diagrams are enabled', () => {
  const intent = classifyTutorIntent('Draw a sequence diagram for OAuth flow');
  const guidance = buildIntentResponseGuidance(intent);
  assert.ok(guidance.includes('```mermaid'));
  assert.ok(guidance.includes('sequenceDiagram'));
});

test('accurately classifies visual image prompts vs Mermaid diagram prompts vs simple Q&A', () => {
  const heart = classifyTutorIntent('Show me the labelled structure of the human heart.');
  assert.equal(heart.shouldFetchReferenceImages, true);
  assert.equal(heart.primaryIntent, 'reference_image');
  assert.ok(heart.imageQuery.toLowerCase().includes('heart'));

  const photo = classifyTutorIntent('Explain photosynthesis with pictures.');
  assert.equal(photo.shouldFetchReferenceImages, true);
  assert.equal(photo.primaryIntent, 'reference_image');
  assert.ok(photo.imageQuery.toLowerCase().includes('photosynthesis'));

  const topo = classifyTutorIntent('Show me different computer network topologies.');
  assert.equal(topo.shouldFetchReferenceImages, true);
  assert.equal(topo.primaryIntent, 'reference_image');
  assert.ok(topo.imageQuery.toLowerCase().includes('topolog'));

  const cpu = classifyTutorIntent('Show the structure of a CPU.');
  assert.equal(cpu.shouldFetchReferenceImages, true);
  assert.equal(cpu.primaryIntent, 'reference_image');
  assert.ok(cpu.imageQuery.toLowerCase().includes('cpu'));

  const digestive = classifyTutorIntent('Explain the human digestive system with a labelled image.');
  assert.equal(digestive.shouldFetchReferenceImages, true);
  assert.equal(digestive.primaryIntent, 'reference_image');
  assert.ok(digestive.imageQuery.toLowerCase().includes('digestive'));

  const osi = classifyTutorIntent('Explain the OSI model with a diagram.');
  assert.equal(osi.shouldGenerateDiagram, true);
  assert.equal(osi.shouldFetchReferenceImages, false);
  assert.equal(osi.primaryIntent, 'diagram');

  const tcp = classifyTutorIntent('What is TCP?');
  assert.equal(tcp.shouldGenerateDiagram, false);
  assert.equal(tcp.shouldFetchReferenceImages, false);
  assert.equal(tcp.primaryIntent, 'simple_qa');
});

test('keeps short definitions like What is SDLC, What is Python, What is an operating system concise and diagram-free', () => {
  const sdlc = classifyTutorIntent('What is SDLC?');
  assert.equal(sdlc.primaryIntent, 'simple_qa');
  assert.equal(sdlc.complexity, 'simple');
  assert.equal(sdlc.lengthGuidance, 'concise');
  assert.equal(sdlc.shouldGenerateDiagram, false);
  assert.equal(sdlc.shouldFetchReferenceImages, false);

  const python = classifyTutorIntent('What is Python?');
  assert.equal(python.primaryIntent, 'simple_qa');
  assert.equal(python.complexity, 'simple');
  assert.equal(python.lengthGuidance, 'concise');

  const os = classifyTutorIntent('What is an operating system?');
  assert.equal(os.primaryIntent, 'simple_qa');
  assert.equal(os.complexity, 'simple');
  assert.equal(os.shouldGenerateDiagram, false);

  const dbms = classifyTutorIntent('Explain DBMS.');
  assert.equal(dbms.primaryIntent, 'detailed_explanation');
  assert.equal(dbms.complexity, 'moderate');
  assert.equal(dbms.shouldGenerateDiagram, false);
  assert.equal(dbms.shouldFetchReferenceImages, false);
});
