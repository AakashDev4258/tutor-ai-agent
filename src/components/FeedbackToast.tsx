import React, { useEffect, useState } from 'react';
import { CheckCircle2, Info, X } from 'lucide-react';

export interface ToastNotice {
  id: number;
  title: string;
  body: string;
  variant?: 'feedback' | 'info';
}

interface FeedbackToastProps {
  notice: ToastNotice | null;
  durationMs?: number;
  onDismiss: () => void;
}

export const FeedbackToast: React.FC<FeedbackToastProps> = ({
  notice,
  durationMs = 3000,
  onDismiss,
}) => {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (!notice) return;
    setExiting(false);

    const fadeDelay = Math.max(400, durationMs - 240);
    const fadeTimer = window.setTimeout(() => setExiting(true), fadeDelay);
    const closeTimer = window.setTimeout(() => onDismiss(), durationMs);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(closeTimer);
    };
  }, [notice, durationMs, onDismiss]);

  if (!notice) return null;

  const isInfo = notice.variant === 'info';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-4 inset-x-3 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:max-w-sm z-[90] pointer-events-auto ${
        exiting ? 'tutor-toast-out' : 'tutor-toast-in'
      }`}
    >
      <div className="rounded-2xl dark:bg-[#141520]/95 bg-white/95 backdrop-blur-xl border border-purple-500/45 shadow-[0_14px_34px_rgba(126,59,242,0.34)] p-3.5 sm:p-4 flex items-start gap-3">
        <div className="w-8 h-8 rounded-xl dark:bg-purple-900/70 bg-purple-100 border border-purple-400/40 flex items-center justify-center shrink-0 mt-0.5">
          {isInfo ? (
            <Info className="w-4 h-4 text-purple-400" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-purple-400" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold dark:text-white text-slate-900 leading-snug">
            {notice.title}
          </p>
          <p className="text-[11px] dark:text-gray-300 text-slate-600 mt-1 leading-relaxed">
            {notice.body}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="p-1 rounded-lg dark:text-gray-400 text-slate-500 dark:hover:text-white hover:text-slate-900 transition shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
