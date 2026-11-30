import crypto from 'crypto';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  private readonly now: () => number;

  constructor(options?: {
    maxEntries?: number;
    defaultTtlMs?: number;
    now?: () => number;
  }) {
    this.maxEntries = Math.max(10, options?.maxEntries ?? 250);
    this.defaultTtlMs = Math.max(1000, options?.defaultTtlMs ?? 5 * 60_000);
    this.now = options?.now ?? (() => Date.now());
  }

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (this.now() >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh insertion order for basic LRU behavior
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    const now = this.now();
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      // Evict expired entries first, then oldest
      for (const [k, v] of this.store.entries()) {
        if (now >= v.expiresAt) {
          this.store.delete(k);
        }
      }
      if (this.store.size >= this.maxEntries) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey !== undefined) {
          this.store.delete(oldestKey);
        }
      }
    }

    this.store.set(key, {
      value,
      expiresAt: now + Math.max(500, ttlMs),
    });
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

export function hashCacheInput(payload: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function buildChatCacheKey(params: {
  uid: string;
  subject: string;
  persona: string;
  preferredStyle: string;
  preferredLanguage: string;
  educationLevel: string;
  projectContext: string;
  activePlugins: string[];
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
}): string {
  return hashCacheInput({
    v: 1,
    uid: params.uid,
    subject: params.subject.trim().toLowerCase(),
    persona: params.persona,
    preferredStyle: params.preferredStyle,
    preferredLanguage: params.preferredLanguage,
    educationLevel: params.educationLevel,
    projectContext: params.projectContext.trim(),
    activePlugins: [...params.activePlugins].sort(),
    messages: params.messages.map((m) => ({
      role: m.role,
      content: m.content.trim(),
    })),
  });
}

export function buildTitleCacheKey(params: {
  firstMessage: string;
  subject: string;
  attachmentSignature?: string;
}): string {
  return hashCacheInput({
    v: 2,
    subject: params.subject.trim().toLowerCase(),
    firstMessage: params.firstMessage.trim().slice(0, 400).toLowerCase(),
    attachmentSignature: (params.attachmentSignature ?? '').trim().slice(0, 400),
  });
}
