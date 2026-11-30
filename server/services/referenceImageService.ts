import type { ReferenceImageItem } from '../../src/types/tutor.ts';
import { TtlCache } from '../utils/responseCache.ts';

const IMAGE_CACHE_TTL_MS = 30 * 60_000;
const imageResultCache = new TtlCache<ReferenceImageItem[]>({
  maxEntries: 250,
  defaultTtlMs: IMAGE_CACHE_TTL_MS,
});
const urlProbeCache = new TtlCache<boolean>({
  maxEntries: 500,
  defaultTtlMs: IMAGE_CACHE_TTL_MS,
});

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/svg+xml',
]);

const ALLOWED_IMAGE_HOSTS = [
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
  'commons.wikimedia.org',
  'images.unsplash.com',
  'unsplash.com',
  'images.pexels.com',
  'www.pexels.com',
];

const NON_ENGLISH_LANG_SUFFIX_RE =
  /(?:^|[_\-\s])(an|ar|as|az|be|bg|bn|bs|ca|cs|cy|da|de|el|eo|es|et|eu|fa|fi|fr|ga|gl|gu|he|hi|hr|hu|hy|id|is|it|ja|ka|kk|km|kn|ko|ku|ky|la|lb|lt|lv|mk|ml|mn|mr|ms|mt|my|nb|ne|nl|nn|no|or|pa|pl|pt|ro|ru|sa|sh|si|sk|sl|sq|sr|sv|sw|ta|te|th|tl|tr|tt|uk|ur|uz|vi|zh|yue)(?:[_\-\s]|\.)/i;

const NOISE_FILENAME_RE =
  /\b(icon|logo|favicon|flag|emblem|coat of arms|seal|stamp|button|badge|avatar|placeholder|screenshot)\b/i;

export function stripHtmlTags(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function isPrivateOrBlockedHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1'
  ) {
    return true;
  }

  // IPv6 private/link-local ranges
  if (host.includes(':')) {
    if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
      return true;
    }
  }

  // IPv4 literals
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export function isSafeReferenceImageUrl(
  urlStr: string | undefined | null,
  allowPublicHttps = false
): boolean {
  if (!urlStr || typeof urlStr !== 'string') return false;
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (isPrivateOrBlockedHost(host)) return false;

    if (allowPublicHttps) {
      return host.includes('.');
    }
    return ALLOWED_IMAGE_HOSTS.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`)
    );
  } catch {
    return false;
  }
}

export function dedupeReferenceImages(items: ReferenceImageItem[]): ReferenceImageItem[] {
  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const deduped: ReferenceImageItem[] = [];

  for (const item of items) {
    const normUrl = item.url.toLowerCase();
    const normThumb = item.thumbnailUrl.toLowerCase();
    const normTitle = item.title.toLowerCase().trim();
    if (seenUrls.has(normUrl) || seenUrls.has(normThumb) || (normTitle && seenTitles.has(normTitle))) {
      continue;
    }
    seenUrls.add(normUrl);
    seenUrls.add(normThumb);
    if (normTitle) seenTitles.add(normTitle);
    deduped.push(item);
  }
  return deduped;
}

interface WikimediaImageInfo {
  url?: string;
  thumburl?: string;
  descriptionurl?: string;
  mime?: string;
  width?: number;
  height?: number;
  extmetadata?: {
    ObjectName?: { value?: string };
    ImageDescription?: { value?: string };
    Artist?: { value?: string };
    LicenseShortName?: { value?: string };
  };
}

interface WikimediaPage {
  pageid?: number;
  title?: string;
  imageinfo?: WikimediaImageInfo[];
}

function scoreWikimediaCandidate(params: {
  fileTitle: string;
  displayTitle: string;
  caption: string;
  mime: string;
  width?: number;
  height?: number;
  queryHint?: string;
}): number {
  const combined = `${params.fileTitle} ${params.displayTitle} ${params.caption}`.toLowerCase();
  let score = 0;

  // Strongly prefer English educational diagrams over localized non-English variants
  if (/(?:^|[_\-\s])en(?:\.|[_\-\s]|$)/i.test(params.fileTitle) || /\benglish\b/i.test(combined)) {
    score += 45;
  }
  if (NON_ENGLISH_LANG_SUFFIX_RE.test(params.fileTitle)) {
    score -= 120;
  }

  // Prefer genuine labeled diagrams/illustrations
  if (
    /\b(diagram|labeled|labelled|anatomy|structure|topology|topologies|architecture|scheme|schematic|illustration|system|cycle|chart|cross[- ]section)\b/i.test(
      combined
    )
  ) {
    score += 25;
  }

  if (params.mime === 'image/svg+xml') {
    score += 12;
  }

  if (NOISE_FILENAME_RE.test(combined)) {
    score -= 80;
  }

  if (typeof params.width === 'number' && typeof params.height === 'number') {
    if (params.width < 180 || params.height < 140) {
      score -= 100;
    } else if (params.width >= 480) {
      score += 8;
    }
  }

  if (params.queryHint) {
    const tokens = params.queryHint
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !['the', 'and', 'for', 'with', 'diagram', 'image'].includes(t));
    for (const token of tokens) {
      if (combined.includes(token)) {
        score += 18;
      }
    }
  }

  return score;
}

export function normalizeWikimediaPages(
  pagesRecord: Record<string, WikimediaPage> | undefined,
  queryHint?: string
): ReferenceImageItem[] {
  if (!pagesRecord || typeof pagesRecord !== 'object') return [];
  const scored: Array<{ item: ReferenceImageItem; score: number }> = [];

  for (const page of Object.values(pagesRecord)) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const mime = (info.mime || '').toLowerCase();
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) continue;

    // Skip tiny icons or thumbnails that are unreadable as educational visuals
    if (
      typeof info.width === 'number' &&
      typeof info.height === 'number' &&
      (info.width < 180 || info.height < 120)
    ) {
      continue;
    }

    const fullUrl = info.url || '';
    const thumbUrl = info.thumburl || fullUrl;
    if (!isSafeReferenceImageUrl(fullUrl) || !isSafeReferenceImageUrl(thumbUrl)) continue;

    const rawFileName = (page.title || '').replace(/^File:/i, '');
    if (NON_ENGLISH_LANG_SUFFIX_RE.test(rawFileName)) continue;
    const rawTitle = rawFileName.replace(/\.[^.]+$/, '').replace(/_/g, ' ');
    const objName = stripHtmlTags(info.extmetadata?.ObjectName?.value);
    const desc = stripHtmlTags(info.extmetadata?.ImageDescription?.value);
    const artist = stripHtmlTags(info.extmetadata?.Artist?.value) || 'Wikimedia Commons Contributor';
    const license = stripHtmlTags(info.extmetadata?.LicenseShortName?.value) || 'CC / Public Domain';
    const sourceUrl = isSafeReferenceImageUrl(info.descriptionurl)
      ? info.descriptionurl!
      : 'https://commons.wikimedia.org';

    const title = (objName || rawTitle || 'Educational Diagram').slice(0, 120);
    const caption = (desc || title).slice(0, 220);
    const attribution = `${artist.slice(0, 60)} · ${license.slice(0, 40)}`;

    const score = scoreWikimediaCandidate({
      fileTitle: rawFileName,
      displayTitle: title,
      caption,
      mime,
      width: info.width,
      height: info.height,
      queryHint,
    });

    scored.push({
      score,
      item: {
        id: `wiki_${page.pageid ?? scored.length + 1}`,
        url: fullUrl,
        thumbnailUrl: thumbUrl,
        title,
        caption,
        sourceName: 'Wikimedia Commons',
        sourceUrl,
        attribution,
        license,
        width: typeof info.width === 'number' ? info.width : undefined,
        height: typeof info.height === 'number' ? info.height : undefined,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.filter((entry) => entry.score > -50).map((entry) => entry.item);
}

function buildWikimediaSearchVariants(queries: string[]): string[] {
  const variants: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (q: string) => {
    const clean = q.replace(/\s+/g, ' ').trim().slice(0, 90);
    if (clean.length < 2) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      variants.push(clean);
    }
  };

  for (const raw of queries) {
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (!clean) continue;

    // Targeted educational search enhancement for common technical abbreviations
    if (/\b(cpu|central processing unit|microprocessor)\b/i.test(clean)) {
      pushUnique('CPU block diagram');
      pushUnique('Central processing unit architecture');
    } else if (/\bnetwork\s*topolog/i.test(clean)) {
      pushUnique('network topology diagram');
      pushUnique('NetworkTopologies');
    } else if (/\bhuman\s*heart\b/i.test(clean)) {
      pushUnique('human heart diagram labeled');
      pushUnique('Diagram of the human heart');
    } else if (/\bdigestive\s*system\b/i.test(clean)) {
      pushUnique('Digestive system diagram en');
      pushUnique('human digestive system labeled');
    } else if (/\bphotosynthesis\b/i.test(clean)) {
      pushUnique('Photosynthesis en');
      pushUnique('photosynthesis diagram');
    } else if (!/\b(diagram|anatomy|topology|structure|system|cycle|chart)\b/i.test(clean)) {
      pushUnique(`${clean} diagram`);
    }

    pushUnique(clean);
  }

  return variants.slice(0, 4);
}

async function fetchSingleWikimediaSearch(
  searchTerm: string,
  limit: number,
  queryHint: string
): Promise<ReferenceImageItem[]> {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  url.searchParams.set('action', 'query');
  url.searchParams.set('generator', 'search');
  url.searchParams.set('gsrnamespace', '6');
  url.searchParams.set('gsrsearch', `${searchTerm} filetype:bitmap|drawing`);
  url.searchParams.set('gsrlimit', String(Math.min(14, Math.max(limit * 4, 10))));
  url.searchParams.set('prop', 'imageinfo');
  url.searchParams.set('iiprop', 'url|extmetadata|mime|size');
  url.searchParams.set('iiurlwidth', '960');
  url.searchParams.set('format', 'json');
  url.searchParams.set('origin', '*');

  const response = await fetch(url.toString(), {
    headers: {
      'User-Agent': 'TutorAIAgent/1.0 (https://commons.wikimedia.org; educational-tutor) Node/22',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) return [];
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('json')) return [];
  const data = (await response.json()) as {
    query?: { pages?: Record<string, WikimediaPage> };
  };
  return normalizeWikimediaPages(data.query?.pages, queryHint);
}

async function fetchFromWikimedia(queries: string[], limit: number): Promise<ReferenceImageItem[]> {
  const variants = buildWikimediaSearchVariants(queries);
  if (variants.length === 0) return [];
  const primaryHint = queries.join(' ');

  // Query sequentially starting with the strongest variant to respect Wikimedia rate limits
  const firstBatch = await fetchSingleWikimediaSearch(variants[0], limit, primaryHint).catch(
    () => [] as ReferenceImageItem[]
  );
  if (firstBatch.length >= limit || variants.length === 1) {
    return dedupeReferenceImages(firstBatch).slice(0, Math.max(limit * 2, 5));
  }

  const secondBatch = await fetchSingleWikimediaSearch(variants[1], limit, primaryHint).catch(
    () => [] as ReferenceImageItem[]
  );
  return dedupeReferenceImages([...firstBatch, ...secondBatch]).slice(0, Math.max(limit * 2, 5));
}

export function normalizeGoogleCseItems(
  items: Array<{
    title?: string;
    link?: string;
    snippet?: string;
    displayLink?: string;
    mime?: string;
    image?: {
      contextLink?: string;
      thumbnailLink?: string;
      width?: number;
      height?: number;
    };
  }> | undefined
): ReferenceImageItem[] {
  if (!Array.isArray(items)) return [];
  const out: ReferenceImageItem[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const entry = items[i];
    const fullUrl = entry?.link || '';
    const thumbUrl = entry?.image?.thumbnailLink || fullUrl;
    if (!isSafeReferenceImageUrl(fullUrl, true) || !isSafeReferenceImageUrl(thumbUrl, true)) {
      continue;
    }

    const mime = (entry?.mime || '').toLowerCase();
    if (mime && !mime.startsWith('image/')) continue;

    const width = entry?.image?.width;
    const height = entry?.image?.height;
    if (typeof width === 'number' && typeof height === 'number' && (width < 180 || height < 120)) {
      continue;
    }

    const title = (stripHtmlTags(entry?.title) || 'Educational Visual Reference').slice(0, 120);
    const caption = (stripHtmlTags(entry?.snippet) || title).slice(0, 220);
    const contextUrl = isSafeReferenceImageUrl(entry?.image?.contextLink, true)
      ? entry!.image!.contextLink!
      : 'https://www.google.com';
    const domain = stripHtmlTags(entry?.displayLink) || 'Web Reference';

    out.push({
      id: `gcse_${i}_${Math.abs(fullUrl.split('').reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 0))}`,
      url: fullUrl,
      thumbnailUrl: thumbUrl,
      title,
      caption,
      sourceName: domain.slice(0, 50),
      sourceUrl: contextUrl,
      attribution: `${domain.slice(0, 40)} · Educational Search`,
      width: typeof width === 'number' ? width : undefined,
      height: typeof height === 'number' ? height : undefined,
    });
  }

  return out;
}

async function fetchFromGoogleCse(queries: string[], limit: number): Promise<ReferenceImageItem[]> {
  const apiKey = (process.env.GOOGLE_CSE_API_KEY || '').trim();
  const cx = (process.env.GOOGLE_CSE_CX || '').trim();
  if (!apiKey || !cx || queries.length === 0) return [];

  const q = `${queries[0]} educational diagram`.slice(0, 100);
  const url = new URL('https://www.googleapis.com/customsearch/v1');
  url.searchParams.set('key', apiKey);
  url.searchParams.set('cx', cx);
  url.searchParams.set('q', q);
  url.searchParams.set('searchType', 'image');
  url.searchParams.set('safe', 'active');
  url.searchParams.set('num', String(Math.min(8, Math.max(limit * 2, 4))));

  const response = await fetch(url.toString(), {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) return [];
  const data = (await response.json()) as {
    items?: Parameters<typeof normalizeGoogleCseItems>[0];
  };
  return normalizeGoogleCseItems(data.items).slice(0, limit * 2);
}

async function fetchFromUnsplash(query: string, limit: number): Promise<ReferenceImageItem[]> {
  const accessKey = (process.env.UNSPLASH_ACCESS_KEY || '').trim();
  if (!accessKey) return [];

  const url = new URL('https://api.unsplash.com/search/photos');
  url.searchParams.set('query', query);
  url.searchParams.set('per_page', String(limit));
  url.searchParams.set('orientation', 'landscape');
  url.searchParams.set('content_filter', 'high');

  const response = await fetch(url.toString(), {
    headers: {
      Authorization: `Client-ID ${accessKey}`,
      'Accept-Version': 'v1',
    },
    signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) return [];
  const data = (await response.json()) as {
    results?: Array<{
      id: string;
      alt_description?: string | null;
      description?: string | null;
      width?: number;
      height?: number;
      urls?: { regular?: string; small?: string };
      links?: { html?: string };
      user?: { name?: string };
    }>;
  };

  const out: ReferenceImageItem[] = [];
  for (const photo of data.results ?? []) {
    const fullUrl = photo.urls?.regular || '';
    const thumbUrl = photo.urls?.small || fullUrl;
    if (!isSafeReferenceImageUrl(fullUrl) || !isSafeReferenceImageUrl(thumbUrl)) continue;
    const title = (photo.alt_description || photo.description || query).slice(0, 120);
    const sourceUrl = isSafeReferenceImageUrl(photo.links?.html)
      ? photo.links!.html!
      : 'https://unsplash.com';
    out.push({
      id: `unsplash_${photo.id}`,
      url: fullUrl,
      thumbnailUrl: thumbUrl,
      title,
      caption: title,
      sourceName: 'Unsplash',
      sourceUrl,
      attribution: `${(photo.user?.name || 'Unsplash Creator').slice(0, 60)} · Unsplash License`,
      license: 'Unsplash License',
      width: photo.width,
      height: photo.height,
    });
  }
  return out;
}

async function fetchFromPexels(query: string, limit: number): Promise<ReferenceImageItem[]> {
  const apiKey = (process.env.PEXELS_API_KEY || '').trim();
  if (!apiKey) return [];

  const url = new URL('https://api.pexels.com/v1/search');
  url.searchParams.set('query', query);
  url.searchParams.set('per_page', String(limit));

  const response = await fetch(url.toString(), {
    headers: {
      Authorization: apiKey,
    },
    signal: AbortSignal.timeout(4500),
  });
  if (!response.ok) return [];
  const data = (await response.json()) as {
    photos?: Array<{
      id: number;
      alt?: string;
      url?: string;
      photographer?: string;
      width?: number;
      height?: number;
      src?: { large?: string; medium?: string };
    }>;
  };

  const out: ReferenceImageItem[] = [];
  for (const photo of data.photos ?? []) {
    const fullUrl = photo.src?.large || '';
    const thumbUrl = photo.src?.medium || fullUrl;
    if (!isSafeReferenceImageUrl(fullUrl) || !isSafeReferenceImageUrl(thumbUrl)) continue;
    const title = (photo.alt || query).slice(0, 120);
    const sourceUrl = isSafeReferenceImageUrl(photo.url) ? photo.url! : 'https://www.pexels.com';
    out.push({
      id: `pexels_${photo.id}`,
      url: fullUrl,
      thumbnailUrl: thumbUrl,
      title,
      caption: title,
      sourceName: 'Pexels',
      sourceUrl,
      attribution: `${(photo.photographer || 'Pexels Photographer').slice(0, 60)} · Pexels License`,
      license: 'Pexels License',
      width: photo.width,
      height: photo.height,
    });
  }
  return out;
}

async function probeImageUrl(urlStr: string, isWikimediaTrusted = false): Promise<boolean> {
  const cached = urlProbeCache.get(urlStr);
  if (typeof cached === 'boolean') return cached;

  let ok = false;
  try {
    const headRes = await fetch(urlStr, {
      method: 'HEAD',
      headers: {
        'User-Agent': 'TutorAIAgent/1.0 (https://commons.wikimedia.org; educational-tutor) Node/22',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(2500),
    });
    const headType = (headRes.headers.get('content-type') || '').toLowerCase();
    if (headRes.ok && (!headType || headType.startsWith('image/'))) {
      ok = true;
    } else if (isWikimediaTrusted && headRes.status === 429) {
      // Wikimedia imageinfo already verified existence; don't drop valid URLs on HEAD rate limits
      ok = true;
    } else if (headRes.status === 403 || headRes.status === 405) {
      const getRes = await fetch(urlStr, {
        method: 'GET',
        headers: {
          'User-Agent': 'TutorAIAgent/1.0 (https://commons.wikimedia.org; educational-tutor) Node/22',
          Range: 'bytes=0-128',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(2500),
      });
      const getType = (getRes.headers.get('content-type') || '').toLowerCase();
      ok =
        ((getRes.ok || getRes.status === 206) && (!getType || getType.startsWith('image/'))) ||
        (isWikimediaTrusted && getRes.status === 429);
    }
  } catch {
    ok = false;
  }

  urlProbeCache.set(urlStr, ok);
  return ok;
}

async function verifyAccessibleImages(
  items: ReferenceImageItem[],
  desiredCount: number
): Promise<ReferenceImageItem[]> {
  const candidates = items.slice(0, Math.max(desiredCount + 2, 5));
  const verified: ReferenceImageItem[] = [];

  for (const item of candidates) {
    const isWiki = item.sourceName === 'Wikimedia Commons';
    const thumbOk = await probeImageUrl(item.thumbnailUrl, isWiki);
    if (thumbOk) {
      verified.push(item);
    } else if (item.url && item.url !== item.thumbnailUrl) {
      const fullOk = await probeImageUrl(item.url, isWiki);
      if (fullOk) {
        verified.push({ ...item, thumbnailUrl: item.url });
      }
    }
    if (verified.length >= desiredCount) break;
  }

  return verified;
}

export function getImageProvidersStatus(): {
  wikimedia: boolean;
  googleCse: boolean;
  unsplash: boolean;
  pexels: boolean;
} {
  return {
    wikimedia: true,
    googleCse: Boolean(
      (process.env.GOOGLE_CSE_API_KEY || '').trim() &&
        (process.env.GOOGLE_CSE_CX || '').trim()
    ),
    unsplash: Boolean((process.env.UNSPLASH_ACCESS_KEY || '').trim()),
    pexels: Boolean((process.env.PEXELS_API_KEY || '').trim()),
  };
}

export async function fetchEducationalReferenceImages(
  rawQueryOrQueries: string | string[],
  limit = 3
): Promise<ReferenceImageItem[]> {
  const rawList = Array.isArray(rawQueryOrQueries)
    ? rawQueryOrQueries
    : [rawQueryOrQueries];
  const queries = Array.from(
    new Set(
      rawList
        .map((q) => (typeof q === 'string' ? q.trim().slice(0, 100) : ''))
        .filter((q) => q.length >= 2)
    )
  ).slice(0, 3);

  if (queries.length === 0) return [];

  const primaryQuery = queries[0];
  const cappedLimit = Math.max(1, Math.min(4, limit));
  const cacheKey = `${queries.map((q) => q.toLowerCase()).join('|')}::${cappedLimit}`;
  const cached = imageResultCache.get(cacheKey);
  if (cached) return cached;

  try {
    const [googleRes, wikiRes, unsplashRes, pexelsRes] = await Promise.allSettled([
      fetchFromGoogleCse(queries, cappedLimit),
      fetchFromWikimedia(queries, cappedLimit),
      fetchFromUnsplash(primaryQuery, cappedLimit),
      fetchFromPexels(primaryQuery, cappedLimit),
    ]);

    const combined: ReferenceImageItem[] = [
      // Prefer Wikimedia Commons diagrams first for clean educational SVGs/illustrations,
      // then Google CSE / Unsplash / Pexels
      ...(wikiRes.status === 'fulfilled' ? wikiRes.value : []),
      ...(googleRes.status === 'fulfilled' ? googleRes.value : []),
      ...(unsplashRes.status === 'fulfilled' ? unsplashRes.value : []),
      ...(pexelsRes.status === 'fulfilled' ? pexelsRes.value : []),
    ];

    const deduped = dedupeReferenceImages(combined);
    const verified = await verifyAccessibleImages(deduped, cappedLimit);
    imageResultCache.set(cacheKey, verified);
    return verified;
  } catch {
    return [];
  }
}
