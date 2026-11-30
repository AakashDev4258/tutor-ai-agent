import { FontSizeOption } from '../types/tutor';

export interface FontScaleTokens {
  option: FontSizeOption;
  px: number;
  bodyClass: string;
  headingClass: string;
  compactClass: string;
  codeClass: string;
  composerClass: string;
}

const FONT_SCALE_MAP: Record<FontSizeOption, FontScaleTokens> = {
  sm: {
    option: 'sm',
    px: 12,
    bodyClass: 'text-[12px] leading-relaxed',
    headingClass: 'text-[14px] leading-snug',
    compactClass: 'text-[11px] leading-normal',
    codeClass: 'text-[11px] leading-relaxed',
    composerClass: 'text-[12px]',
  },
  md: {
    option: 'md',
    px: 14,
    bodyClass: 'text-[14px] leading-relaxed',
    headingClass: 'text-[16px] leading-snug',
    compactClass: 'text-[12px] leading-normal',
    codeClass: 'text-[12px] leading-relaxed',
    composerClass: 'text-[14px]',
  },
  lg: {
    option: 'lg',
    px: 16,
    bodyClass: 'text-[16px] leading-relaxed',
    headingClass: 'text-[18px] leading-snug',
    compactClass: 'text-[14px] leading-normal',
    codeClass: 'text-[14px] leading-relaxed',
    composerClass: 'text-[16px]',
  },
  xl: {
    option: 'xl',
    px: 19,
    bodyClass: 'text-[19px] leading-relaxed',
    headingClass: 'text-[22px] leading-snug',
    compactClass: 'text-[16px] leading-normal',
    codeClass: 'text-[16px] leading-relaxed',
    composerClass: 'text-[18px]',
  },
};

export function normalizeFontSize(
  value: unknown,
  fallback: FontSizeOption = 'md'
): FontSizeOption {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'sm' || normalized === 'md' || normalized === 'lg' || normalized === 'xl') {
      return normalized;
    }
  }
  return fallback;
}

export function getFontScale(value: unknown): FontScaleTokens {
  return FONT_SCALE_MAP[normalizeFontSize(value)];
}
