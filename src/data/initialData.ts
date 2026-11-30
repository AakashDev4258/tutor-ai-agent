import { AppearanceSettings, TutorPlugin } from '../types/tutor';

export const INITIAL_APPEARANCE: AppearanceSettings = {
  wallpaper: 'rain',
  fontFamily: "'Courier New', Courier, monospace",
  fontSize: 'md',
  theme: 'dark',
  accent: 'purple',
  bubbleStyle: 'rounded',
};

export const INITIAL_PLUGINS: TutorPlugin[] = [
  {
    id: 'socratic',
    name: 'Socratic Quiz Mode',
    description: 'Follows explanations with a targeted check-for-understanding question.',
    enabled: true,
  },
  {
    id: 'planner',
    name: 'Time-Boxed Study Planner',
    description: 'Structures study requests into timed deep-focus blocks and breaks.',
    enabled: true,
  },
  {
    id: 'flashcards',
    name: 'Active Recall Flashcards',
    description: 'Highlights core definitions and formulas ready for flashcard review.',
    enabled: false,
  },
  {
    id: 'code',
    name: 'Step-by-Step Code Tutor',
    description: 'Includes annotated, runnable code snippets for technical topics.',
    enabled: true,
  },
];
