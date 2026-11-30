import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Clock,
  Code2,
  Copy,
  Edit3,
  FolderPlus,
  Layers,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  Puzzle,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  resolveStorageUrl,
  uploadFileToSupabaseStorage,
  validateClientFile,
} from '../services/storageService';
import {
  ChatSession,
  CodeSnippet,
  NavSection,
  StudentProfile,
  StudyArtifact,
  StudyProject,
  TutorPlugin,
} from '../types/tutor';
import {
  filterWorkspaceArtifacts,
  filterWorkspaceChats,
  formatCountdown,
} from '../utils/tutorMetrics';

export type StandardWorkspaceSection =
  | 'search'
  | 'projects'
  | 'artifacts'
  | 'code'
  | 'plugins'
  | 'history';

interface WorkspaceViewsProps {
  section: StandardWorkspaceSection;
  chats: ChatSession[];
  projects: StudyProject[];
  artifacts: StudyArtifact[];
  codeSnippets: CodeSnippet[];
  plugins: TutorPlugin[];
  onBackToChat: () => void;
  onSelectChat: (chatId: string) => void;
  onRenameChat: (chatId: string, newTitle: string) => Promise<void>;
  onDeleteChat: (chatId: string) => void;
  onDeleteAllChats?: () => void;
  onCreateProject: (project: Omit<StudyProject, 'id' | 'sessionCount' | 'lastStudied'>) => void;
  onStartProjectChat: (project: StudyProject) => void;
  onExplainCodeInChat: (snippet: CodeSnippet) => void;
  onTogglePlugin: (id: TutorPlugin['id']) => void;
}

export const WorkspaceViews: React.FC<WorkspaceViewsProps> = ({
  section,
  chats,
  projects,
  artifacts,
  codeSnippets,
  plugins,
  onBackToChat,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
  onDeleteAllChats,
  onCreateProject,
  onStartProjectChat,
  onExplainCodeInChat,
  onTogglePlugin,
}) => {
  const [query, setQuery] = useState('');
  const [newProjOpen, setNewProjOpen] = useState(false);
  const [projName, setProjName] = useState('');
  const [projCode, setProjCode] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projNotes, setProjNotes] = useState('');
  const [flippedCard, setFlippedCard] = useState<Record<string, boolean>>({});
  const [copiedSnippet, setCopiedSnippet] = useState<string | null>(null);
  const [editingChatId, setEditingChatId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);

  useEffect(() => {
    setConfirmDeleteAll(false);
  }, [section, chats.length]);

  const headerBar = (title: string, subtitle: string) => (
    <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b dark:border-[#24263a] border-slate-200">
      <div className="min-w-0">
        <h2 className="fluid-heading font-bold dark:text-white text-slate-900 [overflow-wrap:anywhere]">
          {title}
        </h2>
        <p className="text-xs dark:text-gray-400 text-slate-500 mt-0.5">{subtitle}</p>
      </div>
      <button
        type="button"
        onClick={onBackToChat}
        className="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg dark:bg-[#1b1c2a] bg-slate-100 border dark:border-[#2d2f45] border-slate-300 text-xs dark:text-purple-200 text-purple-800 hover:border-purple-500 flex items-center gap-1.5 transition whitespace-nowrap"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Back to Chat</span>
      </button>
    </div>
  );

  if (section === 'search') {
    const matchedChats = filterWorkspaceChats(chats, query);
    const matchedArtifacts = filterWorkspaceArtifacts(artifacts, query);

    return (
      <div className="w-full max-w-4xl mx-auto p-3.5 sm:p-6 rounded-2xl dark:bg-[#141520]/90 bg-white/95 backdrop-blur-md border dark:border-[#26283d] border-slate-200 shadow-2xl space-y-5 min-w-0">
        {headerBar('Search Knowledge Base', 'Filter across your study sessions and saved artifacts')}

        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-purple-400" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search subjects, session titles, or saved notes..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl dark:bg-[#0d0e16] bg-slate-50 border dark:border-[#2a2c42] border-slate-300 text-xs dark:text-white text-slate-900 focus:border-purple-500 focus:outline-none"
          />
        </div>

        <div className="space-y-4">
          <div>
            <h3 className="text-[11px] font-bold uppercase tracking-wider dark:text-gray-400 text-slate-500 mb-2">
              Matching Chats ({matchedChats.length})
            </h3>
            <div className="space-y-2">
              {matchedChats.map((chat) => (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => onSelectChat(chat.id)}
                  className="w-full text-left p-3 rounded-xl dark:bg-[#1a1b29] bg-slate-50 border dark:border-[#282a3e] border-slate-200 hover:border-purple-500/60 transition flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold dark:text-white text-slate-900 truncate">
                      {chat.title}
                    </p>
                    <p className="text-[11px] dark:text-gray-400 text-slate-500 truncate mt-0.5">
                      {chat.subject}
                      {chat.lastMessagePreview ? ` · ${chat.lastMessagePreview}` : ''}
                    </p>
                  </div>
                  <span className="text-[10px] dark:text-purple-300 text-purple-700 shrink-0">
                    Open →
                  </span>
                </button>
              ))}
              {matchedChats.length === 0 && (
                <p className="text-xs dark:text-gray-400 text-slate-500 py-3">
                  {query
                    ? `No chats match "${query}".`
                    : 'No study sessions yet. Start a New Chat to begin.'}
                </p>
              )}
            </div>
          </div>

          {matchedArtifacts.length > 0 && (
            <div>
              <h3 className="text-[11px] font-bold uppercase tracking-wider dark:text-gray-400 text-slate-500 mb-2">
                Matching Artifacts ({matchedArtifacts.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {matchedArtifacts.map((art) => (
                  <div
                    key={art.id}
                    className="p-3 rounded-xl dark:bg-[#1a1b29] bg-slate-50 border dark:border-[#282a3e] border-slate-200"
                  >
                    <p className="text-xs font-semibold dark:text-purple-200 text-purple-900">
                      {art.title}
                    </p>
                    <p className="text-[11px] dark:text-gray-400 text-slate-500 mt-1 line-clamp-2">
                      {art.content}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (section === 'projects') {
    const handleAddProject = (e: React.FormEvent) => {
      e.preventDefault();
      if (!projName.trim()) return;
      onCreateProject({
        name: projName.trim(),
        courseCode: projCode.trim() || 'STUDY',
        description: projDesc.trim() || 'Custom course study workspace.',
        syllabusNotes: projNotes.trim(),
      });
      setProjName('');
      setProjCode('');
      setProjDesc('');
      setProjNotes('');
      setNewProjOpen(false);
    };

    return (
      <div className="w-full max-w-4xl mx-auto p-3.5 sm:p-6 rounded-2xl dark:bg-[#141520]/90 bg-white/95 backdrop-blur-md border dark:border-[#26283d] border-slate-200 shadow-2xl space-y-5 min-w-0">
        {headerBar('Study Projects & Courses', 'Group syllabus context and launch course-aware tutoring')}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setNewProjOpen((v) => !v)}
            className="min-h-[42px] sm:min-h-0 purple-glow-btn px-3.5 py-2 rounded-xl text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <FolderPlus className="w-4 h-4" />
            <span>{newProjOpen ? 'Cancel' : 'New Study Project'}</span>
          </button>
        </div>

        {newProjOpen && (
          <form
            onSubmit={handleAddProject}
            className="p-4 rounded-xl dark:bg-[#0e0f17] bg-slate-50 border dark:border-purple-500/30 border-purple-200 space-y-3 text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={projName}
                onChange={(e) => setProjName(e.target.value)}
                placeholder="Course name (e.g. Operating Systems)"
                className="sm:col-span-2 px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
              />
              <input
                type="text"
                value={projCode}
                onChange={(e) => setProjCode(e.target.value)}
                placeholder="Code (e.g. CS 410)"
                className="px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
              />
            </div>
            <input
              type="text"
              value={projDesc}
              onChange={(e) => setProjDesc(e.target.value)}
              placeholder="Short course overview"
              className="w-full px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
            />
            <textarea
              rows={2}
              value={projNotes}
              onChange={(e) => setProjNotes(e.target.value)}
              placeholder="Syllabus topics or exam focus to inject into Tutor AI..."
              className="w-full px-3 py-2 rounded-lg dark:bg-[#171826] bg-white border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                className="purple-glow-btn px-4 py-2 rounded-lg text-white font-semibold"
              >
                Create Project
              </button>
            </div>
          </form>
        )}

        {projects.length === 0 ? (
          <div className="p-6 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 text-center text-xs dark:text-gray-400 text-slate-500">
            No study projects saved yet. Click &ldquo;New Study Project&rdquo; to organize a course syllabus.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {projects.map((proj) => (
              <div
                key={proj.id}
                className="p-4 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold dark:text-purple-300 text-purple-700">
                      {proj.courseCode} · {proj.sessionCount} sessions
                    </span>
                    <span className="text-[10px] dark:text-gray-400 text-slate-500">
                      {proj.lastStudied}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold dark:text-white text-slate-900">{proj.name}</h3>
                  <p className="text-xs dark:text-gray-300 text-slate-600 leading-relaxed">
                    {proj.description}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onStartProjectChat(proj)}
                  className="w-full py-2 px-3 rounded-lg dark:bg-purple-950/60 bg-purple-100 border dark:border-purple-500/30 border-purple-300 dark:text-purple-200 text-purple-900 text-xs font-semibold hover:border-purple-400 transition flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Start Scoped Tutor Chat</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (section === 'artifacts') {
    return (
      <div className="w-full max-w-4xl mx-auto p-3.5 sm:p-6 rounded-2xl dark:bg-[#141520]/90 bg-white/95 backdrop-blur-md border dark:border-[#26283d] border-slate-200 shadow-2xl space-y-5 min-w-0">
        {headerBar('Saved Study Artifacts', 'Study plans, formula cheat sheets, and interactive flashcards')}

        {artifacts.length === 0 ? (
          <div className="p-6 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 text-center text-xs dark:text-gray-400 text-slate-500">
            No saved artifacts yet. Hover or tap any AI tutor message and click &ldquo;Save Artifact&rdquo;, or save flashcards from Exam Prep.
          </div>
        ) : (
          <div className="space-y-4">
            {artifacts.map((art) => (
              <div
                key={art.id}
                className="p-3.5 sm:p-4 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 space-y-3 min-w-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] dark:text-purple-300 text-purple-700 font-medium [overflow-wrap:anywhere]">
                      {art.subject} · {art.kind} · {art.createdAt}
                    </p>
                    <h3 className="text-sm font-bold dark:text-white text-slate-900 mt-0.5 [overflow-wrap:anywhere]">
                      {art.title}
                    </h3>
                  </div>
                  <Layers className="w-4 h-4 text-purple-400 shrink-0" />
                </div>

                {art.cards && art.cards.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {art.cards.map((card, idx) => {
                      const key = `${art.id}-${idx}`;
                      const isFlipped = Boolean(flippedCard[key]);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() =>
                            setFlippedCard((prev) => ({ ...prev, [key]: !prev[key] }))
                          }
                          className="text-left p-3 rounded-xl dark:bg-[#0e0f17] bg-white border dark:border-purple-500/25 border-purple-200 hover:border-purple-400 transition flex flex-col justify-between min-h-[112px] min-w-0 [overflow-wrap:anywhere]"
                        >
                          <span className="text-[10px] uppercase tracking-wider dark:text-purple-400 text-purple-600 font-bold">
                            {isFlipped ? 'Answer' : `Card ${idx + 1} · Tap to Flip`}
                          </span>
                          <p className="text-xs dark:text-gray-200 text-slate-800 mt-1.5 leading-relaxed">
                            {isFlipped ? card.back : card.front}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <pre className="p-3 rounded-xl dark:bg-[#0e0f17] bg-white border dark:border-[#24263a] border-slate-200 text-xs dark:text-purple-200 text-slate-800 whitespace-pre-wrap break-words overflow-x-auto leading-relaxed font-mono">
                    {art.content}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (section === 'code') {
    return (
      <div className="w-full max-w-4xl mx-auto p-3.5 sm:p-6 rounded-2xl dark:bg-[#141520]/90 bg-white/95 backdrop-blur-md border dark:border-[#26283d] border-slate-200 shadow-2xl space-y-5 min-w-0">
        {headerBar('Code & Lab Snippets', 'Inspect saved code snippets or send directly to Tutor AI for walkthroughs')}

        {codeSnippets.length === 0 ? (
          <div className="p-6 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 text-center text-xs dark:text-gray-400 text-slate-500">
            No code snippets saved yet. Click &ldquo;Save to Code&rdquo; on any code block in chat.
          </div>
        ) : (
          <div className="space-y-4">
            {codeSnippets.map((snip) => (
              <div
                key={snip.id}
                className="rounded-xl overflow-hidden border dark:border-[#2a2c40] border-slate-300 dark:bg-[#0c0d14] bg-slate-900 text-gray-100 max-w-full"
              >
                <div className="px-3 sm:px-4 py-2.5 dark:bg-[#161724] bg-slate-800 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <Code2 className="w-4 h-4 text-purple-400 shrink-0" />
                    <span className="text-xs font-bold break-all">{snip.filename}</span>
                    <span className="text-[10px] text-gray-400">· {snip.subject}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(snip.code).catch(() => {});
                        setCopiedSnippet(snip.id);
                        setTimeout(() => setCopiedSnippet(null), 1500);
                      }}
                      className="min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-[11px] flex items-center gap-1"
                    >
                      {copiedSnippet === snip.id ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedSnippet === snip.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onExplainCodeInChat(snip)}
                      className="min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded purple-glow-btn text-white text-[11px] font-semibold flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Explain in Chat</span>
                    </button>
                  </div>
                </div>
                <p className="px-3 sm:px-4 pt-2.5 text-[11px] text-gray-400 [overflow-wrap:anywhere]">{snip.description}</p>
                <pre className="p-3 sm:p-4 overflow-x-auto max-w-full text-xs leading-relaxed font-mono text-purple-100">
                  <code>{snip.code}</code>
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (section === 'plugins') {
    return (
      <div className="w-full max-w-4xl mx-auto p-3.5 sm:p-6 rounded-2xl dark:bg-[#141520]/90 bg-white/95 backdrop-blur-md border dark:border-[#26283d] border-slate-200 shadow-2xl space-y-5 min-w-0">
        {headerBar('Tutor Plugins & Learning Modes', 'Toggle active AI teaching strategies applied to every Tutor AI reply')}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {plugins.map((plugin) => (
            <div
              key={plugin.id}
              className={`p-4 rounded-xl border transition flex flex-col justify-between gap-3 ${
                plugin.enabled
                  ? 'dark:bg-[#1a1829] bg-purple-50 border-purple-500/40'
                  : 'dark:bg-[#151622] bg-slate-50 dark:border-[#26283b] border-slate-200'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-xs font-bold dark:text-white text-slate-900 flex items-center gap-1.5">
                    <Puzzle className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                    <span>{plugin.name}</span>
                  </h3>
                  <p className="text-[11px] dark:text-gray-300 text-slate-600 mt-1.5 leading-relaxed">
                    {plugin.description}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t dark:border-white/5 border-slate-200">
                <span className="text-[10px] font-semibold uppercase tracking-wider dark:text-gray-400 text-slate-500">
                  {plugin.enabled ? 'Active' : 'Disabled'}
                </span>
                <button
                  type="button"
                  onClick={() => onTogglePlugin(plugin.id)}
                  className={`min-h-[36px] sm:min-h-0 px-3 py-1 rounded-lg text-[11px] font-semibold transition ${
                    plugin.enabled
                      ? 'bg-purple-600 text-white'
                      : 'dark:bg-[#232538] bg-slate-200 dark:text-gray-300 text-slate-700'
                  }`}
                >
                  {plugin.enabled ? 'Enabled' : 'Enable'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // section === 'history'
  return (
    <div className="w-full max-w-4xl mx-auto p-3.5 sm:p-6 rounded-2xl dark:bg-[#141520]/90 bg-white/95 backdrop-blur-md border dark:border-[#26283d] border-slate-200 shadow-2xl space-y-5 min-w-0">
      {headerBar('All Chats and Tasks', 'Switch between past study sessions, rename titles, or clean up old threads')}

      {chats.length > 0 && onDeleteAllChats && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] dark:text-gray-400 text-slate-500">
            {chats.length} {chats.length === 1 ? 'conversation' : 'conversations'}
          </span>
          {confirmDeleteAll ? (
            <div className="flex items-center gap-2">
              <span className="text-[11px] dark:text-rose-300 text-rose-700">
                Delete all chat history?
              </span>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteAll(false);
                  onDeleteAllChats();
                }}
                className="min-h-[34px] sm:min-h-0 px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold transition"
              >
                Confirm Delete All
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteAll(false)}
                className="min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded-lg dark:bg-[#232538] bg-slate-200 dark:text-gray-200 text-slate-800 text-[11px] transition"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDeleteAll(true)}
              className="min-h-[34px] sm:min-h-0 px-3 py-1 rounded-lg dark:bg-rose-950/40 bg-rose-50 border dark:border-rose-500/35 border-rose-200 dark:text-rose-300 text-rose-700 hover:bg-rose-500/20 text-[11px] font-medium flex items-center gap-1.5 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete All</span>
            </button>
          )}
        </div>
      )}

      {chats.length === 0 ? (
        <p className="text-xs dark:text-gray-400 text-slate-500 py-4 text-center">
          No saved study sessions yet.
        </p>
      ) : (
        <div className="space-y-2">
          {chats.map((chat) => {
            const isEditing = editingChatId === chat.id;
            return (
              <div
                key={chat.id}
                className="p-3.5 rounded-xl dark:bg-[#181926] bg-slate-50 border dark:border-[#2a2c40] border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3"
              >
                {isEditing ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (editingTitle.trim()) {
                        await onRenameChat(chat.id, editingTitle.trim());
                      }
                      setEditingChatId(null);
                    }}
                    className="flex-1 flex flex-wrap items-center gap-2"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={editingTitle}
                      onChange={(e) => setEditingTitle(e.target.value)}
                      className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg dark:bg-[#0e0f17] bg-white border dark:border-purple-500/40 border-purple-300 text-xs dark:text-white text-slate-900"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="submit"
                        className="min-h-[34px] sm:min-h-0 px-2.5 py-1 rounded-lg purple-glow-btn text-white text-[11px] font-semibold"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingChatId(null)}
                        className="min-h-[34px] sm:min-h-0 px-2 py-1 rounded-lg dark:bg-[#232538] bg-slate-200 text-[11px]"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSelectChat(chat.id)}
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="flex items-center gap-2">
                      <MessageSquare className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                      <span className="text-xs font-bold dark:text-white text-slate-900 truncate">
                        {chat.title}
                      </span>
                    </div>
                    <p className="text-[11px] dark:text-gray-400 text-slate-500 mt-0.5 truncate">
                      {chat.subject} · {chat.timeAgo}
                      {chat.lastMessagePreview ? ` · ${chat.lastMessagePreview}` : ''}
                    </p>
                  </button>
                )}

                {!isEditing && (
                  <div className="flex items-center justify-end gap-1.5 shrink-0">
                    <button
                      type="button"
                      aria-label={`Rename ${chat.title}`}
                      onClick={() => {
                        setEditingChatId(chat.id);
                        setEditingTitle(chat.title);
                      }}
                      className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 rounded-lg flex items-center justify-center dark:text-gray-400 text-slate-500 hover:text-purple-400 dark:hover:bg-white/5 hover:bg-slate-200 transition"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectChat(chat.id)}
                      className="min-h-[36px] sm:min-h-0 px-3 py-1 rounded-lg dark:bg-purple-950/60 bg-purple-100 dark:text-purple-200 text-purple-900 text-[11px] font-medium"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${chat.title}`}
                      title={`Delete ${chat.title}`}
                      onClick={() => onDeleteChat(chat.id)}
                      className="w-9 h-9 sm:w-auto sm:h-auto sm:p-1.5 rounded-lg flex items-center justify-center dark:text-gray-400 text-slate-500 hover:text-rose-400 dark:hover:bg-rose-500/10 hover:bg-rose-50 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface UserSettingsModalProps {
  open: boolean;
  profile: StudentProfile;
  userEmail?: string;
  onClose: () => void;
  onSaveProfile: (partial: Partial<StudentProfile>) => Promise<void>;
  onSignOut: () => void;
}

export const UserSettingsModal: React.FC<UserSettingsModalProps> = ({
  open,
  profile,
  userEmail,
  onClose,
  onSaveProfile,
  onSignOut,
}) => {
  const [name, setName] = useState(profile.name);
  const [educationLevel, setEducationLevel] = useState(profile.educationLevel);
  const [subjectsText, setSubjectsText] = useState(profile.subjects.join(', '));
  const [learningGoals, setLearningGoals] = useState(profile.learningGoals);
  const [preferredStyle, setPreferredStyle] = useState(profile.preferredStyle);
  const [preferredLanguage, setPreferredLanguage] = useState(profile.preferredLanguage);
  const [persona, setPersona] = useState<StudentProfile['persona']>(profile.persona);
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState(profile.dailyGoalMinutes);
  const [avatarUrl, setAvatarUrl] = useState(profile.profilePictureUrl);
  const [resolvedAvatarUrl, setResolvedAvatarUrl] = useState('');
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(profile.name);
    setEducationLevel(profile.educationLevel);
    setSubjectsText(profile.subjects.join(', '));
    setLearningGoals(profile.learningGoals);
    setPreferredStyle(profile.preferredStyle);
    setPreferredLanguage(profile.preferredLanguage);
    setPersona(profile.persona);
    setDailyGoalMinutes(profile.dailyGoalMinutes);
    setAvatarUrl(profile.profilePictureUrl);
    setNotice(null);
  }, [open, profile]);

  useEffect(() => {
    let active = true;
    if (!avatarUrl) {
      setResolvedAvatarUrl('');
      return;
    }
    void resolveStorageUrl(avatarUrl).then((url) => {
      if (active) setResolvedAvatarUrl(url);
    });
    return () => {
      active = false;
    };
  }, [avatarUrl]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  if (!open) return null;

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateClientFile(file);
    if (err || !file.type.startsWith('image/')) {
      setNotice(err || 'Please upload a valid JPG or PNG avatar.');
      return;
    }
    setUploadingAvatar(true);
    setNotice(null);
    const uploaded = await uploadFileToSupabaseStorage(file, 'avatars');
    setUploadingAvatar(false);
    if (uploaded.storageRef || uploaded.downloadUrl) {
      setAvatarUrl(uploaded.storageRef || uploaded.downloadUrl || '');
      if (uploaded.downloadUrl) setResolvedAvatarUrl(uploaded.downloadUrl);
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setAvatarUrl(reader.result);
          setResolvedAvatarUrl(reader.result);
        }
      };
      reader.readAsDataURL(file);
      if (uploaded.storageWarning) {
        setNotice('Applied for this session. Persistent cross-device avatar uploads require Supabase Storage.');
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      await onSaveProfile({
        name: name.trim() || 'Student',
        profilePictureUrl: avatarUrl,
        educationLevel,
        subjects: subjectsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        learningGoals: learningGoals.trim(),
        preferredStyle,
        preferredLanguage,
        persona,
        dailyGoalMinutes: Number(dailyGoalMinutes) || 90,
      });
      onClose();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to save student profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
      <form
        onSubmit={(e) => void handleSave(e)}
        role="dialog"
        aria-label="Student Profile and Study Settings"
        className="w-full sm:max-w-lg glass-panel rounded-t-2xl sm:rounded-2xl shadow-2xl border dark:border-purple-500/30 border-slate-200 p-4 sm:p-5 space-y-4 text-xs dark:text-gray-200 text-slate-800 max-h-[90dvh] overflow-y-auto pb-safe"
      >
        <div className="flex items-center justify-between pb-3 border-b dark:border-gray-700/60 border-slate-200">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="w-4 h-4 text-purple-400 shrink-0" />
            <h3 className="text-sm font-bold dark:text-white text-slate-900 truncate">
              Student Profile &amp; Settings
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-9 h-9 rounded-md flex items-center justify-center dark:text-gray-400 text-slate-500 dark:hover:text-white hover:text-slate-900 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
          {/* Email & Avatar Row */}
          <div className="p-3 rounded-xl dark:bg-[#10111b] bg-slate-100 border dark:border-[#25273b] border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {resolvedAvatarUrl ? (
                <img
                  src={resolvedAvatarUrl}
                  alt={name}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover border border-purple-500/40 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-purple-700/70 border border-purple-400/40 text-purple-100 flex items-center justify-center font-bold text-sm shrink-0">
                  {(name || 'S').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold dark:text-white text-slate-900 truncate">
                  {userEmail || profile.email}
                </p>
                {profile.createdAtLabel && (
                  <p className="text-[10px] dark:text-gray-400 text-slate-500">
                    Member since {profile.createdAtLabel}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={avatarInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                onChange={(e) => void handleAvatarUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => avatarInputRef.current?.click()}
                className="px-2.5 py-1 rounded-lg dark:bg-[#1c1d2b] bg-white border dark:border-gray-700 border-slate-300 text-[11px] flex items-center gap-1"
              >
                {uploadingAvatar ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Upload className="w-3 h-3 text-purple-400" />
                )}
                <span>Photo</span>
              </button>
            </div>
          </div>

          {notice && (
            <p className="text-[11px] text-amber-300">{notice}</p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] uppercase font-bold dark:text-gray-400 text-slate-500 mb-1">
                Student Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg dark:bg-[#12131d] bg-slate-100 border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
              />
            </div>

            <div>
              <label className="block text-[10px] uppercase font-bold dark:text-gray-400 text-slate-500 mb-1">
                Education Level
              </label>
              <select
                value={educationLevel}
                onChange={(e) => setEducationLevel(e.target.value)}
                className="w-full px-3 py-2 rounded-lg dark:bg-[#12131d] bg-slate-100 border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
              >
                <option value="High School">High School</option>
                <option value="Undergraduate">Undergraduate</option>
                <option value="University">University</option>
                <option value="Graduate">Graduate</option>
                <option value="Professional Learner">Professional Learner</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase font-bold dark:text-gray-400 text-slate-500 mb-1">
              Preferred Subjects (comma-separated)
            </label>
            <input
              type="text"
              value={subjectsText}
              onChange={(e) => setSubjectsText(e.target.value)}
              placeholder="Computer Networks, Calculus III, Algorithms"
              className="w-full px-3 py-2 rounded-lg dark:bg-[#12131d] bg-slate-100 border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
            />
          </div>

          <div>
            <label className="block text-[10px] uppercase font-bold dark:text-gray-400 text-slate-500 mb-1">
              Learning Goals
            </label>
            <textarea
              rows={2}
              value={learningGoals}
              onChange={(e) => setLearningGoals(e.target.value)}
              placeholder="Master core systems concepts and score 90%+ on finals..."
              className="w-full px-3 py-2 rounded-lg dark:bg-[#12131d] bg-slate-100 border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] uppercase font-bold dark:text-gray-400 text-slate-500 mb-1">
                Tutoring Persona
              </label>
              <select
                value={persona}
                onChange={(e) => setPersona(e.target.value as StudentProfile['persona'])}
                className="w-full px-3 py-2 rounded-lg dark:bg-[#12131d] bg-slate-100 border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
              >
                <option value="Adaptive Tutor">Adaptive Tutor</option>
                <option value="Socratic Coach">Socratic Coach</option>
                <option value="Exam Crammer">Exam Crammer</option>
                <option value="Code Mentor">Code Mentor</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] uppercase font-bold dark:text-gray-400 text-slate-500 mb-1">
                Explanation Style
              </label>
              <select
                value={preferredStyle}
                onChange={(e) => setPreferredStyle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg dark:bg-[#12131d] bg-slate-100 border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
              >
                <option value="Step-by-step & clear">Step-by-step &amp; clear</option>
                <option value="Visual & intuitive">Visual &amp; intuitive</option>
                <option value="Concise & rigorous">Concise &amp; rigorous</option>
                <option value="Practice-heavy">Practice-heavy</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] uppercase font-bold dark:text-gray-400 text-slate-500 mb-1">
                Language
              </label>
              <input
                type="text"
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value)}
                className="w-full px-3 py-2 rounded-lg dark:bg-[#12131d] bg-slate-100 border dark:border-gray-700 border-slate-300 dark:text-white text-slate-900"
              />
            </div>
          </div>

          <div className="p-3 rounded-xl dark:bg-[#10111b] bg-slate-100 border dark:border-[#25273b] border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-purple-400" />
              <div>
                <p className="font-semibold dark:text-white text-slate-900">Focus Timer</p>
                <p className="text-[11px] dark:text-purple-300 text-purple-700 tabular-nums font-bold">
                  {formatCountdown(secondsLeft)}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTimerRunning((r) => !r)}
                className="px-2.5 py-1 rounded-lg purple-glow-btn text-white text-[11px] font-semibold flex items-center gap-1"
              >
                <Play className="w-3 h-3" />
                <span>{timerRunning ? 'Pause' : 'Start'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTimerRunning(false);
                  setSecondsLeft(25 * 60);
                }}
                aria-label="Reset timer"
                className="p-1.5 rounded-lg dark:bg-[#1c1d2b] bg-white border dark:border-gray-700 border-slate-300"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>

        <div className="pt-3 border-t dark:border-gray-700/60 border-slate-200 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              onClose();
              onSignOut();
            }}
            className="text-[11px] text-rose-400 hover:underline"
          >
            Sign Out
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-1.5 rounded-lg purple-glow-btn text-white font-semibold disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </form>
    </div>
  );
};
