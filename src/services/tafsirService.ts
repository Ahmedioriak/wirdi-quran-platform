import { getKV, setKV } from '../db/wirdiDb';

export interface TafsirEntry {
  verseKey: string;
  text: string;
  sourceNameAr: string;
  fetchedAt: number;
}

const memoryCache = new Map<string, TafsirEntry>();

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
    // Continue to network fetch
  }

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
