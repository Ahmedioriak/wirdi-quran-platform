import { ALL_SURAHS, getSurahInfo } from '../data/quranMeta';

type PluralForms = { one: string; two: string; few: string; many: string };

/** Arabic counted nouns: 1 يوم، يومان، 3 أيام، 11 يوماً */
export function countAr(n: number, f: PluralForms): string {
  const v = Math.round(n);
  if (v === 1) return f.one;
  if (v === 2) return f.two;
  const mod = v % 100;
  if (mod >= 3 && mod <= 10) return `${v} ${f.few}`;
  return `${v} ${f.many}`;
}

export const DAYS: PluralForms = { one: 'يوم واحد', two: 'يومان', few: 'أيام', many: 'يوماً' };
/** After a preposition such as «بعد» */
export const DAYS_AFTER: PluralForms = { one: 'يوم', two: 'يومين', few: 'أيام', many: 'يوماً' };
export const TIMES: PluralForms = { one: 'مرة', two: 'مرتين', few: 'مرات', many: 'مرة' };
export const MINUTES: PluralForms = { one: 'دقيقة', two: 'دقيقتان', few: 'دقائق', many: 'دقيقة' };

export function formatDuration(totalMinutes: number): string {
  const m = Math.max(0, Math.round(totalMinutes));
  if (m < 60) return m === 0 ? '0 دقيقة' : countAr(m, MINUTES);
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `${h} س` : `${h} س ${rem} د`;
}

export function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

const HARAKAT = /[\u064B-\u0652\u0670]/g;

/** Surah name without vowel marks, for headings and lists. */
export function surahName(surahNumber: number): string {
  return getSurahInfo(surahNumber).nameAr.replace(HARAKAT, '');
}

const VOWELLED_NAMES = ALL_SURAHS.map((s) => s.nameAr)
  .filter((n) => n.length > 3 && n.replace(HARAKAT, '') !== n)
  .sort((a, b) => b.length - a.length);
const VOWELLED_NAMES_RE = new RegExp(VOWELLED_NAMES.join('|'), 'g');

/** Removes vowel marks from surah names inside an interface label, and only from them. */
export function plain(label: string): string {
  return label.replace(VOWELLED_NAMES_RE, (name) => name.replace(HARAKAT, ''));
}

export function pageSpan(start: number, end: number): string {
  return start === end ? `صفحة ${start}` : `الصفحات ${start} إلى ${end}`;
}

const HIJRI = (() => {
  try {
    return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return new Intl.DateTimeFormat('ar', { weekday: 'long', day: 'numeric', month: 'long' });
  }
})();

export function hijriDate(d = new Date()): string {
  return HIJRI.format(d);
}

const SHORT_DATE = new Intl.DateTimeFormat('ar-u-nu-latn-ca-gregory', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

export function shortDate(ms: number): string {
  return SHORT_DATE.format(new Date(ms));
}

/** Service errors written in Arabic are shown as they are; raw browser errors are replaced. */
export function arabicError(err: unknown, fallback: string): string {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return /[\u0600-\u06FF]/.test(msg) ? msg : fallback;
}
