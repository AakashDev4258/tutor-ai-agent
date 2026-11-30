import type { TutorIntentType } from '../types/tutor.ts';

export type RecommendedDiagramType =
  | 'flowchart'
  | 'sequenceDiagram'
  | 'erDiagram'
  | 'classDiagram'
  | 'stateDiagram-v2'
  | 'mindmap'
  | 'architecture';

export interface TutorIntentClassification {
  primaryIntent: TutorIntentType;
  secondaryIntents: TutorIntentType[];
  shouldGenerateDiagram: boolean;
  recommendedDiagramType?: RecommendedDiagramType;
  shouldFetchReferenceImages: boolean;
  imageQuery: string;
  complexity: 'simple' | 'moderate' | 'deep';
  lengthGuidance: 'concise' | 'balanced' | 'comprehensive';
}

const TRIVIAL_GREETING_OR_FACT_RE =
  /^(hi|hello|hey|thanks|thank you|ok|okay|yes|no|sure|cool|great|good morning|good evening|bye)[!.?,\s]*$/i;

const SIMPLE_ARITHMETIC_RE =
  /^(what is|calculate|compute|solve)?\s*[-+]?\d+(\.\d+)?\s*[+\-*/^]\s*[-+]?\d+(\.\d+)?\s*\??$/i;

const EXPLICIT_DIAGRAM_RE =
  /\b(diagram|flowchart|flow\s*chart|sequence\s*diagram|state\s*diagram|er\s*diagram|erd|class\s*diagram|uml|mind\s*map|concept\s*map|block\s*diagram|architecture\s*diagram|system\s*architecture|workflow\s*diagram|tree\s*diagram|mermaid|visuali[sz]e|draw\s+(?:a|an|the)?\s*(?:chart|graph|tree|diagram|flow))\b/i;

const EXPLICIT_IMAGE_RE =
  /\b(reference\s*images?|real\s*(?:images?|photos?|pictures?)|show\s+(?:me\s+)?(?:different\s+|the\s+|an?\s+)?(?:labelled\s+|labeled\s+)?(?:images?|pictures?|photos?|illustrations?|visuals?|structure)|display\s+(?:me\s+)?(?:an?\s+)?(?:images?|pictures?|photos?|illustrations?)|(?:explain|describe|teach|show)\s+.+\b(?:with|using)\s+(?:an?\s+)?(?:labelled\s+|labeled\s+)?(?:images?|pictures?|photos?|illustrations?|visuals?)|(?:with|using)\s+(?:an?\s+)?(?:labelled\s+|labeled\s+)?(?:images?|pictures?|photos?|illustrations?|visual\s*references?)|give\s+(?:me\s+)?a\s+visual\s+reference|visual\s+reference|labelled\s+(?:image|illustration|structure)|labeled\s+(?:image|illustration|structure)|(?:image|photo|picture|illustration)\s+of|how\s+does\s+.+\s+look)\b/i;

const FLOWCHART_CONCEPT_RE =
  /\b(flowchart|flow\s*chart|pipeline|lifecycle|life\s*cycle|workflow|step[- ]by[- ]step\s+process|algorithm\s+flow|sdlc|ci\/cd|compilation\s+process|compiler\s+phases|instruction\s+cycle|fetch[- ]decode[- ]execute)\b/i;

const SEQUENCE_CONCEPT_RE =
  /\b(sequence\s*diagram|3[- ]way\s*handshake|three[- ]way\s*handshake|tcp\s*handshake|tls\s*handshake|oauth\s*flow|http\s*request\s*lifecycle|dns\s*lookup|arp\s*resolution|rpc\s*flow)\b/i;

const ARCHITECTURE_CONCEPT_RE =
  /\b(osi\s*model|tcp\/ip\s*model|dbms\s*architecture|three[- ]tier\s*architecture|client[- ]server|microservices|neural\s*network\s*architecture|transformer\s*architecture|cpu\s*architecture|von\s*neumann|operating\s*system\s*architecture|kernel\s*architecture|mvc\s*architecture|system\s*design)\b/i;

const DATA_STRUCTURE_DIAGRAM_RE =
  /\b(binary\s*search\s*tree|bst|avl\s*tree|b[- ]tree|red[- ]black\s*tree|linked\s*list|doubly\s*linked\s*list|stack\s*and\s*queue|heap\s*tree|trie|graph\s*traversal|bfs\s*vs\s*dfs)\b/i;

const ER_OR_UML_RE =
  /\b(er\s*diagram|entity\s*relationship|database\s*schema|relational\s*schema|class\s*diagram|uml|state\s*machine|finite\s*automaton|dfa|nfa)\b/i;

const MINDMAP_CONCEPT_RE =
  /\b(mind\s*map|concept\s*map|taxonomy|branches\s+of|overview\s+map)\b/i;

const VISUAL_REFERENCE_ENTITY_RE =
  /\b(human\s*heart|heart\s*anatomy|human\s*brain|neuron|synapse|photosynthesis|chloroplast|mitochondria|cell\s*structure|eukaryotic\s*cell|prokaryotic\s*cell|dna\s*double\s*helix|network\s*topolog(?:y|ies)|star\s*topology|mesh\s*topology|ring\s*topology|bus\s*topology|cpu|motherboard|microprocessor|solar\s*system|volcano|tectonic\s*plates|water\s*cycle|rock\s*cycle|carbon\s*cycle|nitrogen\s*cycle|periodic\s*table|magnetic\s*field|electromagnetic\s*spectrum|prism\s*refraction|human\s*eye|respiratory\s*system|digestive\s*system|nervous\s*system|skeletal\s*system|circulatory\s*system|transistor|cathode\s*ray|oscilloscope|microscope|telescope|logic\s*gates)\b/i;

const COMPARISON_RE =
  /\b(compare|comparison|difference\s+between|differences\s+between|versus|\bvs\.?\b|pros\s+and\s+cons|advantages\s+and\s+disadvantages|contrast)\b/i;

const MATH_RE =
  /\b(solve|equation|integral|derivative|differentiate|integrate|matrix|eigenvalue|eigenvector|determinant|probability|bayes|theorem|proof|prove\s+that|logarithm|quadratic|polynomial|limit\s+of|laplace|fourier|calculus|trigonometry|algebraic)\b|[=+\-*/^]\s*[a-z0-9(]+.*[=]/i;

const CODE_RE =
  /\b(code|implement|implementation|program|function|script|debug|bug|error|typescript|javascript|python|java|c\+\+|cpp|rust|golang|sql|query|react|node\.?js|snippet|syntax|algorithm\s+in)\b/i;

const EXAM_NOTES_RE =
  /\b(exam\s*notes|revision\s*notes|cheat\s*sheet|study\s*notes|quick\s*revision|key\s*points\s*for\s*exam|important\s*questions|viva)\b/i;

const PRACTICE_RE =
  /\b(practice\s*questions|quiz\s*me|test\s*me|mock\s*questions|mcq|multiple\s*choice|exercises|sample\s*problems)\b/i;

const SUMMARY_RE =
  /\b(summarize|summary|tldr|tl;dr|briefly|in\s+short|recap|overview)\b/i;

const DETAIL_RE =
  /\b(explain|how\s+does|how\s+do|why\s+does|walk\s+me\s+through|step[- ]by[- ]step|in\s+detail|deep\s+dive|elaborate|mechanism|working\s+of)\b/i;

export function extractCleanImageQuery(prompt: string, subject?: string): string {
  const cleaned = prompt
    .replace(
      /\b(please|can you|could you|would you|show me|show|give me|find me|fetch|display|explain|describe|teach me|tell me about|different|types of|kinds of|using|with|and|an?|the|of)\b/gi,
      ' '
    )
    .replace(
      /\b(reference\s*images?|real\s*(?:images?|photos?|pictures?)|images?|pictures?|photos?|illustrations?|diagrams?|visuals?|labelled|labeled|what\s+is|how\s+does|look\s+like)\b/gi,
      ' '
    )
    .replace(/[?!.,:;"'()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 3) {
    return cleaned.slice(0, 80);
  }
  const fallbackSubject = (subject || '').trim();
  if (fallbackSubject && fallbackSubject.toLowerCase() !== 'general studies') {
    return fallbackSubject.slice(0, 80);
  }
  return prompt.trim().slice(0, 80);
}

function inferDiagramType(prompt: string): RecommendedDiagramType {
  if (SEQUENCE_CONCEPT_RE.test(prompt)) return 'sequenceDiagram';
  if (/\ber\s*diagram|entity\s*relationship|database\s*schema|relational\s*schema\b/i.test(prompt)) {
    return 'erDiagram';
  }
  if (/\bclass\s*diagram|uml\b/i.test(prompt)) return 'classDiagram';
  if (/\bstate\s*diagram|state\s*machine|finite\s*automaton|dfa|nfa\b/i.test(prompt)) {
    return 'stateDiagram-v2';
  }
  if (MINDMAP_CONCEPT_RE.test(prompt)) return 'mindmap';
  if (ARCHITECTURE_CONCEPT_RE.test(prompt)) return 'architecture';
  return 'flowchart';
}

export function classifyTutorIntent(
  prompt: string,
  subject?: string
): TutorIntentClassification {
  const trimmed = (prompt || '').trim();
  if (!trimmed) {
    return {
      primaryIntent: 'simple_qa',
      secondaryIntents: [],
      shouldGenerateDiagram: false,
      shouldFetchReferenceImages: false,
      imageQuery: '',
      complexity: 'simple',
      lengthGuidance: 'concise',
    };
  }

  if (TRIVIAL_GREETING_OR_FACT_RE.test(trimmed) || SIMPLE_ARITHMETIC_RE.test(trimmed)) {
    return {
      primaryIntent: 'simple_qa',
      secondaryIntents: [],
      shouldGenerateDiagram: false,
      shouldFetchReferenceImages: false,
      imageQuery: '',
      complexity: 'simple',
      lengthGuidance: 'concise',
    };
  }

  const explicitDiagram = EXPLICIT_DIAGRAM_RE.test(trimmed);
  const explicitImage = EXPLICIT_IMAGE_RE.test(trimmed);
  const hasSequenceConcept = SEQUENCE_CONCEPT_RE.test(trimmed);
  const hasArchitectureConcept = ARCHITECTURE_CONCEPT_RE.test(trimmed);
  const hasFlowConcept = FLOWCHART_CONCEPT_RE.test(trimmed);
  const hasDataStructureConcept = DATA_STRUCTURE_DIAGRAM_RE.test(trimmed);
  const hasErOrUmlConcept = ER_OR_UML_RE.test(trimmed);
  const hasMindmapConcept = MINDMAP_CONCEPT_RE.test(trimmed);
  const hasVisualEntity = VISUAL_REFERENCE_ENTITY_RE.test(trimmed);

  const isComparison = COMPARISON_RE.test(trimmed);
  const isMath = MATH_RE.test(trimmed);
  const isCode = CODE_RE.test(trimmed);
  const isExamNotes = EXAM_NOTES_RE.test(trimmed);
  const isPractice = PRACTICE_RE.test(trimmed);
  const isSummary = SUMMARY_RE.test(trimmed);
  const wordCount = trimmed.split(/\s+/).length;
  const isDetailed = DETAIL_RE.test(trimmed) || wordCount >= 16;

  const hasExplicitFlowWords =
    /\b(flowchart|flow\s*chart|phases|stages|steps|lifecycle|life\s*cycle|workflow|pipeline)\b/i.test(
      trimmed
    );
  const hasExplicitCodeWords =
    /\b(code|implement|implementation|program|script|snippet|example|syntax|debug|function)\b/i.test(
      trimmed
    );

  // Short definition questions like "What is photosynthesis?", "What is SDLC?", or "What is TCP?"
  const isShortWhatIs =
    /^(what\s+(?:is|are)|define|who\s+is|when\s+was|where\s+is|capital\s+of|meaning\s+of)\b/i.test(trimmed) &&
    wordCount <= 8 &&
    !explicitDiagram &&
    !explicitImage &&
    !hasArchitectureConcept &&
    !hasSequenceConcept;

  const isShortExplain =
    /^explain\b/i.test(trimmed) &&
    wordCount <= 3 &&
    !explicitDiagram &&
    !explicitImage &&
    !hasArchitectureConcept &&
    !hasSequenceConcept &&
    !/\b(detail|step|working|mechanism)\b/i.test(trimmed);

  const effectiveFlowConcept = hasFlowConcept && (!isShortWhatIs || hasExplicitFlowWords);
  const effectiveCodeIntent = isCode && (!isShortWhatIs || hasExplicitCodeWords);

  // If user asks for a diagram without explicitly asking for photos/pictures, prefer generated Mermaid diagram
  const shouldGenerateDiagram =
    explicitDiagram ||
    hasSequenceConcept ||
    hasArchitectureConcept ||
    effectiveFlowConcept ||
    hasDataStructureConcept ||
    hasErOrUmlConcept ||
    hasMindmapConcept;

  const isPureMermaidDiagramRequest =
    shouldGenerateDiagram &&
    !explicitImage &&
    !/\b(real\s*(?:image|photo|picture)|pictures?|photos?|illustrations?|anatomy|topolog(?:y|ies))\b/i.test(trimmed);

  const shouldFetchReferenceImages =
    !isPureMermaidDiagramRequest &&
    (explicitImage ||
      (hasVisualEntity && !isShortWhatIs && !effectiveCodeIntent) ||
      (hasVisualEntity && /\b(show|display|anatomy|structure|topolog(?:y|ies)|cycle|system|explain)\b/i.test(trimmed)));

  const recommendedDiagramType = shouldGenerateDiagram ? inferDiagramType(trimmed) : undefined;

  const candidates: TutorIntentType[] = [];
  if (explicitImage || shouldFetchReferenceImages) candidates.push('reference_image');
  if (effectiveFlowConcept || /\bflowchart|flow\s*chart\b/i.test(trimmed)) candidates.push('flowchart');
  if (shouldGenerateDiagram && !candidates.includes('flowchart')) candidates.push('diagram');
  if (isComparison) candidates.push('comparison_table');
  if (isMath) candidates.push('math_solution');
  if (effectiveCodeIntent) candidates.push('code_example');
  if (isExamNotes) candidates.push('exam_notes');
  if (isPractice) candidates.push('practice_questions');
  if (isSummary) candidates.push('summary');

  let primaryIntent: TutorIntentType = 'simple_qa';
  if (explicitImage && !explicitDiagram) {
    primaryIntent = 'reference_image';
  } else if (effectiveFlowConcept || /\bflowchart|flow\s*chart\b/i.test(trimmed)) {
    primaryIntent = 'flowchart';
  } else if (explicitDiagram || shouldGenerateDiagram) {
    primaryIntent = 'diagram';
  } else if (shouldFetchReferenceImages) {
    primaryIntent = 'reference_image';
  } else if (isComparison) {
    primaryIntent = 'comparison_table';
  } else if (isPractice) {
    primaryIntent = 'practice_questions';
  } else if (isExamNotes) {
    primaryIntent = 'exam_notes';
  } else if (isMath) {
    primaryIntent = 'math_solution';
  } else if (effectiveCodeIntent) {
    primaryIntent = 'code_example';
  } else if (isSummary) {
    primaryIntent = 'summary';
  } else if (isDetailed && !isShortWhatIs) {
    primaryIntent = 'detailed_explanation';
  }

  const secondaryIntents = candidates.filter((c) => c !== primaryIntent);

  const complexity: TutorIntentClassification['complexity'] =
    isShortWhatIs || primaryIntent === 'simple_qa'
      ? 'simple'
      : isShortExplain
        ? 'moderate'
        : shouldGenerateDiagram || isExamNotes || isComparison || isDetailed || isMath
          ? 'deep'
          : 'moderate';

  const lengthGuidance: TutorIntentClassification['lengthGuidance'] =
    complexity === 'simple' || isSummary
      ? 'concise'
      : complexity === 'deep'
        ? 'comprehensive'
        : 'balanced';

  return {
    primaryIntent,
    secondaryIntents,
    shouldGenerateDiagram,
    recommendedDiagramType,
    shouldFetchReferenceImages,
    imageQuery: shouldFetchReferenceImages ? extractCleanImageQuery(trimmed, subject) : '',
    complexity,
    lengthGuidance,
  };
}

export function buildIntentResponseGuidance(intent: TutorIntentClassification): string {
  const hints: string[] = [];

  switch (intent.primaryIntent) {
    case 'simple_qa':
      hints.push('Response Format: Give a crisp, direct answer in 1–4 short sentences or tight bullets. Avoid unnecessary filler or diagrams.');
      break;
    case 'comparison_table':
      hints.push('Response Format: Include a clean Markdown comparison table with clear criteria columns, followed by a concise "When to Choose Which" takeaway.');
      break;
    case 'math_solution':
      hints.push('Response Format: Show clear step-by-step derivations, highlight formulas in clean notation, verify intermediate values, and box or bold the final answer.');
      break;
    case 'code_example':
      hints.push('Response Format: Briefly explain the approach, provide a clean runnable fenced code block with helpful comments, state time/space complexity when relevant, and include a small sample trace.');
      break;
    case 'exam_notes':
      hints.push('Response Format: Organize as high-yield exam revision notes using headings, key definitions, formulas, common pitfalls, and rapid recall bullets.');
      break;
    case 'practice_questions':
      hints.push('Response Format: Provide well-graded practice questions with clear prompts and collapsible/separated answer keys with brief explanations.');
      break;
    case 'summary':
      hints.push('Response Format: Deliver a structured executive summary with core takeaways, key terms, and 1 practical insight.');
      break;
    case 'flowchart':
    case 'diagram':
      hints.push('Response Format: Combine a clear structured explanation with a well-labeled Mermaid visual diagram.');
      break;
    case 'reference_image':
      hints.push('Response Format: Provide a clear, visually oriented explanation referencing physical parts/structure (an external educational reference image card will also be shown below when available).');
      break;
    case 'detailed_explanation':
    default:
      hints.push('Response Format: Use meaningful headings/subheadings, clear intuitive intuition first, numbered steps or bullet breakdowns, and an illustrative example.');
      break;
  }

  if (intent.shouldGenerateDiagram) {
    const typeHint =
      intent.recommendedDiagramType === 'sequenceDiagram'
        ? 'sequenceDiagram'
        : intent.recommendedDiagramType === 'erDiagram'
          ? 'erDiagram'
          : intent.recommendedDiagramType === 'classDiagram'
            ? 'classDiagram'
            : intent.recommendedDiagramType === 'stateDiagram-v2'
              ? 'stateDiagram-v2'
              : intent.recommendedDiagramType === 'mindmap'
                ? 'mindmap'
                : 'flowchart TD';

    hints.push(
      `Mermaid Diagram Rule: Include exactly 1 clean, valid \`\`\`mermaid code block (recommended type: \`${typeHint}\`). ` +
        'NEVER draw ASCII art box diagrams. Use simple alphanumeric node IDs (e.g. A, B, Layer7, Node1) and wrap node labels with spaces or punctuation in double quotes like `A["Application Layer (HTTP/DNS)"]`. Keep labels concise (2–6 words) and verify balanced quotes/brackets so Mermaid renders cleanly.'
    );
  } else {
    hints.push('Do NOT include a Mermaid diagram unless strictly needed for clarity.');
  }

  return hints.join('\n');
}
