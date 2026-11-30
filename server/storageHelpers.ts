export const ALLOWED_STORAGE_BUCKETS = [
  'student-uploads',
  'chat-wallpapers',
  'profile-avatars',
] as const;

export type AllowedStorageBucket = (typeof ALLOWED_STORAGE_BUCKETS)[number];

export function isAllowedStorageBucket(bucket: string): bucket is AllowedStorageBucket {
  return (ALLOWED_STORAGE_BUCKETS as readonly string[]).includes(bucket);
}

export function parseStorageRef(ref: string): {
  bucket: AllowedStorageBucket;
  path: string;
} | null {
  if (!ref || typeof ref !== 'string') return null;
  if (!ref.startsWith('sb://')) return null;

  const rest = ref.slice('sb://'.length);
  const slashIdx = rest.indexOf('/');
  if (slashIdx <= 0) return null;

  const bucket = rest.slice(0, slashIdx);
  const objectPath = rest.slice(slashIdx + 1);
  if (!isAllowedStorageBucket(bucket)) return null;
  if (!isSafeOwnedObjectPath(objectPath)) return null;

  return { bucket, path: objectPath };
}

export function isSafeOwnedObjectPath(objectPath: string, expectedUid?: string): boolean {
  if (!objectPath || objectPath.length > 512) return false;
  if (objectPath.startsWith('/') || objectPath.includes('..') || objectPath.includes('\\')) {
    return false;
  }
  const segments = objectPath.split('/');
  if (segments.length < 2 || segments.some((s) => !s || s === '.' || s === '..')) {
    return false;
  }
  if (expectedUid && segments[0] !== expectedUid) {
    return false;
  }
  return true;
}
