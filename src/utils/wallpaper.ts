import { WallpaperPreset } from '../types/tutor';

export function isSafeWallpaperUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/^blob:/i.test(trimmed)) return true;
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[a-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  if (trimmed.startsWith('/')) return true;
  return false;
}

export function shouldRenderCustomWallpaper(
  wallpaper: WallpaperPreset,
  resolvedUrl?: string | null
): boolean {
  return wallpaper === 'custom' && isSafeWallpaperUrl(resolvedUrl);
}
