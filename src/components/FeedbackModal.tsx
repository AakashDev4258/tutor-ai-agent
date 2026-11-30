import React, { useEffect, useState } from 'react';
import { AlertCircle, Flag, Loader2, X } from 'lucide-react';
import { ChatMessage } from '../types/tutor';
import {
  FEEDBACK_CATEGORIES,
  FeedbackCategory,
  validateFeedbackForm,
} from '../utils/messageActions';

interface FeedbackModalProps {
  open: boolean;
  message: ChatMessage | null;
  submitting: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (payload: {
    category: FeedbackCategory;
    description: string;
  }) => Promise<void>;
}

export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  open,
  message,
  submitting,
  serverError,
  onClose,
  onSubmit,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [description, setDescription] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedCategory('');
    setDescription('');
    setValidationError(null);
  }, [open, message?.id]);

  useEffect(() => {
    if (!open) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [open, submitting, onClose]);

  if (!open || !message) return null;

  const displayError = validationError || serverError;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const check = validateFeedbackForm({
      category: selectedCategory,
      description,
    });
    if (!check.ok) {
      setValidationError(check.error);
      return;
    }

    setValidationError(null);
    await onSubmit({
      category: check.category,
      description: check.description,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/65 backdrop-blur-sm overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-modal-title"
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl dark:bg-[#141520] bg-white border border-purple-500/35 shadow-[0_20px_50px_rgba(126,59,242,0.28)] p-5 sm:p-6 space-y-4 text-xs dark:text-gray-200 text-slate-800 max-h-[90dvh] overflow-y-auto pb-safe tutor-modal-in"
      >
        <div className="flex items-start justify-between gap-3 pb-3 border-b dark:border-white/10 border-slate-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg dark:bg-purple-950/80 bg-purple-100 border border-purple-500/40 flex items-center justify-center shrink-0">
              <Flag className="w-4 h-4 text-purple-400" />
            </div>
            <div className="min-w-0">
              <h2
                id="feedback-modal-title"
                className="text-sm font-bold dark:text-white text-slate-900"
              >
                Report Message &amp; Feedback
              </h2>
              <p className="text-[11px] dark:text-gray-400 text-slate-500">
                Help us improve Tutor AI Agent responses
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close feedback dialog"
            className="w-9 h-9 rounded-lg flex items-center justify-center dark:text-gray-400 text-slate-500 dark:hover:text-white hover:text-slate-900 dark:hover:bg-white/10 hover:bg-slate-100 transition shrink-0 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-2.5 rounded-xl dark:bg-[#0d0e16] bg-slate-100 border dark:border-[#24263b] border-slate-200 text-[11px] dark:text-gray-300 text-slate-600 line-clamp-2">
          <span className="font-semibold dark:text-purple-300 text-purple-700 mr-1.5">
            Message:
          </span>
          {message.content.slice(0, 220)}
          {message.content.length > 220 ? '...' : ''}
        </div>

        <fieldset className="space-y-2">
          <legend className="block text-[10px] font-bold uppercase tracking-wider dark:text-gray-400 text-slate-500 mb-1.5">
            Select Feedback Category <span className="text-rose-400">*</span>
          </legend>
          <div className="grid grid-cols-1 gap-1.5">
            {FEEDBACK_CATEGORIES.map((category) => {
              const selected = selectedCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={submitting}
                  onClick={() => {
                    setSelectedCategory(category);
                    setValidationError(null);
                  }}
                  className={`w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition ${
                    selected
                      ? 'dark:bg-purple-900/45 bg-purple-100 border-purple-500 dark:text-white text-purple-950 font-semibold shadow-[0_0_14px_rgba(126,59,242,0.2)]'
                      : 'dark:bg-[#0e0f17] bg-slate-50 dark:border-[#282a3e] border-slate-200 dark:text-gray-300 text-slate-700 hover:border-purple-400/70'
                  }`}
                >
                  <span>{category}</span>
                  <span
                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      selected
                        ? 'border-purple-400 bg-purple-500'
                        : 'dark:border-gray-600 border-slate-400'
                    }`}
                    aria-hidden="true"
                  >
                    {selected && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="feedback-details"
              className="block text-[10px] font-bold uppercase tracking-wider dark:text-gray-400 text-slate-500"
            >
              Additional Details {selectedCategory === 'Other' ? '(Required)' : '(Optional)'}
            </label>
            <span className="text-[10px] dark:text-gray-500 text-slate-400 tabular-nums">
              {description.length}/1000
            </span>
          </div>
          <textarea
            id="feedback-details"
            rows={3}
            maxLength={1000}
            disabled={submitting}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (validationError) setValidationError(null);
            }}
            placeholder="Share what was inaccurate, unclear, or could be improved..."
            className="w-full px-3 py-2 rounded-xl dark:bg-[#0e0f17] bg-slate-50 border dark:border-[#2a2c42] border-slate-300 dark:text-white text-slate-900 placeholder:text-gray-500 focus:border-purple-500 focus:outline-none resize-y min-h-[84px]"
          />
        </div>

        {displayError && (
          <div
            role="alert"
            className="p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-200 text-[11px] flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{displayError}</span>
          </div>
        )}

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t dark:border-white/10 border-slate-200">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl dark:bg-[#1b1c2a] bg-slate-200 dark:text-gray-200 text-slate-800 font-medium hover:opacity-90 transition disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl purple-glow-btn text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{submitting ? 'Submitting...' : 'Submit Feedback'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
