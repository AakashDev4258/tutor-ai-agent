import React, { useEffect, useState } from 'react';
import { FontSizeOption } from '../types/tutor';
import { formatStudentFirstName } from '../utils/landingDashboard';
import { LandingSphereCanvas } from './LandingSphereCanvas';

interface NewChatDashboardProps {
  studentName?: string;
  subject: string;
  fontSize?: FontSizeOption;
  hasCustomWallpaper?: boolean;
  heroComposer: React.ReactNode;
  onOpenStudyPlanner?: () => void;
  onOpenExamPrep?: () => void;
  onExplainTopic?: () => void;
}

export const NewChatDashboard: React.FC<NewChatDashboardProps> = ({
  studentName,
  hasCustomWallpaper = false,
  heroComposer,
}) => {
  const [sphereSize, setSphereSize] = useState<number>(188);
  const firstName = formatStudentFirstName(studentName);

  useEffect(() => {
    const syncSphereSize = () => {
      const w = window.innerWidth;
      if (w < 420) {
        setSphereSize(144);
      } else if (w < 768) {
        setSphereSize(168);
      } else {
        setSphereSize(192);
      }
    };
    syncSphereSize();
    window.addEventListener('resize', syncSphereSize);
    return () => window.removeEventListener('resize', syncSphereSize);
  }, []);

  return (
    <section
      data-testid="new-chat-dashboard"
      aria-label="Tutor AI Agent New Chat Dashboard"
      className="relative w-full min-h-full flex flex-col items-center justify-center py-4 sm:py-8 px-1 sm:px-4 overflow-x-hidden"
    >
      {/* Subtle Radial Purple & Indigo Atmospheric Lighting */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-300 ${
          hasCustomWallpaper ? 'opacity-35 dark:opacity-50' : 'opacity-100'
        }`}
      >
        <div
          className="absolute left-1/2 top-2 sm:top-6 -translate-x-1/2 w-[340px] sm:w-[520px] h-[280px] sm:h-[360px]"
          style={{
            background:
              'radial-gradient(closest-side, rgba(126, 59, 242, 0.16) 0%, rgba(59, 130, 246, 0.06) 46%, transparent 94%)',
          }}
        />
        <div
          className="hidden sm:block absolute left-1/2 bottom-0 -translate-x-1/2 w-[620px] h-[180px]"
          style={{
            background:
              'radial-gradient(closest-side, rgba(109, 40, 217, 0.14) 0%, rgba(67, 56, 202, 0.05) 48%, transparent 94%)',
          }}
        />
      </div>

      <div className="relative z-10 w-full max-w-4xl mx-auto flex flex-col items-center text-center gap-5 sm:gap-7">
        {/* Live 3D Animated AI Sphere */}
        <div className="flex flex-col items-center justify-center pt-1">
          <LandingSphereCanvas sizePx={sphereSize} />
        </div>

        {/* Personalized Greeting & Headline */}
        <div className="tutor-landing-fade space-y-2.5 max-w-2xl px-2">
          <p
            className={`text-base sm:text-xl font-bold tracking-tight bg-gradient-to-r dark:from-[#a78bfa] dark:via-[#60a5fa] dark:to-[#c084fc] from-[#6d28d9] via-[#4f46e5] to-[#7e22ce] bg-clip-text text-transparent ${
              hasCustomWallpaper
                ? 'dark:drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)] drop-shadow-[0_1px_10px_rgba(255,255,255,0.85)]'
                : ''
            }`}
          >
            Hi, {firstName}
          </p>
          <h2
            className={`landing-hero-heading font-bold tracking-tight dark:text-white text-slate-900 leading-tight [text-wrap:balance] ${
              hasCustomWallpaper
                ? 'dark:drop-shadow-[0_2px_16px_rgba(0,0,0,0.9)] drop-shadow-[0_1px_12px_rgba(255,255,255,0.9)]'
                : ''
            }`}
          >
            How can I help you learn today?
          </h2>
        </div>

        {/* Central Chat Composer */}
        <div className="tutor-landing-fade w-full px-0.5 sm:px-0">
          {heroComposer}
        </div>
      </div>
    </section>
  );
};
