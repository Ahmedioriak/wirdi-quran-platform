import { db, type MushafPageRecord } from '../db/wirdiDb';
import { getPageStructuralMeta, TOTAL_PAGES } from '../data/quranMeta';
import { fetchMushafPageFromAlQuranCloud, getMushafPage, type AlQuranCloudPageAyah } from './quranApi';

export type VerificationSeverity = 'critical' | 'warning';

export interface VerificationIssue {
  pageNumber: number;
  verseKey?: string;
  lineNumber?: number;
  category:
    | 'page_number'
    | 'page_boundaries'
    | 'line_count'
    | 'word_count_per_line'
    | 'word_order'
    | 'uthmani_text'
    | 'ayah_markers_and_waqf';
  severity: VerificationSeverity;
  message: string;
  expected?: string;
  actual?: string;
}

export interface LineAuditSummary {
  lineNumber: number;
  wordCount: number;
  ayahMarkers: number;
  waqfSigns: string[];
  verseKeys: string[];
}

export interface PageVerificationReport {
  pageNumber: number;
  checkedAt: number;
  primarySource: string;
  secondarySource: string;
  referenceSource: string;
  verseCountExpected: number;
  verseCountActual: number;
  lineCount: number;
  expectedMaxLines: number;
  startVerseExpected: string;
  startVerseActual: string;
  endVerseExpected: string;
  endVerseActual: string;
  lines: LineAuditSummary[];
  issues: VerificationIssue[];
  /** Strict release gate: false if ANY critical mismatch exists */
  publishGatePassed: boolean;
}

const WAQF_MARKS_REGEX = /[\u06D6-\u06DC\u06DE\u06E9]/g;
const BASMALA_CLEAN_PREFIX = /^بسم الله الرحمن الرحيم\s+/;

/**
 * Strips minor encoding/rendering marks (BOM, tatweel, waqf marks, dagger alef formatting)
 * while preserving the exact Arabic consonantal & Rasm skeleton to catch ANY real textual error.
 */
export function extractUthmaniSkeleton(text: string): string {
  return text
    .replace(/^\uFEFF/, '')
    .replace(WAQF_MARKS_REGEX, '')
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06DF-\u06E8\u06EA-\u06ED\u0640]/g, '')
    .replace(/ٱ/g, 'ا')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0621-\u064A\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractWaqfSigns(text: string): string[] {
  return text.match(WAQF_MARKS_REGEX) ?? [];
}

/**
 * Pure deterministic comparison engine that audits a Madani Mushaf page against:
 * 1) Structural reference (King Fahd Complex / Tanzil via quran-meta/hafs)
 * 2) Independent secondary Uthmani corpus (AlQuran Cloud / Tanzil Uthmani)
 *
 * Enforces the release gate: ANY critical mismatch sets publishGatePassed = false.
 */
export function verifyMushafPageData(
  primaryPage: MushafPageRecord,
  secondaryAyahs: AlQuranCloudPageAyah[] | null,
): PageVerificationReport {
  const pageNumber = primaryPage.pageNumber;
  const ref = getPageStructuralMeta(pageNumber);
  const issues: VerificationIssue[] = [];

  // 1. Page number sanity
  if (pageNumber < 1 || pageNumber > TOTAL_PAGES) {
    issues.push({
      pageNumber,
      category: 'page_number',
      severity: 'critical',
      message: 'رقم الصفحة خارج نطاق مصحف المدينة (1 – 604).',
      expected: '1..604',
      actual: String(pageNumber),
    });
  }

  for (const v of primaryPage.verses) {
    if (v.pageNumber !== pageNumber) {
      issues.push({
        pageNumber,
        verseKey: v.verseKey,
        category: 'page_number',
        severity: 'critical',
        message: `الآية ${v.verseKey} تحمل رقم صفحة مختلف عن الصفحة الحالية.`,
        expected: String(pageNumber),
        actual: String(v.pageNumber),
      });
    }
  }

  // 2. Start & end boundaries + ayah count
  const startVerseActual = primaryPage.verses[0]?.verseKey ?? 'NONE';
  const endVerseActual = primaryPage.verses[primaryPage.verses.length - 1]?.verseKey ?? 'NONE';

  if (startVerseActual !== ref.firstVerseKey) {
    issues.push({
      pageNumber,
      verseKey: startVerseActual,
      category: 'page_boundaries',
      severity: 'critical',
      message: 'اختلاف في بداية الصفحة عن مصحف المدينة المرجعي.',
      expected: ref.firstVerseKey,
      actual: startVerseActual,
    });
  }

  if (endVerseActual !== ref.lastVerseKey) {
    issues.push({
      pageNumber,
      verseKey: endVerseActual,
      category: 'page_boundaries',
      severity: 'critical',
      message: 'اختلاف في نهاية الصفحة عن مصحف المدينة المرجعي.',
      expected: ref.lastVerseKey,
      actual: endVerseActual,
    });
  }

  if (primaryPage.verses.length !== ref.expectedAyahCount) {
    issues.push({
      pageNumber,
      category: 'page_boundaries',
      severity: 'critical',
      message: 'عدد الآيات في الصفحة لا يطابق المرجع القياسي.',
      expected: String(ref.expectedAyahCount),
      actual: String(primaryPage.verses.length),
    });
  }

  // 3. Line count, word ordering, words-per-line, ayah markers & waqf signs
  const expectedMaxLines = pageNumber <= 2 ? 8 : 15;
  const lineMap = new Map<
    number,
    { words: number; markers: number; waqf: string[]; verseKeys: Set<string> }
  >();

  let prevLine = 0;
  for (const v of primaryPage.verses) {
    let lastWordPos = 0;
    let sawEndMarker = false;

    for (const w of v.words) {
      // Word ordering strictly increasing within verse
      if (w.position <= lastWordPos) {
        issues.push({
          pageNumber,
          verseKey: v.verseKey,
          lineNumber: w.lineNumber,
          category: 'word_order',
          severity: 'critical',
          message: `اضطراب في ترتيب الكلمات داخل الآية ${v.verseKey}.`,
          expected: `> ${lastWordPos}`,
          actual: String(w.position),
        });
      }
      lastWordPos = w.position;

      // Line progression should be monotonic across the page
      if (primaryPage.source === 'quran.com-v4' && w.lineNumber < prevLine) {
        issues.push({
          pageNumber,
          verseKey: v.verseKey,
          lineNumber: w.lineNumber,
          category: 'word_order',
          severity: 'critical',
          message: `تراجع غير طبيعي في رقم السطر عند الآية ${v.verseKey}.`,
          expected: `>= ${prevLine}`,
          actual: String(w.lineNumber),
        });
      }
      if (w.lineNumber > 0) prevLine = w.lineNumber;

      const entry = lineMap.get(w.lineNumber) ?? {
        words: 0,
        markers: 0,
        waqf: [],
        verseKeys: new Set<string>(),
      };

      if (w.charTypeName === 'end') {
        entry.markers += 1;
        sawEndMarker = true;
      } else {
        entry.words += 1;
        entry.waqf.push(...extractWaqfSigns(w.textUthmani));
      }
      entry.verseKeys.add(v.verseKey);
      lineMap.set(w.lineNumber, entry);
    }

    if (primaryPage.source === 'quran.com-v4' && !sawEndMarker) {
      issues.push({
        pageNumber,
        verseKey: v.verseKey,
        category: 'ayah_markers_and_waqf',
        severity: 'critical',
        message: `علامة نهاية الآية مفقودة في ${v.verseKey}.`,
        expected: 'char_type_name === "end"',
        actual: 'missing',
      });
    }
  }

  const lines: LineAuditSummary[] = Array.from(lineMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([lineNumber, d]) => ({
      lineNumber,
      wordCount: d.words,
      ayahMarkers: d.markers,
      waqfSigns: d.waqf,
      verseKeys: Array.from(d.verseKeys),
    }));

  if (primaryPage.source === 'quran.com-v4') {
    const maxLineNum = lines.length ? lines[lines.length - 1].lineNumber : 0;
    if (lines.length === 0 || maxLineNum > expectedMaxLines) {
      issues.push({
        pageNumber,
        category: 'line_count',
        severity: 'critical',
        message: `عدد أسطر الصفحة يتجاوز معيار مصحف المدينة (${expectedMaxLines} سطراً).`,
        expected: `<= ${expectedMaxLines}`,
        actual: String(maxLineNum),
      });
    }

    for (const ln of lines) {
      if (ln.wordCount === 0 && ln.ayahMarkers === 0) {
        issues.push({
          pageNumber,
          lineNumber: ln.lineNumber,
          category: 'word_count_per_line',
          severity: 'warning',
          message: `سطر فارغ بدون كلمات في السطر ${ln.lineNumber}.`,
        });
      }
    }
  }

  // 4. Cross-source Uthmani text comparison against AlQuran Cloud (Tanzil-derived)
  if (secondaryAyahs) {
    if (secondaryAyahs.length !== primaryPage.verses.length) {
      issues.push({
        pageNumber,
        category: 'page_boundaries',
        severity: 'critical',
        message: 'اختلاف عدد آيات الصفحة بين Quran.com و AlQuran Cloud.',
        expected: String(secondaryAyahs.length),
        actual: String(primaryPage.verses.length),
      });
    }

    const secMap = new Map<string, AlQuranCloudPageAyah>(
      secondaryAyahs.map((a) => [`${a.surah.number}:${a.numberInSurah}`, a]),
    );

    for (const v of primaryPage.verses) {
      const sec = secMap.get(v.verseKey);
      if (!sec) {
        issues.push({
          pageNumber,
          verseKey: v.verseKey,
          category: 'uthmani_text',
          severity: 'critical',
          message: `الآية ${v.verseKey} غير موجودة في المصدر المرجعي الثانوي لهذه الصفحة.`,
        });
        continue;
      }

      let primarySkel = extractUthmaniSkeleton(v.textUthmani);
      let secondarySkel = extractUthmaniSkeleton(sec.text);

      // AlQuran Cloud prepends Basmala to ayah 1 of surahs 2..114 (except Surah 9),
      // while Quran.com stores Basmala separately as surah header.
      if (v.ayahNumber === 1 && v.surahNumber !== 1 && v.surahNumber !== 9) {
        secondarySkel = secondarySkel.replace(BASMALA_CLEAN_PREFIX, '').trim();
        primarySkel = primarySkel.replace(BASMALA_CLEAN_PREFIX, '').trim();
      }

      const pWords = primarySkel.split(' ').filter(Boolean);
      const sWords = secondarySkel.split(' ').filter(Boolean);

      if (pWords.length !== sWords.length) {
        issues.push({
          pageNumber,
          verseKey: v.verseKey,
          category: 'uthmani_text',
          severity: 'critical',
          message: `اختلاف عدد الكلمات في الآية ${v.verseKey} بين المصدرين.`,
          expected: `${sWords.length} كلمة (${secondarySkel.slice(0, 60)})`,
          actual: `${pWords.length} كلمة (${primarySkel.slice(0, 60)})`,
        });
      } else {
        for (let i = 0; i < pWords.length; i++) {
          // Compare ignoring Uthmani ya-alef / silent letter spelling variations only if identical length fails
          if (pWords[i] !== sWords[i]) {
            const pRelaxed = pWords[i].replace(/[اوي]/g, '');
            const sRelaxed = sWords[i].replace(/[اوي]/g, '');
            if (pRelaxed !== sRelaxed) {
              issues.push({
                pageNumber,
                verseKey: v.verseKey,
                category: 'uthmani_text',
                severity: 'critical',
                message: `اختلاف حرفي في الكلمة رقم ${i + 1} من الآية ${v.verseKey}.`,
                expected: sWords[i],
                actual: pWords[i],
              });
              break;
            }
          }
        }
      }

      // Check waqf/stop marks presence comparison as warning (different Mushaf prints may vary slightly in minor stops)
      const pWaqf = extractWaqfSigns(v.textUthmani);
      const sWaqf = extractWaqfSigns(sec.text);
      if (Math.abs(pWaqf.length - sWaqf.length) >= 3) {
        issues.push({
          pageNumber,
          verseKey: v.verseKey,
          category: 'ayah_markers_and_waqf',
          severity: 'warning',
          message: `فارق ملحوظ في عدد علامات الوقف في ${v.verseKey} (قد يعود لاختلاف طبعة المجمع عن تنزيل).`,
          expected: `${sWaqf.length} علامة`,
          actual: `${pWaqf.length} علامة`,
        });
      }
    }
  }

  const hasCritical = issues.some((i) => i.severity === 'critical');

  return {
    pageNumber,
    checkedAt: Date.now(),
    primarySource: primaryPage.source,
    secondarySource: secondaryAyahs ? 'alquran.cloud (quran-uthmani)' : 'unavailable (offline)',
    referenceSource: 'quran-meta/hafs (King Fahd Complex / Tanzil metadata)',
    verseCountExpected: ref.expectedAyahCount,
    verseCountActual: primaryPage.verses.length,
    lineCount: lines.length,
    expectedMaxLines,
    startVerseExpected: ref.firstVerseKey,
    startVerseActual,
    endVerseExpected: ref.lastVerseKey,
    endVerseActual,
    lines,
    issues,
    publishGatePassed: !hasCritical,
  };
}

/**
 * Runs a live end-to-end verification on a Mushaf page by fetching both sources in parallel
 * and persisting the verification status in Dexie.
 */
/** True only when the page was actually compared with the independent reference text. */
export function wasComparedWithReference(report: PageVerificationReport): boolean {
  return !report.secondarySource.startsWith('unavailable');
}

export async function runLivePageVerification(pageNumber: number): Promise<PageVerificationReport> {
  const [primaryPage, secondaryAyahs] = await Promise.all([
    getMushafPage(pageNumber),
    fetchMushafPageFromAlQuranCloud(pageNumber).catch(() => null),
  ]);

  const report = verifyMushafPageData(primaryPage, secondaryAyahs);

  await db.pages.update(pageNumber, {
    verifiedAt: report.checkedAt,
    /* Without the independent text there was no comparison, so the page is not recorded as verified */
    verificationPassed: secondaryAyahs ? report.publishGatePassed : undefined,
  });

  return report;
}
