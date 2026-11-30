const MERMAID_HEADER_RE =
  /^\s*(?:%%\{[\s\S]*?\}%%\s*)?(?:flowchart(?:\s+(?:TB|TD|BT|RL|LR))?|graph(?:\s+(?:TB|TD|BT|RL|LR))?|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|mindmap|gantt|pie|gitGraph|journey|timeline|quadrantChart|block-beta|architecture-beta|xychart-beta)\b/i;

export interface StreamingMermaidState {
  hasIncompleteMermaidFence: boolean;
  completeBlocks: string[];
}

export function inspectStreamingMermaidFences(markdown: string): StreamingMermaidState {
  const source = markdown || '';
  const completeBlocks: string[] = [];
  const completeRe = /```mermaid\s*\n([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  let lastMatchedEnd = 0;

  while ((match = completeRe.exec(source)) !== null) {
    completeBlocks.push(match[1].trim());
    lastMatchedEnd = match.index + match[0].length;
  }

  const tail = source.slice(lastMatchedEnd);
  const hasIncompleteMermaidFence = /```mermaid\b/i.test(tail);

  return {
    hasIncompleteMermaidFence,
    completeBlocks,
  };
}

export function sanitizeMermaidCode(rawCode: string): string {
  let code = (rawCode || '').trim();

  // Strip accidental markdown fence wrappers if passed directly
  code = code.replace(/^```(?:mermaid)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim();

  // Normalize smart quotes and non-breaking spaces commonly emitted by LLMs
  code = code
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n/g, '\n');

  // Remove HTML break tags inside node labels only if unquoted; convert <br/> inside quotes safely to spaces
  code = code.replace(/<script[\s\S]*?<\/script>/gi, '');

  // If LLM emitted `graph` without direction, default to TD
  if (/^graph\s*\n/i.test(code)) {
    code = code.replace(/^graph\s*\n/i, 'graph TD\n');
  }
  if (/^flowchart\s*\n/i.test(code)) {
    code = code.replace(/^flowchart\s*\n/i, 'flowchart TD\n');
  }

  // Wrap unquoted flowchart labels containing parentheses/slashes/colons in quotes: A[Foo (Bar)] -> A["Foo (Bar)"]
  const lines = code.split('\n');
  const firstLine = lines[0]?.trim() || '';
  const isFlow = /^(?:flowchart|graph)\b/i.test(firstLine);

  if (isFlow) {
    const cleanedLines = lines.map((line, idx) => {
      if (idx === 0) return line;
      return line.replace(
        /\b([A-Za-z0-9_]+)\[([^\]"\n]+)\]/g,
        (_full, id: string, label: string) => {
          const safeLabel = label.replace(/"/g, "'").trim();
          return `${id}["${safeLabel}"]`;
        }
      );
    });
    code = cleanedLines.join('\n');
  }

  return code.trim();
}

export function isValidMermaidSyntaxHeader(code: string): boolean {
  const cleaned = sanitizeMermaidCode(code);
  if (!cleaned) return false;
  return MERMAID_HEADER_RE.test(cleaned);
}

/**
 * Strips potentially dangerous elements/attributes from rendered SVG markup
 * before injecting into the DOM.
 */
export function sanitizeSvgMarkup(svg: string): string {
  if (!svg || typeof svg !== 'string') return '';
  let out = svg.trim();
  if (!out.toLowerCase().includes('<svg')) return '';

  // Remove active script/embed elements completely
  out = out
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object\b[\s\S]*?<\/object>/gi, '')
    .replace(/<embed\b[\s\S]*?>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '');

  // Strip inline event handlers (onload=, onclick=, onerror=, etc.)
  out = out.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Neutralize javascript: or data:text/html URIs in href/xlink:href/src
  out = out.replace(
    /\b(href|xlink:href|src)\s*=\s*(?:"\s*(?:javascript:|data:text\/html)[^"]*"|'\s*(?:javascript:|data:text\/html)[^']*')/gi,
    '$1="#"'
  );

  return out;
}

export function buildDiagramDownloadFilename(title: string | undefined, ext: 'svg' | 'png'): string {
  const slug = (title || 'tutor_diagram')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return `${slug || 'tutor_diagram'}.${ext}`;
}
