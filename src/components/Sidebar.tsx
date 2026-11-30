import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  CalendarCheck,
  ClipboardCheck,
  Code2,
  FolderKanban,
  GraduationCap,
  Layers,
  LogOut,
  MessageSquare,
  Plus,
  Puzzle,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { resolveStorageUrl } from '../services/storageService';
import { ChatSession, NavSection, StudentProfile } from '../types/tutor';

interface SidebarProps {
  chats: ChatSession[];
  activeChatId: string;
  activeSection: NavSection;
  profile: StudentProfile;
  focusMode: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSelectSection: (section: NavSection) => void;
  onSelectChat: (chatId: string) => void;
  onNewChat: () => void;
  onOpenSettings: () => void;
  onSignOut: () => void;
}

export const Sidebar: React.FC<SidebarProps> = React.memo(({
  chats,
  activeChatId,
  activeSection,
  profile,
  focusMode,
  mobileOpen,
  onCloseMobile,
  onSelectSection,
  onSelectChat,
  onNewChat,
  onOpenSettings,
  onSignOut,
}) => {
  const [folderImgError, setFolderImgError] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [resolvedAvatarUrl, setResolvedAvatarUrl] = useState('');
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const touchDeltaXRef = useRef(0);

  // Prevent background body scrolling when mobile/tablet drawer is open
  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen]);

  useEffect(() => {
    let active = true;
    setAvatarError(false);
    if (!profile.profilePictureUrl) {
      setResolvedAvatarUrl('');
      return;
    }
    void resolveStorageUrl(profile.profilePictureUrl).then((url) => {
      if (active) setResolvedAvatarUrl(url);
    });
    return () => {
      active = false;
    };
  }, [profile.profilePictureUrl]);

  const handleDrawerTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    touchDeltaXRef.current = 0;
  };

  const handleDrawerTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (!touchStartRef.current) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = Math.abs(touch.clientY - touchStartRef.current.y);
    if (Math.abs(dx) > dy) {
      touchDeltaXRef.current = dx;
    }
  };

  const handleDrawerTouchEnd = () => {
    if (touchDeltaXRef.current < -55) {
      onCloseMobile();
    }
    touchStartRef.current = null;
    touchDeltaXRef.current = 0;
  };

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'search',
      label: 'Search',
      icon: <Search className="w-4 h-4 text-gray-400 group-hover:text-purple-400 transition-colors" />,
    },
    {
      id: 'projects',
      label: 'Projects',
      icon: !folderImgError ? (
        <div className="w-4 h-4 relative flex items-center justify-center shrink-0">
          <img
            src="/src/assets/images/projects_folder.png"
            alt="Projects Folder"
            referrerPolicy="no-referrer"
            onError={() => setFolderImgError(true)}
            className="w-4 h-4 object-contain filter drop-shadow brightness-110 rounded-[2px]"
          />
        </div>
      ) : (
        <FolderKanban className="w-4 h-4 text-gray-400 group-hover:text-purple-400 transition-colors" />
      ),
    },
    {
      id: 'artifacts',
      label: 'Artifacts',
      icon: <Layers className="w-4 h-4 text-gray-400 group-hover:text-purple-400 transition-colors" />,
    },
    {
      id: 'code',
      label: 'Code',
      icon: <Code2 className="w-4 h-4 text-gray-400 group-hover:text-purple-400 transition-colors" />,
    },
    {
      id: 'plugins',
      label: 'Plugins',
      icon: <Puzzle className="w-4 h-4 text-gray-400 group-hover:text-purple-400 transition-colors" />,
    },
    {
      id: 'planner',
      label: 'Study Planner',
      icon: <CalendarCheck className="w-4 h-4 text-gray-400 group-hover:text-purple-400 transition-colors" />,
    },
    {
      id: 'exams',
      label: 'Exam Prep',
      icon: <ClipboardCheck className="w-4 h-4 text-gray-400 group-hover:text-purple-400 transition-colors" />,
    },
    {
      id: 'progress',
      label: 'My Progress',
      icon: <BarChart3 className="w-4 h-4 text-gray-400 group-hover:text-purple-400 transition-colors" />,
    },
  ];

  const recentChats = chats.slice(0, 6);

  const renderSidebarContent = (isMobileDrawer: boolean) => (
    <>
      {/* Top Brand & Action Area */}
      <div className="p-4 pb-2">
        <div className="flex items-center justify-between mb-5 px-1">
          <div className="flex items-center space-x-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shadow-lg border border-purple-400/30 shrink-0"
              style={{
                background: 'linear-gradient(135deg, var(--accent-from), var(--accent-to))',
                boxShadow: '0 8px 20px -6px var(--accent-glow)',
              }}
            >
              <GraduationCap className="w-5 h-5 text-white" />
            </div>
            <div className="overflow-hidden">
              <h1 className="text-sm font-bold tracking-tight dark:text-white text-slate-900 truncate">
                Tutor AI Agent
              </h1>
              <p className="text-[10px] dark:text-gray-400 text-slate-500 truncate tracking-tighter">
                Your Personal AI Learn...
              </p>
            </div>
          </div>
          {isMobileDrawer && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation"
              className="w-11 h-11 rounded-lg dark:bg-[#1a1b24] bg-slate-200 dark:text-slate-400 text-slate-600 dark:hover:text-white hover:text-slate-900 flex items-center justify-center transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Primary Action Button: + New Chat */}
        <button
          type="button"
          onClick={() => {
            onNewChat();
            if (isMobileDrawer) onCloseMobile();
          }}
          className="w-full min-h-[44px] lg:min-h-[38px] purple-glow-btn text-white font-semibold py-2.5 px-4 rounded-xl flex items-center justify-center gap-2 text-xs tracking-wide active:scale-[0.98] whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>New Chat</span>
        </button>

        {/* Sidebar Navigation List */}
        <nav className="mt-4 space-y-1 text-xs" aria-label="Workspace navigation">
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  if (isMobileDrawer) onCloseMobile();
                }}
                className={`w-full min-h-[44px] lg:min-h-[36px] flex items-center gap-3 px-3 py-2 rounded-lg transition-colors group whitespace-nowrap ${
                  isActive
                    ? 'dark:bg-[#1a1b29] bg-purple-100/80 dark:text-white text-purple-950 font-semibold border border-purple-500/25'
                    : 'dark:text-gray-300 text-slate-700 dark:hover:text-white hover:text-slate-950 dark:hover:bg-[#1a1b29] hover:bg-slate-200/70'
                }`}
              >
                {item.icon}
                <span className="tracking-wider">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Chats and Tasks History List */}
      <div className="flex-1 overflow-y-auto px-4 mt-2 border-t dark:border-[#1a1c2b] border-slate-200 pt-4">
        <div className="flex items-center justify-between text-[11px] font-semibold dark:text-gray-400 text-slate-500 tracking-wider mb-2 px-1">
          <span className="flex items-center gap-1.5 uppercase">
            <MessageSquare className="w-3.5 h-3.5 text-purple-400" />
            <span>Chats and Tasks</span>
          </span>
          <button
            type="button"
            onClick={() => {
              onSelectSection('history');
              if (isMobileDrawer) onCloseMobile();
            }}
            className="hover:text-purple-400 lowercase text-[10px] dark:text-gray-400 text-slate-500 underline whitespace-nowrap"
          >
            View all
          </button>
        </div>

        <div className="space-y-1 text-xs">
          {recentChats.length === 0 ? (
            <p className="text-[11px] dark:text-gray-500 text-slate-500 px-2 py-2">
              No chats yet. Click + New Chat to begin.
            </p>
          ) : (
            recentChats.map((chat) => {
              const isActive = activeSection === 'chat' && activeChatId === chat.id;
              return (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => {
                    onSelectChat(chat.id);
                    if (isMobileDrawer) onCloseMobile();
                  }}
                  className={`w-full text-left p-2.5 rounded-lg flex items-center justify-between cursor-pointer transition ${
                    isActive
                      ? 'dark:bg-[#181926] bg-purple-50 border border-purple-500/30 dark:text-purple-200 text-purple-950 font-medium dark:hover:bg-[#202233] hover:bg-purple-100/70'
                      : 'dark:hover:bg-[#181926]/70 hover:bg-slate-200/60 dark:text-gray-300 text-slate-700'
                  }`}
                >
                  <span className="truncate pr-2 min-w-0 flex-1" title={chat.title}>
                    {chat.title}
                  </span>
                  <span className="text-[10px] dark:text-gray-400 text-slate-500 shrink-0 tabular-nums">
                    {chat.timeAgo}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Bottom User Profile Bar */}
      <div className="p-3 border-t dark:border-[#1d1f30] border-slate-200 dark:bg-[#0c0d13] bg-slate-100/90 flex items-center justify-between safe-bottom">
        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            if (isMobileDrawer) onCloseMobile();
          }}
          className="flex items-center gap-2.5 overflow-hidden text-left hover:opacity-90 transition min-w-0"
        >
          {resolvedAvatarUrl && !avatarError ? (
            <img
              src={resolvedAvatarUrl}
              alt={profile.name}
              referrerPolicy="no-referrer"
              onError={() => setAvatarError(true)}
              className="w-8 h-8 rounded-full object-cover border border-purple-400/40 shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-purple-700/70 border border-purple-400/40 text-purple-100 flex items-center justify-center font-bold text-xs shrink-0">
              {(profile.name || 'S').charAt(0).toUpperCase()}
            </div>
          )}
          <div className="truncate">
            <p className="text-xs font-semibold dark:text-gray-200 text-slate-900 truncate">
              {profile.name}
            </p>
            <p className="text-[10px] dark:text-gray-400 text-slate-500 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" aria-hidden="true" />
              <span className="truncate">{profile.educationLevel || profile.tier}</span>
            </p>
          </div>
        </button>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              onOpenSettings();
              if (isMobileDrawer) onCloseMobile();
            }}
            aria-label="User Settings"
            title="User Settings"
            className="dark:text-gray-400 text-slate-500 dark:hover:text-white hover:text-slate-900 p-1.5 rounded-lg dark:hover:bg-[#1e202f] hover:bg-slate-200 transition"
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              onSignOut();
              if (isMobileDrawer) onCloseMobile();
            }}
            aria-label="Sign Out"
            title="Sign Out"
            className="dark:text-gray-400 text-slate-500 hover:text-rose-400 p-1.5 rounded-lg dark:hover:bg-[#1e202f] hover:bg-slate-200 transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <>
      {/* Desktop Left Sidebar */}
      {!focusMode && (
        <aside
          aria-label="Desktop Navigation"
          className="hidden lg:flex w-64 xl:w-80 min-w-[256px] max-w-[320px] dark:bg-[#0f1017] bg-slate-50 border-r dark:border-[#1e202f] border-slate-200 flex-col justify-between shrink-0 z-20 transition-all duration-200"
        >
          {renderSidebarContent(false)}
        </aside>
      )}

      {/* Mobile & Tablet Off-Canvas Drawer + Backdrop */}
      {mobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden transition-opacity"
          aria-hidden="true"
        />
      )}
      <aside
        aria-label="Mobile Navigation"
        aria-hidden={!mobileOpen}
        onTouchStart={handleDrawerTouchStart}
        onTouchMove={handleDrawerTouchMove}
        onTouchEnd={handleDrawerTouchEnd}
        className={`fixed top-0 bottom-0 left-0 w-[290px] max-w-[85vw] dark:bg-[#0d0e12] bg-slate-50 border-r dark:border-[#222330] border-slate-200 flex flex-col justify-between z-50 lg:hidden shadow-2xl transition-[transform,visibility] duration-200 ${
          mobileOpen
            ? 'translate-x-0 pointer-events-auto visible'
            : '-translate-x-full pointer-events-none invisible'
        }`}
      >
        {renderSidebarContent(true)}
      </aside>
    </>
  );
});
