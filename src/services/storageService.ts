import { getSupabaseClient } from '../lib/supabase';
import { authorizedPost } from './apiClient';

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/html',
  'text/css',
  'text/javascript',
  'application/json',
]);

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export type StorageFolder = 'chat-uploads' | 'wallpapers' | 'avatars';
export type SupabaseBucket = 'student-uploads' | 'chat-wallpapers' | 'profile-avatars';

const FOLDER_TO_BUCKET: Record<StorageFolder, SupabaseBucket> = {
  'chat-uploads': 'student-uploads',
  wallpapers: 'chat-wallpapers',
  avatars: 'profile-avatars',
};

// Cache resolved signed URLs for 45 minutes (Supabase signed URLs last 60 minutes)
const signedUrlCache = new Map<string, { url: string; expiresAt: number }>();
const CACHE_TTL_MS = 45 * 60 * 1000;

export function parseSbRef(ref: string): { bucket: SupabaseBucket; path: string } | null {
  if (!ref || !ref.startsWith('sb://')) return null;
  const rest = ref.slice('sb://'.length);
  const slashIdx = rest.indexOf('/');
  if (slashIdx <= 0) return null;
  const bucket = rest.slice(0, slashIdx) as SupabaseBucket;
  const objectPath = rest.slice(slashIdx + 1);
  if (
    bucket !== 'student-uploads' &&
    bucket !== 'chat-wallpapers' &&
    bucket !== 'profile-avatars'
  ) {
    return null;
  }
  if (!objectPath || objectPath.includes('..')) return null;
  return { bucket, path: objectPath };
}

export function validateClientFile(file: File): string | null {
  if (file.size === 0) {
    return `File "${file.name}" is empty.`;
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return `File "${file.name}" exceeds the 10 MB limit.`;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const allowedTextExts = new Set([
    'txt', 'md', 'py', 'js', 'ts', 'tsx', 'jsx', 'json', 'csv', 'html', 'css', 'sql', 'c', 'cpp', 'java',
  ]);
  const isAllowed =
    ALLOWED_UPLOAD_MIME_TYPES.has(file.type.toLowerCase()) ||
    file.type.startsWith('text/') ||
    allowedTextExts.has(ext);

  if (!isAllowed) {
    return `Unsupported file type for "${file.name}". Allowed: JPG, JPEG, PNG, PDF, and text/code documents.`;
  }
  return null;
}

export async function uploadFileToSupabaseStorage(
  file: File,
  folder: StorageFolder,
  onProgress?: (percent: number) => void
): Promise<{ downloadUrl: string | null; storageRef?: string; storageWarning?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return {
      downloadUrl: null,
      storageWarning: 'Supabase Storage is not yet configured.',
    };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const uid = sessionData.session?.user?.id;
  if (!uid) {
    return { downloadUrl: null, storageWarning: 'User not authenticated.' };
  }

  const bucket = FOLDER_TO_BUCKET[folder];
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_') || 'upload';
  const objectPath = `${uid}/${Date.now()}_${safeName}`;
  const canonicalRef = `sb://${bucket}/${objectPath}`;

  try {
    onProgress?.(25);
    const { error: uploadErr } = await supabase.storage
      .from(bucket)
      .upload(objectPath, file, {
        contentType: file.type || 'application/octet-stream',
        upsert: false,
      });

    if (uploadErr) {
      onProgress?.(0);
      return {
        downloadUrl: null,
        storageWarning: uploadErr.message || 'Supabase Storage upload failed.',
      };
    }

    onProgress?.(75);
    const { data: signedData, error: signErr } = await supabase.storage
      .from(bucket)
      .createSignedUrl(objectPath, 3600);

    onProgress?.(100);

    if (signErr || !signedData?.signedUrl) {
      return {
        downloadUrl: null,
        storageRef: canonicalRef,
        storageWarning: 'Uploaded, but could not generate signed preview URL.',
      };
    }

    signedUrlCache.set(canonicalRef, {
      url: signedData.signedUrl,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return {
      downloadUrl: signedData.signedUrl,
      storageRef: canonicalRef,
    };
  } catch (err) {
    return {
      downloadUrl: null,
      storageWarning:
        err instanceof Error ? err.message : 'Supabase Storage is unavailable in this environment.',
    };
  }
}

export function invalidateStorageUrlCache(urlOrRef?: string | null): void {
  if (!urlOrRef) return;
  signedUrlCache.delete(urlOrRef);
}

export async function resolveStorageUrl(urlOrRef?: string | null): Promise<string> {
  if (!urlOrRef) return '';
  if (!urlOrRef.startsWith('sb://')) {
    return urlOrRef;
  }

  const cached = signedUrlCache.get(urlOrRef);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  const parsed = parseSbRef(urlOrRef);
  if (!parsed) return '';

  const supabase = getSupabaseClient();
  if (supabase) {
    const { data, error } = await supabase.storage
      .from(parsed.bucket)
      .createSignedUrl(parsed.path, 3600);
    if (!error && data?.signedUrl) {
      signedUrlCache.set(urlOrRef, {
        url: data.signedUrl,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
      return data.signedUrl;
    }
  }

  try {
    const res = await authorizedPost<{ signedUrl: string }>('/api/storage/signed-url', {
      storageRef: urlOrRef,
    });
    if (res.signedUrl) {
      signedUrlCache.set(urlOrRef, {
        url: res.signedUrl,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
      return res.signedUrl;
    }
  } catch {
    // Return empty string gracefully if object or session is unavailable
  }

  return '';
}

export async function deleteFileFromSupabaseStorage(urlOrRef?: string | null): Promise<void> {
  if (!urlOrRef) return;
  const parsed = parseSbRef(urlOrRef);
  if (!parsed) return;

  signedUrlCache.delete(urlOrRef);

  const supabase = getSupabaseClient();
  if (supabase) {
    const { error } = await supabase.storage.from(parsed.bucket).remove([parsed.path]);
    if (!error) return;
  }

  try {
    await authorizedPost('/api/storage/delete', { storageRef: urlOrRef });
  } catch {
    // Best-effort cleanup
  }
}
