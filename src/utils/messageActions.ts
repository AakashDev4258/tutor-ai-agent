export type FeedbackCategory =
  | 'Inaccurate or misleading'
  | 'Incomplete explanation'
  | 'Formatting or display issue'
  | 'Off-topic or unhelpful'
  | 'Harmful or inappropriate'
  | 'Other';

export const FEEDBACK_CATEGORIES: FeedbackCategory[] = [
  'Inaccurate or misleading',
  'Incomplete explanation',
  'Formatting or display issue',
  'Off-topic or unhelpful',
  'Harmful or inappropriate',
  'Other',
];

export interface FloatingMenuAnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface FloatingMenuSize {
  width: number;
  height: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export function computeFloatingMenuPosition(
  anchor: FloatingMenuAnchorRect,
  menu: FloatingMenuSize,
  viewport: ViewportSize,
  margin = 10
): { top: number; left: number; placement: 'bottom' | 'top' } {
  const maxLeft = Math.max(margin, viewport.width - menu.width - margin);
  const preferredLeft = anchor.right - menu.width;
  const left = Math.min(maxLeft, Math.max(margin, preferredLeft));

  const spaceBelow = viewport.height - anchor.bottom - margin;
  const spaceAbove = anchor.top - margin;

  if (spaceBelow >= menu.height || spaceBelow >= spaceAbove) {
    const maxTop = Math.max(margin, viewport.height - menu.height - margin);
    const top = Math.min(maxTop, Math.max(margin, anchor.bottom + 6));
    return { top, left, placement: 'bottom' };
  }

  const top = Math.max(margin, anchor.top - menu.height - 6);
  return { top, left, placement: 'top' };
}

export function stripMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>-]{1,3}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateFeedbackForm(params: {
  category: string;
  description: string;
}): { ok: true; category: FeedbackCategory; description: string } | { ok: false; error: string } {
  const trimmedCategory = params.category.trim();
  if (!FEEDBACK_CATEGORIES.includes(trimmedCategory as FeedbackCategory)) {
    return { ok: false, error: 'Please select a feedback category before submitting.' };
  }

  const trimmedDescription = params.description.trim();
  if (trimmedCategory === 'Other' && trimmedDescription.length < 3) {
    return {
      ok: false,
      error: 'Please enter a short description when selecting "Other".',
    };
  }

  if (trimmedDescription.length > 1000) {
    return {
      ok: false,
      error: 'Feedback description must be 1,000 characters or fewer.',
    };
  }

  return {
    ok: true,
    category: trimmedCategory as FeedbackCategory,
    description: trimmedDescription,
  };
}
