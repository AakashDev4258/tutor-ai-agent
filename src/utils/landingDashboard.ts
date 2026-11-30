export interface LandingQuickAction {
  id: 'study-plan' | 'exam-prep' | 'explain-topic';
  title: string;
  description: string;
}

export interface SphereMotionTarget {
  rotYSpeed: number;
  rotXOffset: number;
  rotYOffset: number;
  floatY: number;
  breathScale: number;
}

/**
 * Extracts a clean display name from the student's profile name,
 * falling back to "Student" if missing or placeholder-like.
 */
export function formatStudentFirstName(fullName?: string | null): string {
  if (!fullName) return 'Student';
  const cleaned = fullName.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'Student';

  if (cleaned.includes('@')) {
    const localPart = cleaned.split('@')[0]?.replace(/[._-]+/g, ' ').trim();
    if (!localPart) return 'Student';
    const token = localPart.split(' ')[0] ?? '';
    return token ? token.charAt(0).toUpperCase() + token.slice(1, 24) : 'Student';
  }

  const firstToken = cleaned.split(' ')[0]?.replace(/[,:;!?.]+$/g, '') ?? '';
  if (!firstToken) return 'Student';
  return firstToken.slice(0, 28);
}

/**
 * Builds the 3 landing quick-action card descriptors shown on the New Chat dashboard.
 */
export function getLandingQuickActions(): LandingQuickAction[] {
  return [
    {
      id: 'study-plan',
      title: 'Create Study Plan',
      description:
        'Build a personalized study schedule based on your subjects and exam dates.',
    },
    {
      id: 'exam-prep',
      title: 'Prepare for Exams',
      description:
        'Practice questions, revise important concepts and test your exam readiness.',
    },
    {
      id: 'explain-topic',
      title: 'Explain a Topic',
      description:
        'Understand difficult concepts with personalized AI explanations.',
    },
  ];
}

/**
 * Builds a contextual starter prompt for the "Explain a Topic" quick action card.
 */
export function buildExplainTopicStarterPrompt(subject?: string | null): string {
  const cleanSubject = subject?.trim();
  if (!cleanSubject || cleanSubject.toLowerCase() === 'general studies') {
    return 'Explain a foundational concept step by step with an intuitive analogy and a quick check-in question at the end.';
  }
  return `Explain one of the core concepts in ${cleanSubject} step by step with an intuitive real-world example and a quick check-in question.`;
}

/**
 * Computes continuous, bounded 3D orb rotation, floating, and breathing kinematics.
 */
export function computeSphereMotionState(
  elapsedSec: number,
  pointerX: number,
  pointerY: number,
  reducedMotion: boolean
): SphereMotionTarget {
  if (reducedMotion) {
    return {
      rotYSpeed: 0,
      rotXOffset: 0,
      rotYOffset: 0,
      floatY: 0,
      breathScale: 1,
    };
  }

  const clampedX = Math.max(-1, Math.min(1, pointerX));
  const clampedY = Math.max(-1, Math.min(1, pointerY));

  return {
    rotYSpeed: 0.28,
    rotXOffset: Math.sin(elapsedSec * 0.45) * 0.08 + clampedY * 0.16,
    rotYOffset: clampedX * 0.22,
    floatY: Math.sin(elapsedSec * 1.15) * 0.045,
    breathScale: 1 + Math.sin(elapsedSec * 1.65) * 0.018,
  };
}
