import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileDown,
  Flag,
  GitBranch,
  Share2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  computeFloatingMenuPosition,
  FloatingMenuAnchorRect,
} from '../utils/messageActions';

interface MessageActionMenuProps {
  open: boolean;
  anchorRect: FloatingMenuAnchorRect | null;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
  isSpeaking: boolean;
  onClose: () => void;
  onBranchInNewChat: () => void;
  onShare: () => void;
  onToggleReadAloud: () => void;
  onExportPdf: () => void;
  onReportMessage: () => void;
}

const DESKTOP_MENU_WIDTH = 228;
const DESKTOP_MENU_HEIGHT = 240;

export const MessageActionMenu: React.FC<MessageActionMenuProps> = ({
  open,
  anchorRect,
  triggerRef,
  isSpeaking,
  onClose,
  onBranchInNewChat,
  onShare,
  onToggleReadAloud,
  onExportPdf,
  onReportMessage,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  useEffect(() => {
    const updateViewport = () => {
      setIsMobileViewport(window.innerWidth < 768);
    };
    updateViewport();
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  useLayoutEffect(() => {
    if (!open || isMobileViewport || !anchorRect) return;
    const measuredWidth = menuRef.current?.offsetWidth || DESKTOP_MENU_WIDTH;
    const measuredHeight = menuRef.current?.offsetHeight || DESKTOP_MENU_HEIGHT;
    const pos = computeFloatingMenuPosition(
      anchorRect,
      { width: measuredWidth, height: measuredHeight },
      { width: window.innerWidth, height: window.innerHeight },
      10
    );
    setCoords({ top: pos.top, left: pos.left });
  }, [open, isMobileViewport, anchorRect]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      if (triggerRef?.current?.contains(target)) return;
      onClose();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        triggerRef?.current?.focus();
        return;
      }

      const focusable = itemRefs.current.filter(
        (el): el is HTMLButtonElement => el !== null
      );
      if (focusable.length === 0) return;
      const currentIdx = focusable.findIndex((el) => el === document.activeElement);

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        const nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % focusable.length;
        focusable[nextIdx]?.focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        const prevIdx =
          currentIdx <= 0 ? focusable.length - 1 : currentIdx - 1;
        focusable[prevIdx]?.focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        focusable[0]?.focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        focusable[focusable.length - 1]?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown, true);

    const timer = window.setTimeout(() => {
      itemRefs.current[0]?.focus();
    }, 20);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, onClose, triggerRef]);

  if (!open || typeof document === 'undefined') return null;

  const actions = [
    {
      id: 'branch',
      label: 'Branch in new chat',
      icon: <GitBranch className="w-4 h-4 text-purple-400 shrink-0" />,
      danger: false,
      onSelect: () => {
        onClose();
        onBranchInNewChat();
      },
    },
    {
      id: 'share',
      label: 'Share',
      icon: <Share2 className="w-4 h-4 text-purple-400 shrink-0" />,
      danger: false,
      onSelect: () => {
        onClose();
        onShare();
      },
    },
    {
      id: 'read-aloud',
      label: isSpeaking ? 'Stop reading aloud' : 'Read aloud',
      icon: isSpeaking ? (
        <VolumeX className="w-4 h-4 text-purple-400 shrink-0" />
      ) : (
        <Volume2 className="w-4 h-4 text-purple-400 shrink-0" />
      ),
      danger: false,
      onSelect: () => {
        onClose();
        onToggleReadAloud();
      },
    },
    {
      id: 'export-pdf',
      label: 'Export to PDF',
      icon: <FileDown className="w-4 h-4 text-purple-400 shrink-0" />,
      danger: false,
      onSelect: () => {
        onClose();
        onExportPdf();
      },
    },
    {
      id: 'report',
      label: 'Report message',
      icon: <Flag className="w-4 h-4 text-rose-400 shrink-0" />,
      danger: true,
      onSelect: () => {
        onClose();
        onReportMessage();
      },
    },
  ];

  if (isMobileViewport) {
    return createPortal(
      <div className="fixed inset-0 z-[70] flex flex-col justify-end">
        <div
          onClick={onClose}
          className="fixed inset-0 bg-black/65 backdrop-blur-sm"
          aria-hidden="true"
        />
        <div
          ref={menuRef}
          role="menu"
          aria-label="Message actions"
          className="relative z-10 w-full max-w-lg mx-auto rounded-t-2xl dark:bg-[#141520] bg-white border-t dark:border-purple-500/35 border-slate-200 shadow-2xl px-4 pt-3 pb-safe tutor-sheet-in"
        >
          <div className="w-10 h-1 rounded-full dark:bg-gray-600/70 bg-slate-300 mx-auto mb-3" />
          <div className="flex items-center justify-between pb-2.5 mb-2 border-b dark:border-white/10 border-slate-200">
            <span className="text-xs font-bold uppercase tracking-wider dark:text-purple-200 text-purple-900">
              Message Actions
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close message actions"
              className="w-9 h-9 rounded-lg flex items-center justify-center dark:text-gray-400 text-slate-500 dark:hover:bg-white/10 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="space-y-1 pb-2">
            {actions.map((action, idx) => (
              <button
                key={action.id}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                type="button"
                role="menuitem"
                onClick={action.onSelect}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-left flex items-center gap-3 text-xs font-medium transition ${
                  action.danger
                    ? 'text-rose-400 dark:hover:bg-rose-500/10 hover:bg-rose-50'
                    : 'dark:text-gray-100 text-slate-800 dark:hover:bg-purple-500/15 hover:bg-purple-50'
                }`}
              >
                {action.icon}
                <span>{action.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>,
      document.body
    );
  }

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Message actions"
      style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
      className="fixed z-[70] w-56 glass-panel rounded-xl shadow-2xl border dark:border-purple-500/35 border-slate-200 py-1.5 text-xs tutor-modal-in"
    >
      {actions.map((action, idx) => (
        <React.Fragment key={action.id}>
          {action.id === 'report' && (
            <div className="my-1 border-t dark:border-white/10 border-slate-200" />
          )}
          <button
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            type="button"
            role="menuitem"
            onClick={action.onSelect}
            className={`w-full px-3.5 py-2 text-left flex items-center gap-2.5 transition focus:outline-none ${
              action.danger
                ? 'text-rose-400 dark:hover:bg-rose-500/10 hover:bg-rose-50 dark:focus:bg-rose-500/15 focus:bg-rose-50'
                : 'dark:text-gray-200 text-slate-800 dark:hover:bg-purple-500/15 hover:bg-purple-50 dark:focus:bg-purple-500/20 focus:bg-purple-50'
            }`}
          >
            {action.icon}
            <span>{action.label}</span>
          </button>
        </React.Fragment>
      ))}
    </div>,
    document.body
  );
};
