import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  GraduationCap,
  Maximize2,
  Menu,
  Mic,
  Minimize2,
  MoreVertical,
  Palette,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { NavSection, StudentProfile } from '../types/tutor';

interface ChatHeaderProps {
  subject: string;
  activeSection: NavSection;
  focusMode: boolean;
  customizeOpen: boolean;
  isListeningVoice: boolean;
  persona: StudentProfile['persona'];
  onOpenMobileSidebar: () => void;
  onToggleFocusMode: () => void;
  onToggleCustomize: () => void;
  onToggleVoice: () => void;
  onGenerateQuiz: () => void;
  onExportMarkdown: () => void;
  onClearChat: () => void;
  onChangePersona: (persona: StudentProfile['persona']) => void;
}

const SECTION_LABELS: Record<NavSection, string> = {
  chat: 'Chat Session',
  search: 'Search Knowledge',
  projects: 'Study Projects',
  artifacts: 'Saved Artifacts',
  code: 'Code Sandbox',
  plugins: 'Tutor Plugins',
  planner: 'Study Planner',
  exams: 'Exam Prep & Diagnostic',
  progress: 'My Progress',
  history: 'All Chats & Tasks',
};

export const ChatHeader: React.FC<ChatHeaderProps> = ({
  subject,
  activeSection,
  focusMode,
  customizeOpen,
  isListeningVoice,
  persona,
  onOpenMobileSidebar,
  onToggleFocusMode,
  onToggleCustomize,
  onToggleVoice,
  onGenerateQuiz,
  onExportMarkdown,
  onClearChat,
  onChangePersona,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const desktopMenuRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktop = desktopMenuRef.current?.contains(target);
      const inMobile = mobileMenuRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const personas: StudentProfile['persona'][] = [
    'Adaptive Tutor',
    'Socratic Coach',
    'Exam Crammer',
    'Code Mentor',
  ];

  const renderTutorDropdown = () => (
    <div className="absolute right-0 mt-2 w-60 max-w-[calc(100vw-1.5rem)] glass-panel rounded-xl shadow-2xl border dark:border-purple-500/30 border-slate-200 py-1.5 z-50 text-xs">
      <button
        type="button"
        onClick={() => {
          setMenuOpen(false);
          onGenerateQuiz();
        }}
        className="w-full min-h-[40px] lg:min-h-0 px-3.5 py-2 text-left flex items-center gap-2.5 dark:text-gray-200 text-slate-700 dark:hover:bg-white/10 hover:bg-slate-100 transition"
      >
        <Sparkles className="w-3.5 h-3.5 text-purple-400 shrink-0" />
        <span>Quiz Me on Current Topic</span>
      </button>
      <button
        type="button"
        onClick={() => {
          setMenuOpen(false);
          onExportMarkdown();
        }}
        className="w-full min-h-[40px] lg:min-h-0 px-3.5 py-2 text-left flex items-center gap-2.5 dark:text-gray-200 text-slate-700 dark:hover:bg-white/10 hover:bg-slate-100 transition"
      >
        <Download className="w-3.5 h-3.5 text-purple-400 shrink-0" />
        <span>Export Notes (.md)</span>
      </button>
      <div className="my-1 border-t dark:border-gray-700/60 border-slate-200" />
      <div className="px-3.5 py-1 text-[10px] uppercase tracking-wider dark:text-gray-400 text-slate-500 font-semibold">
        Tutor Persona
      </div>
      {personas.map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => {
            onChangePersona(p);
            setMenuOpen(false);
          }}
          className="w-full min-h-[38px] lg:min-h-0 px-3.5 py-1.5 text-left flex items-center justify-between dark:text-gray-200 text-slate-700 dark:hover:bg-white/10 hover:bg-slate-100 transition"
        >
          <span>{p}</span>
          {persona === p && <CheckCircle2 className="w-3.5 h-3.5 text-purple-400 shrink-0" />}
        </button>
      ))}
      <div className="my-1 border-t dark:border-gray-700/60 border-slate-200" />
      <button
        type="button"
        onClick={() => {
          setMenuOpen(false);
          onClearChat();
        }}
        className="w-full min-h-[40px] lg:min-h-0 px-3.5 py-2 text-left flex items-center gap-2.5 text-rose-400 dark:hover:bg-rose-500/10 hover:bg-rose-50 transition"
      >
        <Trash2 className="w-3.5 h-3.5 shrink-0" />
        <span>Clear Conversation</span>
      </button>
    </div>
  );

  return (
    <>
      {/* Desktop Header */}
      <header className="hidden lg:flex h-14 dark:bg-[#12131c]/90 bg-white/90 border-b dark:border-[#202235] border-slate-200 px-5 items-center justify-end shrink-0 backdrop-blur-md z-20">
        {/* Chat Header Controls */}
        <div className="flex items-center space-x-2 shrink-0">
          <button
            type="button"
            onClick={onToggleFocusMode}
            title={focusMode ? 'Show Sidebar' : 'Focus Mode'}
            aria-label={focusMode ? 'Exit Focus Mode' : 'Focus Mode'}
            className={`p-1.5 rounded-lg transition ${
              focusMode
                ? 'text-purple-300 bg-purple-950/60 border border-purple-500/40'
                : 'dark:text-gray-400 text-slate-500 dark:hover:text-white hover:text-slate-900 dark:hover:bg-[#1f2133] hover:bg-slate-100'
            }`}
          >
            {focusMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onToggleCustomize}
            title="Font options"
            aria-label="Font options"
            className="p-1.5 rounded-lg dark:text-gray-400 text-slate-600 dark:hover:text-white hover:text-slate-900 dark:hover:bg-[#1f2133] hover:bg-slate-100 transition flex items-center text-xs font-bold font-serif"
          >
            Aa
          </button>

          <button
            type="button"
            onClick={onToggleCustomize}
            title="Customize Chat Appearance"
            className={`p-1.5 rounded-lg border transition flex items-center gap-1.5 text-xs px-2.5 whitespace-nowrap ${
              customizeOpen
                ? 'bg-purple-600 text-white border-purple-400 shadow'
                : 'dark:text-purple-300 text-purple-700 dark:bg-purple-950/60 bg-purple-50 dark:border-purple-500/30 border-purple-200 dark:hover:bg-purple-900/60 hover:bg-purple-100 dark:hover:text-white'
            }`}
          >
            <Palette className="w-4 h-4 dark:text-purple-400 text-purple-600" />
            <span className="hidden sm:inline text-[11px]">Theme</span>
          </button>

          <div className="relative" ref={desktopMenuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Tutor options menu"
              title="Tutor options"
              className="p-1.5 rounded-lg dark:text-gray-400 text-slate-500 dark:hover:text-white hover:text-slate-900 dark:hover:bg-[#1f2133] hover:bg-slate-100 transition"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {menuOpen && renderTutorDropdown()}
          </div>
        </div>
      </header>

      {/* Mobile & Tablet TopBar */}
      <header className="flex lg:hidden safe-top dark:bg-[#13141a]/95 bg-white/95 backdrop-blur-md border-b dark:border-[#222330]/80 border-slate-200 z-30 shrink-0 px-2.5 sm:px-4 py-2 items-center justify-between gap-2 shadow-lg">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            aria-label="Open Navigation"
            className="w-10 h-10 rounded-lg dark:bg-[#1a1b24] bg-slate-100 border dark:border-[#2b2d3d]/60 border-slate-200 flex items-center justify-center dark:text-purple-300 text-purple-700 active:scale-95 transition-all shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div
              className="relative w-8 h-8 rounded-lg hidden min-[360px]:flex items-center justify-center shadow-md shrink-0"
              style={{
                background: 'linear-gradient(135deg, var(--accent-from), var(--accent-to))',
              }}
            >
              <GraduationCap className="w-4 h-4 text-white" />
              <span
                className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-400 rounded-full border-2 dark:border-[#13141a] border-white"
                aria-hidden="true"
              />
            </div>
            <div className="flex flex-col leading-tight min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h1 className="font-bold text-xs tracking-wide dark:text-white text-slate-900 truncate">
                  Tutor AI Agent
                </h1>
                <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full shrink-0" aria-hidden="true" />
              </div>
              <span className="text-[10px] dark:text-purple-300/80 text-purple-700 truncate">
                {activeSection === 'chat' ? `Online • ${subject}` : SECTION_LABELS[activeSection]}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleCustomize}
            aria-label="Appearance Customization"
            className="h-10 px-2 sm:px-2.5 rounded-lg dark:bg-[#1a1b24] bg-slate-100 dark:hover:bg-[#222330] hover:bg-slate-200 border dark:border-[#2b2d3d]/70 border-slate-200 dark:text-purple-300 text-purple-700 flex items-center gap-1 text-xs active:scale-95 transition-all"
          >
            <span className="font-bold text-[11px]">Aa</span>
            <Palette className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onToggleVoice}
            aria-label={isListeningVoice ? 'Stop Voice Input' : 'AI Voice Input'}
            className={`w-10 h-10 rounded-lg border flex items-center justify-center active:scale-95 transition-all ${
              isListeningVoice
                ? 'bg-purple-600/25 border-purple-400 text-purple-300 shadow-[0_0_12px_rgba(139,92,246,0.35)]'
                : 'dark:bg-[#1a1b24] bg-slate-100 dark:hover:bg-[#222330] hover:bg-slate-200 dark:border-[#2b2d3d]/70 border-slate-200 dark:text-purple-300 text-purple-700'
            }`}
          >
            <Mic className="w-4 h-4" />
          </button>
          <div className="relative" ref={mobileMenuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Tutor options menu"
              className="w-10 h-10 rounded-lg dark:bg-[#1a1b24] bg-slate-100 dark:hover:bg-[#222330] hover:bg-slate-200 border dark:border-[#2b2d3d]/70 border-slate-200 dark:text-gray-300 text-slate-600 flex items-center justify-center active:scale-95 transition-all"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {menuOpen && renderTutorDropdown()}
          </div>
        </div>
      </header>
    </>
  );
};

