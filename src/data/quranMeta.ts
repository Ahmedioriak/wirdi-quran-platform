import {
  findJuz,
  findPage,
  findRubAlHizb,
  findSurahAyahByAyahId,
  getPageMeta,
  getRubAlHizbMeta,
  getSurahMeta,
  type AyahNo,
  type Juz,
  type Page,
  type RubAlHizbId,
  type Surah,
} from 'quran-meta/hafs';

export interface SurahSummary {
  number: number;
  nameAr: string;
  ayahCount: number;
  isMeccan: boolean;
  startPage: number;
  endPage: number;
  juzStart: number;
}

export interface PageStructuralMeta {
  pageNumber: number;
  firstSurah: number;
  firstAyah: number;
  lastSurah: number;
  lastAyah: number;
  firstVerseKey: string;
  lastVerseKey: string;
  expectedAyahCount: number;
  juzNumber: number;
  hizbNumber: number;
  halfHizbNumber: number; // 1..120
  rubNumber: number; // 1..240
  quarterInHizb: 1 | 2 | 3 | 4;
  surahNumbersOnPage: number[];
}

export const TOTAL_PAGES = 604;
export const TOTAL_SURAHS = 114;
export const TOTAL_JUZ = 30;
export const TOTAL_HALF_HIZBS = 120;

export interface HalfHizbMeta {
  halfHizbNumber: number; // 1..120
  hizbNumber: number; // 1..60
  halfInHizb: 1 | 2; // 1 = النصف الأول، 2 = النصف الثاني
  juzNumber: number; // 1..30
  firstSurah: number;
  firstAyah: number;
  lastSurah: number;
  lastAyah: number;
  firstAyahId: number;
  lastAyahId: number;
  firstVerseKey: string;
  lastVerseKey: string;
  startPage: number;
  endPage: number;
  pageCount: number;
  ayahCount: number;
  labelAr: string;
  surahRangeAr: string;
}

const ARABIC_DIACRITICS_REGEX = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\uFEFF]/g;

export function normalizeArabicForSearch(text: string): string {
  return text
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export const ALL_SURAHS: SurahSummary[] = Array.from({ length: TOTAL_SURAHS }, (_, idx) => {
  const num = (idx + 1) as Surah;
  const meta = getSurahMeta(num);
  const startPage = findPage(num, 1);
  const endPage = findPage(num, meta.ayahCount);
  const juzStart = findJuz(num, 1);
  return {
    number: num,
    nameAr: meta.name,
    ayahCount: meta.ayahCount,
    isMeccan: meta.isMeccan,
    startPage,
    endPage,
    juzStart,
  };
});

const SURAH_MAP = new Map<number, SurahSummary>(ALL_SURAHS.map((s) => [s.number, s]));

export function getSurahInfo(surahNumber: number): SurahSummary {
  const clamped = Math.max(1, Math.min(TOTAL_SURAHS, Math.trunc(surahNumber)));
  return SURAH_MAP.get(clamped) ?? ALL_SURAHS[0];
}

export function getPageForAyah(surahNumber: number, ayahNumber: number): number {
  const s = getSurahInfo(surahNumber);
  const a = Math.max(1, Math.min(s.ayahCount, Math.trunc(ayahNumber)));
  return findPage(s.number as Surah, a as AyahNo);
}

export function getPageStructuralMeta(pageNumber: number): PageStructuralMeta {
  const clamped = Math.max(1, Math.min(TOTAL_PAGES, Math.trunc(pageNumber))) as Page;
  const p = getPageMeta(clamped);
  const [firstSurah, firstAyah] = p.first;
  const [lastSurah, lastAyah] = p.last;
  const rubNumber = findRubAlHizb(firstSurah as Surah, firstAyah as AyahNo);
  const rubMeta = getRubAlHizbMeta(rubNumber);
  const juzNumber = rubMeta.juz;
  const hizbNumber = rubMeta.hizbId;
  const halfHizbNumber = Math.ceil(rubNumber / 2);
  const quarterInHizb = (((rubNumber - 1) % 4) + 1) as 1 | 2 | 3 | 4;

  const surahSet = new Set<number>();
  for (let id = p.firstAyahId; id <= p.lastAyahId; id++) {
    const [s] = findSurahAyahByAyahId(id);
    surahSet.add(s);
  }

  return {
    pageNumber: clamped,
    firstSurah,
    firstAyah,
    lastSurah,
    lastAyah,
    firstVerseKey: `${firstSurah}:${firstAyah}`,
    lastVerseKey: `${lastSurah}:${lastAyah}`,
    expectedAyahCount: p.lastAyahId - p.firstAyahId + 1,
    juzNumber,
    hizbNumber,
    halfHizbNumber,
    rubNumber,
    quarterInHizb,
    surahNumbersOnPage: Array.from(surahSet),
  };
}

export function getAyahKeysForPage(pageNumber: number): Array<{ surah: number; ayah: number; verseKey: string }> {
  const clamped = Math.max(1, Math.min(TOTAL_PAGES, Math.trunc(pageNumber))) as Page;
  const p = getPageMeta(clamped);
  const list: Array<{ surah: number; ayah: number; verseKey: string }> = [];
  for (let id = p.firstAyahId; id <= p.lastAyahId; id++) {
    const [surah, ayah] = findSurahAyahByAyahId(id);
    list.push({ surah, ayah, verseKey: `${surah}:${ayah}` });
  }
  return list;
}

export function getAyahKeysForPageRange(
  startPage: number,
  endPage: number,
): Array<{ surah: number; ayah: number; verseKey: string; page: number }> {
  const from = Math.max(1, Math.min(TOTAL_PAGES, Math.trunc(startPage)));
  const to = Math.max(from, Math.min(TOTAL_PAGES, Math.trunc(endPage)));
  const out: Array<{ surah: number; ayah: number; verseKey: string; page: number }> = [];
  for (let p = from; p <= to; p++) {
    const keys = getAyahKeysForPage(p);
    for (const k of keys) {
      out.push({ ...k, page: p });
    }
  }
  return out;
}

export function getStartPageOfJuz(juz: number): number {
  const clamped = Math.max(1, Math.min(TOTAL_JUZ, Math.trunc(juz))) as Juz;
  // Find first page whose juzNumber === clamped
  for (let p = 1; p <= TOTAL_PAGES; p++) {
    const meta = getPageStructuralMeta(p);
    if (meta.juzNumber === clamped) return p;
  }
  return 1;
}

export function formatQuarterLabel(quarterInHizb: 1 | 2 | 3 | 4): string {
  switch (quarterInHizb) {
    case 1:
      return 'بداية الحزب';
    case 2:
      return 'ربع الحزب';
    case 3:
      return 'نصف الحزب';
    case 4:
      return 'ثلاثة أرباع الحزب';
  }
}

export function toArabicIndicDigits(num: number | string): string {
  const map = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(num).replace(/\d/g, (d) => map[Number(d)]);
}

const HALF_HIZB_CACHE = new Map<number, HalfHizbMeta>();

export function getHalfHizbMeta(halfHizbNumber: number): HalfHizbMeta {
  const num = ((((Math.trunc(halfHizbNumber) - 1) % TOTAL_HALF_HIZBS) + TOTAL_HALF_HIZBS) % TOTAL_HALF_HIZBS) + 1;
  const cached = HALF_HIZB_CACHE.get(num);
  if (cached) return cached;

  const r1 = getRubAlHizbMeta(((num - 1) * 2 + 1) as RubAlHizbId);
  const r2 = getRubAlHizbMeta((num * 2) as RubAlHizbId);
  // Start the continuous Wirdi plan from the beginning of Surah Al-Baqarah (2:1, Page 2, ayahId 8)
  const [firstSurah, firstAyah] = num === 1 ? [2, 1] : r1.first;
  const firstAyahId = num === 1 ? 8 : r1.firstAyahId;
  const [lastSurah, lastAyah] = r2.last;
  const startPage = findPage(firstSurah as Surah, firstAyah as AyahNo);
  const endPage = findPage(lastSurah as Surah, lastAyah as AyahNo);
  const halfInHizb: 1 | 2 = num % 2 === 1 ? 1 : 2;
  const startSurahName = getSurahInfo(firstSurah).nameAr;
  const endSurahName = getSurahInfo(lastSurah).nameAr;

  const meta: HalfHizbMeta = {
    halfHizbNumber: num,
    hizbNumber: r1.hizbId,
    halfInHizb,
    juzNumber: r1.juz,
    firstSurah,
    firstAyah,
    lastSurah,
    lastAyah,
    firstAyahId,
    lastAyahId: r2.lastAyahId,
    firstVerseKey: `${firstSurah}:${firstAyah}`,
    lastVerseKey: `${lastSurah}:${lastAyah}`,
    startPage,
    endPage,
    pageCount: endPage - startPage + 1,
    ayahCount: r2.lastAyahId - firstAyahId + 1,
    labelAr: `نصف الحزب ${num} (الحزب ${r1.hizbId} — ${halfInHizb === 1 ? 'النصف الأول' : 'النصف الثاني'})`,
    surahRangeAr:
      firstSurah === lastSurah ? `سورة ${startSurahName}` : `من ${startSurahName} إلى ${endSurahName}`,
  };

  HALF_HIZB_CACHE.set(num, meta);
  return meta;
}

export function getAyahKeysForHalfHizb(
  halfHizbNumber: number,
): Array<{ surah: number; ayah: number; verseKey: string; page: number }> {
  return getAyahKeysForHalfHizbRange(halfHizbNumber, 1);
}

export type DailyHalfHizbSpan = 1 | 2 | 3 | 4;

export interface SegmentRangeMeta {
  startHalfHizb: number; // 1..120
  endHalfHizb: number; // 1..120
  spanHalfHizbs: DailyHalfHizbSpan;
  firstAyahId: number;
  lastAyahId: number;
  firstSurah: number;
  lastSurah: number;
  startPage: number;
  endPage: number;
  pageCount: number;
  ayahCount: number;
  labelAr: string;
  shortCodeAr: string;
  surahRangeAr: string;
}

export function getHalfHizbRangeMeta(
  startHalfHizb: number,
  spanHalfHizbs: DailyHalfHizbSpan,
): SegmentRangeMeta {
  const start =
    ((((Math.trunc(startHalfHizb) - 1) % TOTAL_HALF_HIZBS) + TOTAL_HALF_HIZBS) % TOTAL_HALF_HIZBS) + 1;
  const end = Math.min(TOTAL_HALF_HIZBS, start + spanHalfHizbs - 1);
  const firstMeta = getHalfHizbMeta(start);
  const lastMeta = getHalfHizbMeta(end);
  const firstSurahName = getSurahInfo(firstMeta.firstSurah).nameAr;
  const lastSurahName = getSurahInfo(lastMeta.lastSurah).nameAr;

  let labelAr: string;
  let shortCodeAr: string;
  if (spanHalfHizbs === 1) {
    labelAr = firstMeta.labelAr;
    shortCodeAr = `نصف حزب ${start}`;
  } else if (spanHalfHizbs === 2 && start % 2 === 1) {
    const hizbNum = Math.ceil(start / 2);
    labelAr = `الحزب ${hizbNum} كاملاً (الجزء ${firstMeta.juzNumber})`;
    shortCodeAr = `حزب ${hizbNum}`;
  } else if (spanHalfHizbs === 4 && start % 4 === 1) {
    const juzNum = Math.ceil(start / 4);
    labelAr = `الجزء ${juzNum} كاملاً (الحزبان ${firstMeta.hizbNumber} و${lastMeta.hizbNumber})`;
    shortCodeAr = `جزء ${juzNum}`;
  } else {
    const unitName = spanHalfHizbs === 2 ? 'حزب' : spanHalfHizbs === 3 ? 'حزب ونصف' : 'جزء';
    labelAr = `${unitName} (من نصف الحزب ${start} إلى ${end})`;
    shortCodeAr = `ن${start}–${end}`;
  }

  return {
    startHalfHizb: start,
    endHalfHizb: end,
    spanHalfHizbs,
    firstAyahId: firstMeta.firstAyahId,
    lastAyahId: lastMeta.lastAyahId,
    firstSurah: firstMeta.firstSurah,
    lastSurah: lastMeta.lastSurah,
    startPage: firstMeta.startPage,
    endPage: lastMeta.endPage,
    pageCount: lastMeta.endPage - firstMeta.startPage + 1,
    ayahCount: lastMeta.lastAyahId - firstMeta.firstAyahId + 1,
    labelAr,
    shortCodeAr,
    surahRangeAr:
      firstMeta.firstSurah === lastMeta.lastSurah
        ? `سورة ${firstSurahName}`
        : `من ${firstSurahName} إلى ${lastSurahName}`,
  };
}

export function getAyahKeysForHalfHizbRange(
  startHalfHizb: number,
  spanHalfHizbs: DailyHalfHizbSpan,
): Array<{ surah: number; ayah: number; verseKey: string; page: number }> {
  const meta = getHalfHizbRangeMeta(startHalfHizb, spanHalfHizbs);
  const out: Array<{ surah: number; ayah: number; verseKey: string; page: number }> = [];
  for (let id = meta.firstAyahId; id <= meta.lastAyahId; id++) {
    const [surah, ayah] = findSurahAyahByAyahId(id);
    const page = findPage(surah as Surah, ayah as AyahNo);
    out.push({ surah, ayah, verseKey: `${surah}:${ayah}`, page });
  }
  return out;
}
