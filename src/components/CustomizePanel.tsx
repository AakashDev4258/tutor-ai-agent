import React, { useRef, useState } from 'react';
import { Check, Loader2, RotateCcw, Upload, X } from 'lucide-react';
import { uploadFileToSupabaseStorage, validateClientFile } from '../services/storageService';
import {
  AccentOption,
  AppearanceSettings,
  BubbleStyle,
  FontFamilyOption,
  FontSizeOption,
  ThemeMode,
  WallpaperPreset,
} from '../types/tutor';

import { isSafeWallpaperUrl } from '../utils/wallpaper';

interface CustomizePanelProps {
  open: boolean;
  settings: AppearanceSettings;
  resolvedWallpaperUrl?: string;
  onUpdate: (partial: Partial<AppearanceSettings>) => void;
  onClose: () => void;
}

export const CustomizePanel: React.FC<CustomizePanelProps> = ({
  open,
  settings,
  resolvedWallpaperUrl,
  onUpdate,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  if (!open) return null;

  const handleUploadWallpaper = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadNotice(null);
    const err = validateClientFile(file);
    if (err || !file.type.startsWith('image/')) {
      setUploadNotice(err || 'Please upload a valid JPG or PNG image.');
      return;
    }

    setUploadPct(15);
    const uploaded = await uploadFileToSupabaseStorage(file, 'wallpapers', (pct) =>
      setUploadPct(pct)
    );
    setUploadPct(null);

    if (uploaded.storageRef || uploaded.downloadUrl) {
      onUpdate({
        wallpaper: 'custom',
        customWallpaperUrl: uploaded.storageRef || uploaded.downloadUrl || undefined,
      });
      return;
    }

    // Fallback for current browser session if Storage bucket isn't initialized yet
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdate({
          wallpaper: 'custom',
          customWallpaperUrl: reader.result,
        });
        if (uploaded.storageWarning) {
          setUploadNotice('Applied for current session. Configure Supabase Storage to sync across devices.');
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const fontOptions: Array<{ label: string; value: FontFamilyOption }> = [
    { label: 'Courier New', value: "'Courier New', Courier, monospace" },
    { label: 'Standard Monospace', value: "'JetBrains Mono', ui-monospace, monospace" },
    { label: 'Modern Sans Serif', value: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif" },
  ];

  const fontSizes: Array<{ label: string; value: FontSizeOption }> = [
    { label: 'Small', value: 'sm' },
    { label: 'Medium', value: 'md' },
    { label: 'Large', value: 'lg' },
    { label: 'XL', value: 'xl' },
  ];

  const accents: Array<{ id: AccentOption; colorClass: string; label: string }> = [
    { id: 'purple', colorClass: 'bg-[#7e3bf2]', label: 'Electric Purple' },
    { id: 'indigo', colorClass: 'bg-indigo-500', label: 'Cobalt Indigo' },
    { id: 'violet', colorClass: 'bg-purple-800', label: 'Deep Violet' },
  ];

  const wallpapers: Array<{
    id: WallpaperPreset;
    label: string;
    renderThumb: () => React.ReactNode;
  }> = [
    {
      id: 'rain',
      label: 'Rain City',
      renderThumb: () => (
        <img
          src="/src/assets/images/rain_city_bokeh_1795665089957.jpg"
          alt="Rain City"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover scale-125"
        />
      ),
    },
    {
      id: 'dark',
      label: 'Solid Charcoal',
      renderThumb: () => (
        <div className="w-full h-full dark:bg-[#0d0e14] bg-slate-200 flex items-center justify-center">
          <span className="w-2.5 h-2.5 rounded-full dark:bg-gray-600 bg-slate-500" />
        </div>
      ),
    },
    {
      id: 'purple',
      label: 'Purple Gradient',
      renderThumb: () => (
        <div className="w-full h-full bg-gradient-to-br from-purple-900 via-indigo-950 to-black" />
      ),
    },
    {
      id: 'icons',
      label: 'App Icons Wall',
      renderThumb: () => (
        <img
          src="/src/assets/images/app_icons_wall.png"
          alt="Metallic Icons"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-80"
        />
      ),
    },
  ];

  const panelInner = (
    <div className="space-y-0">
      <div className="flex items-center justify-between pb-3 border-b dark:border-gray-700/60 border-slate-200">
        <span className="font-bold tracking-wide text-sm dark:text-white text-slate-900">
          Customize
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close customization panel"
          className="dark:text-gray-400 text-slate-500 dark:hover:text-white hover:text-slate-900 p-1 rounded-md dark:hover:bg-white/10 hover:bg-slate-200/70 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Section 1: Chat Wallpaper */}
      <div className="py-3">
        <label className="block text-[10px] font-bold dark:text-gray-400 text-slate-500 tracking-wider uppercase mb-2">
          Chat Wallpaper
        </label>
        <div className="grid grid-cols-4 gap-2 mb-2">
          {wallpapers.map((wp) => {
            const active = settings.wallpaper === wp.id;
            return (
              <button
                key={wp.id}
                type="button"
                aria-label={wp.label}
                title={wp.label}
                onClick={() => onUpdate({ wallpaper: wp.id })}
                className={`relative h-12 rounded-lg overflow-hidden transition ${
                  active
                    ? 'border-2 border-purple-500 shadow-md'
                    : 'border dark:border-gray-700 border-slate-300 hover:border-purple-400'
                }`}
              >
                {wp.renderThumb()}
                {active && (
                  <div className="absolute inset-0 bg-purple-900/30 flex items-center justify-center">
                    <Check className="w-3.5 h-3.5 text-white drop-shadow" />
                  </div>
                )}
              </button>
            );
          })}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
          onChange={(e) => void handleUploadWallpaper(e)}
          className="hidden"
        />
        <div className="space-y-1.5">
          <button
            type="button"
            disabled={uploadPct !== null}
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-1.5 px-3 rounded-lg border dark:border-gray-700/80 border-slate-300 dark:bg-[#12131d]/70 bg-slate-100 dark:hover:bg-[#1a1b29] hover:bg-slate-200 text-[11px] dark:text-gray-300 text-slate-700 flex items-center justify-center gap-2 transition"
          >
            {settings.wallpaper === 'custom' && isSafeWallpaperUrl(resolvedWallpaperUrl) ? (
              <img
                src={resolvedWallpaperUrl}
                alt="Active custom wallpaper"
                referrerPolicy="no-referrer"
                className="w-5 h-5 rounded object-cover border border-purple-400/60 shrink-0"
              />
            ) : uploadPct !== null ? (
              <Loader2 className="w-3.5 h-3.5 text-purple-400 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5 text-purple-400" />
            )}
            <span>
              {uploadPct !== null
                ? `Uploading (${uploadPct}%)`
                : settings.wallpaper === 'custom'
                  ? 'Custom Wallpaper Active'
                  : 'Upload Wallpaper'}
            </span>
          </button>

          {settings.wallpaper === 'custom' && (
            <button
              type="button"
              onClick={() =>
                onUpdate({ wallpaper: 'rain', customWallpaperUrl: undefined })
              }
              className="w-full py-1 px-2.5 rounded-lg dark:bg-[#12131d] bg-slate-100 border dark:border-gray-700/70 border-slate-300 text-[10px] dark:text-purple-300 text-purple-700 flex items-center justify-center gap-1 hover:border-purple-500 transition"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restore Default Wallpaper</span>
            </button>
          )}

          {uploadNotice && (
            <p className="text-[10px] dark:text-amber-300 text-amber-700 leading-snug">
              {uploadNotice}
            </p>
          )}
        </div>
      </div>

      {/* Section 2: Font Customization */}
      <div className="py-3 border-t dark:border-gray-700/60 border-slate-200">
        <label
          htmlFor="font-family-select"
          className="block text-[10px] font-bold dark:text-gray-400 text-slate-500 tracking-wider uppercase mb-2"
        >
          Font Customization
        </label>
        <div className="relative mb-2">
          <select
            id="font-family-select"
            value={settings.fontFamily}
            onChange={(e) => onUpdate({ fontFamily: e.target.value as FontFamilyOption })}
            className="w-full dark:bg-[#13141f] bg-slate-100 border dark:border-gray-700 border-slate-300 rounded-lg text-xs dark:text-white text-slate-900 py-1.5 px-2.5 focus:border-purple-500 focus:outline-none"
          >
            {fontOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} {settings.fontFamily === opt.value ? '✓' : ''}
              </option>
            ))}
          </select>
        </div>

        <div role="group" aria-label="Font size" className="grid grid-cols-4 gap-1 text-[11px]">
          {fontSizes.map((sz) => {
            const active = settings.fontSize === sz.value;
            return (
              <button
                key={sz.value}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdate({ fontSize: sz.value })}
                className={`py-1 rounded transition whitespace-nowrap ${
                  active
                    ? 'bg-purple-600 font-bold text-white shadow'
                    : 'dark:bg-[#13141f] bg-slate-100 dark:hover:bg-[#1e202f] hover:bg-slate-200 dark:text-gray-300 text-slate-700'
                }`}
              >
                {sz.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 3: Appearance */}
      <div className="pt-3 border-t dark:border-gray-700/60 border-slate-200 space-y-3">
        <div className="flex items-center justify-between text-[11px]">
          <span className="dark:text-gray-400 text-slate-600 font-medium">Theme</span>
          <div className="inline-flex rounded-lg dark:bg-[#11121c] bg-slate-100 p-0.5 border dark:border-gray-700 border-slate-300">
            {(['dark', 'light'] as ThemeMode[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => onUpdate({ theme: t })}
                className={`px-2.5 py-0.5 rounded capitalize transition ${
                  settings.theme === t
                    ? 'bg-purple-600 text-white font-medium'
                    : 'dark:text-gray-400 text-slate-600 dark:hover:text-white hover:text-slate-900'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px]">
          <span className="dark:text-gray-400 text-slate-600 font-medium">Accent</span>
          <div className="flex items-center space-x-2">
            {accents.map((acc) => {
              const active = settings.accent === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  aria-label={acc.label}
                  title={acc.label}
                  onClick={() => onUpdate({ accent: acc.id })}
                  className={`w-5 h-5 rounded-full ${acc.colorClass} transition ${
                    active
                      ? 'ring-2 ring-purple-300 ring-offset-2 dark:ring-offset-[#161722] ring-offset-white'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                />
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px]">
          <span className="dark:text-gray-400 text-slate-600 font-medium">Bubble Style</span>
          <div className="inline-flex rounded-lg dark:bg-[#11121c] bg-slate-100 p-0.5 border dark:border-gray-700 border-slate-300">
            {(['rounded', 'sharp'] as BubbleStyle[]).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => onUpdate({ bubbleStyle: b })}
                className={`px-2.5 py-0.5 rounded capitalize transition ${
                  settings.bubbleStyle === b
                    ? 'bg-purple-600 text-white font-medium'
                    : 'dark:text-gray-400 text-slate-600 dark:hover:text-white hover:text-slate-900'
                }`}
              >
                {b}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Floating Panel */}
      <div
        role="dialog"
        aria-label="Customize Chat Appearance"
        className="hidden lg:block fixed top-16 right-6 w-80 max-h-[calc(100dvh-5.5rem)] overflow-y-auto glass-panel rounded-2xl shadow-2xl border border-purple-500/30 p-4 z-40 text-xs dark:text-gray-200 text-slate-800"
      >
        {panelInner}
      </div>

      {/* Mobile & Tablet Bottom Sheet */}
      <div className="lg:hidden">
        <div
          onClick={onClose}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40"
          aria-hidden="true"
        />
        <div
          role="dialog"
          aria-label="Customize Interface"
          className="fixed bottom-0 left-0 right-0 dark:bg-[#13141a] bg-white border-t dark:border-[#222330] border-slate-200 rounded-t-2xl z-50 p-4 shadow-2xl pb-safe max-w-lg mx-auto max-h-[85dvh] overflow-y-auto text-xs dark:text-gray-200 text-slate-800 tutor-sheet-in"
        >
          {panelInner}
        </div>
      </div>
    </>
  );
};
