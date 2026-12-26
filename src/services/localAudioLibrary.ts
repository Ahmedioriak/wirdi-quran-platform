import { db, type VerseTimestamp } from '../db/wirdiDb';
import { getPrimarySurahAudioUrl, getReciterById } from '../data/reciters';
import { getMisharySurahFileName } from '../data/surahSlugs';
import { TOTAL_SURAHS } from '../data/quranMeta';
import { getChapterAudioMeta } from './quranApi';

export interface LocalAlafasyManifest {
  reciterId: 'alafasy';
  reciterNameAr: string;
  source: string;
  surahCount: number;
  availableSurahs: number[];
  totalBytes: number;
  totalMB: number;
  hasTimestamps: boolean;
  downloadedAt: string;
  basePath: string;
}

export interface AlafasyOfflineLibraryStatus {
  diskInstalled: boolean;
  diskSurahCount: number;
  diskTotalMB: number;
  browserCachedSurahCount: number;
  externalStorageConfigured: boolean;
  isFullyOffline: boolean;
  manifest: LocalAlafasyManifest | null;
}

interface CatalogSurahEntry {
  surahNumber: number;
  fileName: string;
  localPath: string;
  verified: boolean;
  sizeBytes: number;
  durationSec: number;
}

interface CatalogJsonDto {
  reciterId: 'alafasy';
  reciterNameAr: string;
  source: string;
  verifiedLocalSurahs: number;
  totalBytes: number;
  totalMB: number;
  generatedAt: string;
  surahs: CatalogSurahEntry[];
}

let cachedManifest: LocalAlafasyManifest | null | undefined = undefined;
let cachedTimestampsMap: Record<string, VerseTimestamp[]> | null = null;
let timestampsLoadPromise: Promise<Record<string, VerseTimestamp[]> | null> | null = null;

export function getExternalAudioBaseUrl(): string | null {
  const raw = (import.meta.env.VITE_AUDIO_BASE_URL as string | undefined)?.trim();
  return raw ? raw.replace(/\/+$/, '') : null;
}

export function getLocalDiskSurahUrl(reciterId: string, surahNumber: number): string {
  if (reciterId === 'alafasy') {
    const extBase = getExternalAudioBaseUrl();
    const fileName = getMisharySurahFileName(surahNumber);
    if (extBase) return `${extBase}/${fileName}`;
    return `/audio/mishary-alafasy/${fileName}`;
  }
  return `/local-audio/${reciterId}/${String(surahNumber).padStart(3, '0')}.mp3`;
}

export async function probeLocalAlafasyManifest(force = false): Promise<LocalAlafasyManifest | null> {
  if (!force && cachedManifest !== undefined) return cachedManifest;
  if (typeof window === 'undefined') {
    cachedManifest = null;
    return null;
  }

  // 1. If external authorized object storage is configured via VITE_AUDIO_BASE_URL
  const extBase = getExternalAudioBaseUrl();
  if (extBase) {
    cachedManifest = {
      reciterId: 'alafasy',
      reciterNameAr: 'مشاري بن راشد العفاسي',
      source: `External Object Storage (${extBase})`,
      surahCount: TOTAL_SURAHS,
      availableSurahs: Array.from({ length: TOTAL_SURAHS }, (_, i) => i + 1),
      totalBytes: 0,
      totalMB: 1603,
      hasTimestamps: true,
      downloadedAt: new Date().toISOString(),
      basePath: extBase,
    };
    return cachedManifest;
  }

  // 2. Check canonical local folder `public/audio/mishary-alafasy/catalog.json` AND verify actual MP3 serving (HEAD on 001)
  try {
    const res = await fetch('/audio/mishary-alafasy/catalog.json', { cache: 'no-cache' });
    if (res.ok) {
      const cat = (await res.json()) as CatalogJsonDto;
      const verifiedList = (cat.surahs || []).filter((s) => s.verified).map((s) => s.surahNumber);
      if (verifiedList.length > 0) {
        // Verify at least one actual MP3 is served locally (returns 404 on Vercel where MP3s are intentionally excluded)
        const probeSurah = verifiedList[0];
        const headCheck = await fetch(`/audio/mishary-alafasy/${getMisharySurahFileName(probeSurah)}`, {
          method: 'HEAD',
        }).catch(() => null);

        if (headCheck?.ok) {
          cachedManifest = {
            reciterId: 'alafasy',
            reciterNameAr: cat.reciterNameAr || 'مشاري بن راشد العفاسي',
            source: cat.source || 'public/audio/mishary-alafasy',
            surahCount: verifiedList.length,
            availableSurahs: verifiedList,
            totalBytes: cat.totalBytes || 0,
            totalMB: cat.totalMB || 0,
            hasTimestamps: true,
            downloadedAt: cat.generatedAt || new Date().toISOString(),
            basePath: '/audio/mishary-alafasy',
          };
          return cachedManifest;
        }
      }
    }
  } catch {
    // Fall through to legacy /local-audio probe
  }

  // 3. Fallback check for `/local-audio/alafasy/manifest.json`
  try {
    const res = await fetch('/local-audio/alafasy/manifest.json', { cache: 'no-cache' });
    if (res.ok) {
      const data = (await res.json()) as LocalAlafasyManifest;
      if (data && data.reciterId === 'alafasy' && data.surahCount > 0) {
        cachedManifest = { ...data, basePath: '/local-audio/alafasy' };
        return cachedManifest;
      }
    }
  } catch {
    // Not installed locally (e.g., public Vercel deployment using licensed CDN)
  }

  cachedManifest = null;
  return null;
}

export async function loadLocalAlafasyTimestamps(): Promise<Record<string, VerseTimestamp[]> | null> {
  if (cachedTimestampsMap) return cachedTimestampsMap;
  if (timestampsLoadPromise) return timestampsLoadPromise;
  if (typeof window === 'undefined') return null;

  timestampsLoadPromise = (async () => {
    for (const url of ['/audio/mishary-alafasy/timestamps.json', '/local-audio/alafasy/timestamps.json']) {
      try {
        const res = await fetch(url);
        if (res.ok) {
          const json = (await res.json()) as Record<string, VerseTimestamp[]>;
          cachedTimestampsMap = json;
          return json;
        }
      } catch {
        // try next
      }
    }
    return null;
  })();

  const result = await timestampsLoadPromise;
  timestampsLoadPromise = null;
  return result;
}

export async function getLocalAlafasySurahTimestamps(surahNumber: number): Promise<VerseTimestamp[] | null> {
  const all = await loadLocalAlafasyTimestamps();
  const list = all?.[String(surahNumber)];
  if (Array.isArray(list) && list.length > 0) return list;
  // Fallback to API-cached QDC timestamps if timestamps.json isn't bundled publicly
  const meta = await getChapterAudioMeta('alafasy', surahNumber);
  return meta?.timestamps ?? null;
}

export function isSurahInDiskLibrary(reciterId: string, surahNumber: number): boolean {
  if (reciterId !== 'alafasy' || !cachedManifest) return false;
  return cachedManifest.availableSurahs.includes(surahNumber);
}

export async function countBrowserCachedAlafasySurahs(): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  try {
    const cache = await caches.open('wirdi-offline-audio');
    const reciter = getReciterById('alafasy');
    let count = 0;
    for (let s = 1; s <= TOTAL_SURAHS; s++) {
      const url = getPrimarySurahAudioUrl(reciter, s);
      const hit = await cache.match(url);
      if (hit) count++;
    }
    return count;
  } catch {
    return 0;
  }
}

export async function getAlafasyOfflineLibraryStatus(force = false): Promise<AlafasyOfflineLibraryStatus> {
  const [manifest, browserCached] = await Promise.all([
    probeLocalAlafasyManifest(force),
    countBrowserCachedAlafasySurahs(),
  ]);
  const diskSurahCount = manifest?.surahCount ?? 0;
  const diskInstalled = diskSurahCount === TOTAL_SURAHS;
  return {
    diskInstalled,
    diskSurahCount,
    diskTotalMB: manifest?.totalMB ?? 0,
    browserCachedSurahCount: browserCached,
    externalStorageConfigured: Boolean(getExternalAudioBaseUrl()),
    isFullyOffline: diskInstalled || browserCached === TOTAL_SURAHS,
    manifest,
  };
}

export async function downloadFullAlafasyToBrowserCache(
  onProgress: (done: number, total: number, currentSurah: number, downloadedMB: number) => void,
  signal?: AbortSignal,
): Promise<{ cachedCount: number; totalMB: number }> {
  if (typeof caches === 'undefined') {
    throw new Error('المتصفح الحالي لا يدعم Cache API للتخزين دون إنترنت.');
  }
  const cache = await caches.open('wirdi-offline-audio');
  const reciter = getReciterById('alafasy');
  let done = 0;
  let totalBytes = 0;

  for (let s = 1; s <= TOTAL_SURAHS; s++) {
    if (signal?.aborted) break;

    const url = getPrimarySurahAudioUrl(reciter, s);
    await getChapterAudioMeta('alafasy', s);

    const existing = await cache.match(url);
    if (existing) {
      const cl = Number(existing.headers.get('content-length') || 0);
      totalBytes += cl;
      done++;
      onProgress(done, TOTAL_SURAHS, s, Number((totalBytes / 1024 / 1024).toFixed(1)));
      continue;
    }

    const res = await fetch(url, { signal });
    if (res.ok) {
      const cl = Number(res.headers.get('content-length') || 0);
      totalBytes += cl;
      await cache.put(url, res.clone());
      done++;
      onProgress(done, TOTAL_SURAHS, s, Number((totalBytes / 1024 / 1024).toFixed(1)));
    }
  }

  await db.offlinePacks.put({
    packId: 'alafasy-full-114',
    title: 'المصحف الصوتي الكامل للشيخ مشاري العفاسي (114 سورة)',
    pages: [1, 604],
    reciterId: 'alafasy',
    audioUrls: Array.from({ length: TOTAL_SURAHS }, (_, i) => getPrimarySurahAudioUrl(reciter, i + 1)),
    audioCount: done,
    downloadedAt: Date.now(),
  });

  return { cachedCount: done, totalMB: Number((totalBytes / 1024 / 1024).toFixed(1)) };
}
