import { getKV, setKV } from '../db/wirdiDb';
import { buildSpokenExplanationScript } from '../data/asbabAlNuzul';

export interface TafsirEntry {
  verseKey: string;
  text: string;
  sourceNameAr: string;
  fetchedAt: number;
}

const memoryCache = new Map<string, TafsirEntry>();
const surahPrefetchPromises = new Map<number, Promise<Map<number, TafsirEntry>>>();

/**
 * Prefetches the entire Surah's Tafsir Al-Muyassar in a single fast request (and caches it in RAM + IndexedDB)
 * so spoken narration after every Ayah or chunk starts with 0ms network delay!
 */
export async function prefetchSurahTafsirMuyassar(surah: number): Promise<Map<number, TafsirEntry>> {
  const existingPromise = surahPrefetchPromises.get(surah);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const out = new Map<number, TafsirEntry>();
    const kvSurahKey = `tafsir:muyassar:surah:${surah}`;

    try {
      const cached = await getKV<Record<string, string>>(kvSurahKey);
      if (cached && Object.keys(cached).length > 0) {
        const now = Date.now();
        for (const [ayahStr, text] of Object.entries(cached)) {
          const ayahNum = Number(ayahStr);
          if (!Number.isFinite(ayahNum) || !text) continue;
          const entry: TafsirEntry = {
            verseKey: `${surah}:${ayahNum}`,
            text,
            sourceNameAr: 'التفسير الميسّر — مجمع الملك فهد',
            fetchedAt: now,
          };
          memoryCache.set(entry.verseKey, entry);
          out.set(ayahNum, entry);
        }
        if (out.size > 0) return out;
      }
    } catch {
      // Fall through to network
    }

    try {
      const res = await fetch(`https://api.alquran.cloud/v1/surah/${surah}/ar.muyassar`, {
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) return out;
      const json = (await res.json()) as {
        data?: { ayahs?: Array<{ numberInSurah?: number; text?: string }> };
      };
      const ayahs = json?.data?.ayahs ?? [];
      const toPersist: Record<string, string> = {};
      const now = Date.now();
      for (const a of ayahs) {
        const ayahNum = a.numberInSurah;
        const text = a.text?.trim();
        if (!ayahNum || !text) continue;
        const entry: TafsirEntry = {
          verseKey: `${surah}:${ayahNum}`,
          text,
          sourceNameAr: 'التفسير الميسّر — مجمع الملك فهد',
          fetchedAt: now,
        };
        memoryCache.set(entry.verseKey, entry);
        out.set(ayahNum, entry);
        toPersist[String(ayahNum)] = text;
      }
      if (Object.keys(toPersist).length > 0) {
        void setKV(kvSurahKey, toPersist).catch(() => {});
      }
    } catch {
      // Return whatever was cached
    }
    return out;
  })();

  surahPrefetchPromises.set(surah, task);
  try {
    return await task;
  } finally {
    // Allow retries later if empty
    const res = await task.catch(() => new Map());
    if (res.size === 0) surahPrefetchPromises.delete(surah);
  }
}

/**
 * Fetches concise Arabic Tafsir Al-Muyassar (King Fahd Quran Complex edition) for a single Ayah,
 * caching both in RAM and IndexedDB for instant offline re-reads.
 */
export async function getAyahTafsirMuyassar(surah: number, ayah: number): Promise<TafsirEntry> {
  const verseKey = `${surah}:${ayah}`;
  const inRam = memoryCache.get(verseKey);
  if (inRam) return inRam;

  const kvKey = `tafsir:muyassar:${verseKey}`;
  try {
    const cached = await getKV<TafsirEntry>(kvKey);
    if (cached?.text) {
      memoryCache.set(verseKey, cached);
      return cached;
    }
  } catch {
    // Continue to surah batch or single fetch
  }

  // Try batch Surah fetch first so subsequent verses in the same Surah are instant
  const surahMap = await prefetchSurahTafsirMuyassar(surah);
  const fromBatch = surahMap.get(ayah);
  if (fromBatch) return fromBatch;

  const res = await fetch(`https://api.alquran.cloud/v1/ayah/${surah}:${ayah}/ar.muyassar`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error('تعذر جلب التفسير الميسّر حالياً.');
  }
  const json = (await res.json()) as {
    code?: number;
    data?: { text?: string; edition?: { name?: string } };
  };
  const text = json?.data?.text?.trim();
  if (!text) {
    throw new Error('لم يتوفر نص التفسير لهذه الآية حالياً.');
  }

  const entry: TafsirEntry = {
    verseKey,
    text,
    sourceNameAr: 'التفسير الميسّر — مجمع الملك فهد',
    fetchedAt: Date.now(),
  };
  memoryCache.set(verseKey, entry);
  void setKV(kvKey, entry).catch(() => {});
  return entry;
}

/**
 * Prepares the spoken explanation script (Tafsir Al-Muyassar + authentic Asbab Al-Nuzul story if present)
 * for one Ayah or a contiguous range of Ayahs inside a Surah.
 */
export async function getSpokenTafsirForRange(
  surah: number,
  fromAyah: number,
  toAyah: number,
): Promise<{
  surah: number;
  fromAyah: number;
  toAyah: number;
  text: string;
  hasStory: boolean;
  storyTitleAr?: string;
} | null> {
  const start = Math.min(fromAyah, toAyah);
  const end = Math.max(fromAyah, toAyah);
  const surahMap = await prefetchSurahTafsirMuyassar(surah);

  const items: Array<{ ayah: number; tafsirText: string }> = [];
  for (let a = start; a <= end; a++) {
    let entry = surahMap.get(a) ?? memoryCache.get(`${surah}:${a}`);
    if (!entry) {
      try {
        entry = await getAyahTafsirMuyassar(surah, a);
      } catch {
        continue;
      }
    }
    if (entry?.text) {
      items.push({ ayah: a, tafsirText: entry.text });
    }
  }

  if (items.length === 0) return null;
  const built = buildSpokenExplanationScript({ surah, ayahs: items });
  if (!built.text) return null;

  return {
    surah,
    fromAyah: start,
    toAyah: end,
    text: built.text,
    hasStory: built.hasStory,
    storyTitleAr: built.storyTitleAr,
  };
}
