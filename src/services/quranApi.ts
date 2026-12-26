import {
  db,
  type AudioChapterMetaRecord,
  type MushafPageRecord,
  type MushafVerse,
  type MushafWord,
  type OfflinePackRecord,
  type VerseTimestamp,
} from '../db/wirdiDb';
import {
  ALL_SURAHS,
  getAyahKeysForPageRange,
  getPageForAyah,
  getPageStructuralMeta,
  normalizeArabicForSearch,
  TOTAL_PAGES,
} from '../data/quranMeta';
import { getAyahAudioUrl, getPrimarySurahAudioUrl, getReciterById } from '../data/reciters';

const loadedQcfFonts = new Set<number>();
const pendingQcfFonts = new Map<number, Promise<boolean>>();

export function getQcfFontFamily(pageNumber: number): string {
  return `QCF_P${String(pageNumber).padStart(3, '0')}`;
}

export function getQcfFontUrl(pageNumber: number): string {
  return `https://static.qurancdn.com/fonts/quran/hafs/v2/woff2/p${pageNumber}.woff2`;
}

/**
 * Dynamically loads the official King Fahd Complex QCF V2 woff2 font for a Madani Mushaf page.
 * Returns true if loaded cleanly, false if unavailable (triggers Unicode Uthmani fallback).
 */
export async function ensureQcfPageFont(pageNumber: number): Promise<boolean> {
  if (typeof window === 'undefined' || typeof FontFace === 'undefined') return false;
  if (loadedQcfFonts.has(pageNumber)) return true;
  const existing = pendingQcfFonts.get(pageNumber);
  if (existing) return existing;

  const task = (async () => {
    try {
      const family = getQcfFontFamily(pageNumber);
      const url = getQcfFontUrl(pageNumber);
      const face = new FontFace(family, `url(${url}) format('woff2')`, { display: 'swap' });
      const loaded = await face.load();
      document.fonts.add(loaded);
      loadedQcfFonts.add(pageNumber);
      return true;
    } catch {
      return false;
    } finally {
      pendingQcfFonts.delete(pageNumber);
    }
  })();

  pendingQcfFonts.set(pageNumber, task);
  return task;
}

interface QuranComWordDto {
  id: number;
  position: number;
  char_type_name: string;
  text_uthmani?: string;
  text?: string;
  code_v1?: string;
  code_v2?: string;
  line_number: number;
  page_number: number;
}

interface QuranComVerseDto {
  verse_key: string;
  page_number: number;
  juz_number: number;
  hizb_number: number;
  rub_el_hizb_number: number;
  text_uthmani: string;
  words: QuranComWordDto[];
}

export async function fetchMushafPageFromQuranCom(pageNumber: number): Promise<MushafPageRecord> {
  const url =
    `https://api.quran.com/api/v4/verses/by_page/${pageNumber}` +
    `?words=true&word_fields=text_uthmani,line_number,code_v1,code_v2,char_type_name` +
    `&fields=text_uthmani,juz_number,hizb_number,rub_el_hizb_number,page_number&per_page=50`;

  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    throw new Error(`فشل جلب صفحة المصحف ${pageNumber} من Quran.com (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { verses: QuranComVerseDto[] };
  if (!Array.isArray(data.verses) || data.verses.length === 0) {
    throw new Error(`استجابة فارغة لصفحة المصحف ${pageNumber}`);
  }

  const verses: MushafVerse[] = data.verses.map((v) => {
    const [surahStr, ayahStr] = v.verse_key.split(':');
    const words: MushafWord[] = (v.words || []).map((w) => ({
      id: w.id,
      position: w.position,
      charTypeName: w.char_type_name,
      textUthmani: w.text_uthmani ?? w.text ?? '',
      codeV1: w.code_v1 ?? '',
      codeV2: w.code_v2 ?? '',
      lineNumber: w.line_number,
      pageNumber: w.page_number ?? pageNumber,
    }));
    return {
      verseKey: v.verse_key,
      surahNumber: Number(surahStr),
      ayahNumber: Number(ayahStr),
      pageNumber: v.page_number,
      juzNumber: v.juz_number,
      hizbNumber: v.hizb_number,
      rubElHizbNumber: v.rub_el_hizb_number,
      textUthmani: v.text_uthmani,
      words,
    };
  });

  const lineSet = new Set<number>();
  for (const v of verses) {
    for (const w of v.words) {
      if (w.lineNumber > 0) lineSet.add(w.lineNumber);
    }
  }

  const first = verses[0];
  return {
    pageNumber,
    verses,
    juzNumber: first.juzNumber,
    hizbNumber: first.hizbNumber,
    rubElHizbNumber: first.rubElHizbNumber,
    lineCount: lineSet.size,
    fetchedAt: Date.now(),
    source: 'quran.com-v4',
  };
}

export interface AlQuranCloudPageAyah {
  number: number;
  text: string;
  surah: { number: number; name: string };
  numberInSurah: number;
  juz: number;
  page: number;
  hizbQuarter: number;
}

export async function fetchMushafPageFromAlQuranCloud(pageNumber: number): Promise<AlQuranCloudPageAyah[]> {
  const url = `https://api.alquran.cloud/v1/page/${pageNumber}/quran-uthmani`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) {
    throw new Error(`فشل جلب المصدر المرجعي AlQuran Cloud للصفحة ${pageNumber} (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { data?: { ayahs?: AlQuranCloudPageAyah[] } };
  if (!data.data?.ayahs?.length) {
    throw new Error(`بيانات فارغة من AlQuran Cloud للصفحة ${pageNumber}`);
  }
  return data.data.ayahs;
}

/**
 * Loads a Mushaf page from local Dexie cache first, otherwise fetches from Quran Foundation v4
 * (with automatic fallback to AlQuran Cloud if Quran.com is unreachable) and stores locally.
 */
export async function getMushafPage(pageNumber: number, forceRefresh = false): Promise<MushafPageRecord> {
  const clamped = Math.max(1, Math.min(TOTAL_PAGES, Math.trunc(pageNumber)));
  if (!forceRefresh) {
    const cached = await db.pages.get(clamped);
    if (cached && cached.verses.length > 0) {
      return cached;
    }
  }

  try {
    const fresh = await fetchMushafPageFromQuranCom(clamped);
    await db.pages.put(fresh);
    return fresh;
  } catch (primaryError) {
    // Fallback to AlQuran Cloud Unicode Uthmani if primary API fails
    try {
      const ayahs = await fetchMushafPageFromAlQuranCloud(clamped);
      const structural = getPageStructuralMeta(clamped);
      const verses: MushafVerse[] = ayahs.map((a, idx) => ({
        verseKey: `${a.surah.number}:${a.numberInSurah}`,
        surahNumber: a.surah.number,
        ayahNumber: a.numberInSurah,
        pageNumber: a.page,
        juzNumber: a.juz,
        hizbNumber: Math.ceil(a.hizbQuarter / 4),
        rubElHizbNumber: a.hizbQuarter,
        textUthmani: a.text.replace(/^\uFEFF/, ''),
        words: a.text
          .replace(/^\uFEFF/, '')
          .split(/\s+/)
          .filter(Boolean)
          .map((token, wIdx) => ({
            id: idx * 100 + wIdx + 1,
            position: wIdx + 1,
            charTypeName: 'word',
            textUthmani: token,
            codeV1: '',
            codeV2: '',
            lineNumber: 1,
            pageNumber: clamped,
          })),
      }));
      const fallbackRecord: MushafPageRecord = {
        pageNumber: clamped,
        verses,
        juzNumber: structural.juzNumber,
        hizbNumber: structural.hizbNumber,
        rubElHizbNumber: structural.rubNumber,
        lineCount: 0,
        fetchedAt: Date.now(),
        source: 'alquran.cloud-fallback',
      };
      await db.pages.put(fallbackRecord);
      return fallbackRecord;
    } catch {
      throw primaryError;
    }
  }
}

/**
 * Fetches and caches verified millisecond verse + word timestamps for QDC reciters.
 */
export async function getChapterAudioMeta(
  reciterId: string,
  surahNumber: number,
): Promise<AudioChapterMetaRecord | null> {
  const reciter = getReciterById(reciterId);
  const key = `${reciter.id}:${surahNumber}`;
  const cached = await db.audioMeta.get(key);
  if (cached && cached.timestamps.length > 0) {
    return cached;
  }
  if (!reciter.qdcRecitationId) {
    return null;
  }

  try {
    const url = `https://api.quran.com/api/v4/chapter_recitations/${reciter.qdcRecitationId}/${surahNumber}?segments=true`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      audio_file?: {
        audio_url: string;
        timestamps?: Array<{
          verse_key: string;
          timestamp_from: number;
          timestamp_to: number;
          duration: number;
          segments?: number[][];
        }>;
      };
    };
    const file = json.audio_file;
    if (!file || !Array.isArray(file.timestamps) || file.timestamps.length === 0) return null;

    const timestamps: VerseTimestamp[] = file.timestamps.map((t) => ({
      verseKey: t.verse_key,
      timestampFrom: t.timestamp_from,
      timestampTo: t.timestamp_to,
      duration: t.duration,
      segments: Array.isArray(t.segments) ? t.segments : [],
    }));
    const lastEndMs = timestamps[timestamps.length - 1]?.timestampTo ?? 0;

    const record: AudioChapterMetaRecord = {
      key,
      reciterId: reciter.id,
      surahNumber,
      audioUrl: file.audio_url || getPrimarySurahAudioUrl(reciter, surahNumber),
      durationSec: lastEndMs > 0 ? Math.round(lastEndMs / 1000) : null,
      timestamps,
      isHealthy: true,
      checkedAt: Date.now(),
    };
    await db.audioMeta.put(record);
    return record;
  } catch {
    return null;
  }
}

export interface SearchHit {
  type: 'page' | 'surah' | 'verse';
  title: string;
  subtitle: string;
  pageNumber: number;
  surahNumber?: number;
  ayahNumber?: number;
  verseKey?: string;
}

export async function searchQuranUnified(rawQuery: string): Promise<SearchHit[]> {
  const q = rawQuery.trim();
  if (!q) return [];
  const hits: SearchHit[] = [];

  // 1. Direct verse key pattern "2:255" or "2/255"
  const keyMatch = q.match(/^(\d{1,3})\s*[:/،,-]\s*(\d{1,3})$/);
  if (keyMatch) {
    const surah = Number(keyMatch[1]);
    const ayah = Number(keyMatch[2]);
    if (surah >= 1 && surah <= 114) {
      const sInfo = ALL_SURAHS[surah - 1];
      if (ayah >= 1 && ayah <= sInfo.ayahCount) {
        const page = getPageForAyah(surah, ayah);
        hits.push({
          type: 'verse',
          title: `سورة ${sInfo.nameAr} — الآية ${ayah}`,
          subtitle: `صفحة ${page} • جزء ${sInfo.juzStart}`,
          pageNumber: page,
          surahNumber: surah,
          ayahNumber: ayah,
          verseKey: `${surah}:${ayah}`,
        });
      }
    }
  }

  // 2. Direct page number "1..604"
  const numOnly = q.match(/^\d{1,3}$/);
  if (numOnly) {
    const num = Number(numOnly[0]);
    if (num >= 1 && num <= TOTAL_PAGES) {
      const meta = getPageStructuralMeta(num);
      const sInfo = ALL_SURAHS[meta.firstSurah - 1];
      hits.push({
        type: 'page',
        title: `صفحة ${num} من مصحف المدينة`,
        subtitle: `تبدأ بـ ${sInfo.nameAr} (${meta.firstVerseKey}) • الجزء ${meta.juzNumber}`,
        pageNumber: num,
        surahNumber: meta.firstSurah,
        ayahNumber: meta.firstAyah,
      });
    }
    if (num >= 1 && num <= 114) {
      const sInfo = ALL_SURAHS[num - 1];
      hits.push({
        type: 'surah',
        title: `سورة ${sInfo.nameAr} (${num})`,
        subtitle: `${sInfo.ayahCount} آية • صفحة ${sInfo.startPage}`,
        pageNumber: sInfo.startPage,
        surahNumber: num,
        ayahNumber: 1,
      });
    }
  }

  // 3. Surah Arabic name matching
  const normQ = normalizeArabicForSearch(q);
  if (normQ.length >= 2) {
    for (const s of ALL_SURAHS) {
      if (normalizeArabicForSearch(s.nameAr).includes(normQ)) {
        hits.push({
          type: 'surah',
          title: `سورة ${s.nameAr}`,
          subtitle: `${s.isMeccan ? 'مكية' : 'مدنية'} • ${s.ayahCount} آية • صفحة ${s.startPage}`,
          pageNumber: s.startPage,
          surahNumber: s.number,
          ayahNumber: 1,
        });
      }
    }
  }

  // 4. Live verse text search via Quran.com v4 + local cached pages fallback
  if (normQ.length >= 3 && !numOnly && !keyMatch) {
    try {
      const res = await fetch(
        `https://api.quran.com/api/v4/search?q=${encodeURIComponent(q)}&size=12&language=ar`,
        { headers: { Accept: 'application/json' } },
      );
      if (res.ok) {
        const data = (await res.json()) as {
          search?: { results?: Array<{ verse_key: string; text: string }> };
        };
        const results = data.search?.results ?? [];
        for (const r of results) {
          const [sStr, aStr] = r.verse_key.split(':');
          const surah = Number(sStr);
          const ayah = Number(aStr);
          const page = getPageForAyah(surah, ayah);
          const sInfo = ALL_SURAHS[surah - 1];
          hits.push({
            type: 'verse',
            title: r.text.slice(0, 90),
            subtitle: `سورة ${sInfo?.nameAr ?? surah} (${r.verse_key}) • صفحة ${page}`,
            pageNumber: page,
            surahNumber: surah,
            ayahNumber: ayah,
            verseKey: r.verse_key,
          });
        }
      }
    } catch {
      // Offline fallback: search locally cached pages in Dexie
      const cachedPages = await db.pages.toArray();
      for (const p of cachedPages) {
        for (const v of p.verses) {
          if (normalizeArabicForSearch(v.textUthmani).includes(normQ)) {
            const sInfo = ALL_SURAHS[v.surahNumber - 1];
            hits.push({
              type: 'verse',
              title: v.textUthmani.slice(0, 90),
              subtitle: `سورة ${sInfo?.nameAr ?? v.surahNumber} (${v.verseKey}) • صفحة ${v.pageNumber} (محلي)`,
              pageNumber: v.pageNumber,
              surahNumber: v.surahNumber,
              ayahNumber: v.ayahNumber,
              verseKey: v.verseKey,
            });
            if (hits.length >= 20) break;
          }
        }
        if (hits.length >= 20) break;
      }
    }
  }

  return hits.slice(0, 20);
}

/**
 * Downloads Mushaf pages, QCF V2 page fonts, and verse-level audio clips into local Dexie + Cache API
 * for genuine offline Wird execution.
 */
export async function downloadOfflineWirdPack(
  startPage: number,
  endPage: number,
  reciterId: string,
  onProgress?: (done: number, total: number, label: string) => void,
): Promise<OfflinePackRecord> {
  const from = Math.max(1, Math.min(TOTAL_PAGES, Math.trunc(startPage)));
  const to = Math.max(from, Math.min(TOTAL_PAGES, Math.trunc(endPage)));
  const pages = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const reciter = getReciterById(reciterId);
  const ayahKeys = getAyahKeysForPageRange(from, to);

  const totalSteps = pages.length * 2 + ayahKeys.length;
  let completed = 0;

  // 1. Cache Mushaf pages + QCF V2 fonts
  const fontCache = typeof caches !== 'undefined' ? await caches.open('wirdi-qcf-v2-fonts') : null;
  for (const p of pages) {
    onProgress?.(completed, totalSteps, `حفظ بيانات صفحة ${p}...`);
    await getMushafPage(p);
    completed++;

    onProgress?.(completed, totalSteps, `حفظ خط مصحف المدينة لصفحة ${p}...`);
    if (fontCache) {
      try {
        await fontCache.add(getQcfFontUrl(p));
      } catch {
        // non-fatal; Unicode Uthmani remains available
      }
    }
    completed++;
  }

  // 2. Cache ayah audio clips for offline listening & repetition
  const audioCache = typeof caches !== 'undefined' ? await caches.open('wirdi-offline-audio') : null;
  const audioUrls: string[] = [];
  for (const item of ayahKeys) {
    const audioUrl = getAyahAudioUrl(reciter, item.surah, item.ayah);
    onProgress?.(completed, totalSteps, `تنزيل صوت الآية ${item.verseKey} (${reciter.nameAr})...`);
    if (audioCache) {
      try {
        const existing = await audioCache.match(audioUrl);
        if (!existing) {
          await audioCache.add(audioUrl);
        }
        audioUrls.push(audioUrl);
      } catch {
        // skip individual clip failure
      }
    }
    completed++;
  }

  const pack: OfflinePackRecord = {
    packId: `pack:${reciter.id}:${from}-${to}`,
    title: from === to ? `صفحة ${from}` : `الصفحات ${from} – ${to}`,
    pages,
    reciterId: reciter.id,
    audioUrls,
    audioCount: audioUrls.length,
    downloadedAt: Date.now(),
  };

  await db.offlinePacks.put(pack);
  onProgress?.(totalSteps, totalSteps, 'اكتمل التنزيل للعمل دون إنترنت');
  return pack;
}

export async function deleteOfflineWirdPack(packId: string): Promise<void> {
  const pack = await db.offlinePacks.get(packId);
  if (pack && typeof caches !== 'undefined') {
    const audioCache = await caches.open('wirdi-offline-audio');
    await Promise.all(pack.audioUrls.map((u) => audioCache.delete(u)));
  }
  await db.offlinePacks.delete(packId);
}
