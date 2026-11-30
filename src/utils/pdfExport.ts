import type { ReferenceImageItem } from '../types/tutor';

const PAGE_WIDTH = 612; // US Letter width in pt
const PAGE_HEIGHT = 792; // US Letter height in pt
const MARGIN_X = 50;
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 54;
const LINE_HEIGHT = 15;
const MAX_CHARS_PER_LINE = 82;

function toAsciiSafe(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E\n]/g, ' ');
}

function escapePdfString(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function wrapPdfLines(rawText: string, maxChars = MAX_CHARS_PER_LINE): string[] {
  const normalized = toAsciiSafe(rawText);
  const paragraphs = normalized.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmedRight = para.replace(/\s+$/g, '');
    if (!trimmedRight) {
      lines.push('');
      continue;
    }

    const words = trimmedRight.split(/\s+/);
    let current = '';

    for (const word of words) {
      if (word.length > maxChars) {
        if (current) {
          lines.push(current);
          current = '';
        }
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars));
        }
        continue;
      }

      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length <= maxChars) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }

    if (current) lines.push(current);
  }

  return lines.length > 0 ? lines : [''];
}

export interface PdfMessageInput {
  title: string;
  subject: string;
  timestamp: string;
  author: string;
  content: string;
  referenceImages?: ReferenceImageItem[];
}

export function buildMessagePdfDocument(input: PdfMessageInput): string {
  const headerLines = [
    `Tutor AI Agent - ${input.subject || 'Study Notes'}`,
    `${input.title || 'Message Export'} | ${input.author || 'Tutor AI Agent'} | ${input.timestamp || 'Now'}`,
    '-'.repeat(72),
    '',
  ];
  const bodyLines = wrapPdfLines(input.content || '');
  const visualLines: string[] = [];
  if (input.referenceImages && input.referenceImages.length > 0) {
    visualLines.push('', 'Reference Visuals & Sources:', '-'.repeat(32));
    input.referenceImages.forEach((img, idx) => {
      const label = `${idx + 1}. ${img.title} (${img.sourceName})`;
      visualLines.push(...wrapPdfLines(label));
      if (img.caption && img.caption !== img.title) {
        visualLines.push(...wrapPdfLines(`   Caption: ${img.caption}`));
      }
      visualLines.push(...wrapPdfLines(`   Source: ${img.sourceUrl}`));
    });
  }
  const allLines = [...headerLines, ...bodyLines, ...visualLines];

  const usableHeight = PAGE_HEIGHT - MARGIN_TOP - MARGIN_BOTTOM;
  const linesPerPage = Math.max(10, Math.floor(usableHeight / LINE_HEIGHT));

  const pages: string[][] = [];
  for (let i = 0; i < allLines.length; i += linesPerPage) {
    pages.push(allLines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push(['']);

  // PDF object IDs:
  // 1: Catalog
  // 2: Pages
  // 3: Font (Helvetica)
  // 4..: alternating Page object and Content stream object
  const objects: string[] = [];
  const pageIds: number[] = [];

  let nextId = 4;
  const pageEntries: Array<{ pageId: number; contentId: number; stream: string }> = [];

  for (const pageLines of pages) {
    const pageId = nextId++;
    const contentId = nextId++;
    pageIds.push(pageId);

    const textOps: string[] = ['BT', '/F1 10.5 Tf', `${LINE_HEIGHT} TL`, `${MARGIN_X} ${PAGE_HEIGHT - MARGIN_TOP} Td`];
    pageLines.forEach((line, idx) => {
      const escaped = escapePdfString(line);
      if (idx === 0) {
        textOps.push(`(${escaped}) Tj`);
      } else {
        textOps.push(`T* (${escaped}) Tj`);
      }
    });
    textOps.push('ET');

    pageEntries.push({
      pageId,
      contentId,
      stream: textOps.join('\n'),
    });
  }

  objects[1] = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  objects[2] = `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>\nendobj\n`;
  objects[3] = '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n';

  for (const entry of pageEntries) {
    objects[entry.pageId] =
      `${entry.pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      `/Resources << /Font << /F1 3 0 R >> >> /Contents ${entry.contentId} 0 R >>\nendobj\n`;

    objects[entry.contentId] =
      `${entry.contentId} 0 obj\n<< /Length ${entry.stream.length} >>\nstream\n${entry.stream}\nendstream\nendobj\n`;
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = pdf.length;
    pdf += objects[id];
  }

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length}\n`;
  pdf += '0000000000 65535 f \n';
  for (let id = 1; id < objects.length; id += 1) {
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return pdf;
}

export function downloadMessageAsPdf(input: PdfMessageInput): void {
  const pdfText = buildMessagePdfDocument(input);
  const bytes = new Uint8Array(pdfText.length);
  for (let i = 0; i < pdfText.length; i += 1) {
    bytes[i] = pdfText.charCodeAt(i) & 0xff;
  }

  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const slug = (input.subject || 'tutor-note')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);

  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug || 'tutor_message'}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
