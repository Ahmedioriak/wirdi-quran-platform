import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  Maximize2,
  Minimize2,
  Play,
  ShieldCheck,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { db, type BookmarkRecord, type MushafPageRecord, type MushafWord } from '../db/wirdiDb';
import {
  ALL_SURAHS,
  formatQuarterLabel,
  getPageStructuralMeta,
  getStartPageOfJuz,
  getSurahInfo,
  toArabicIndicDigits,
  TOTAL_JUZ,
  TOTAL_PAGES,
} from '../data/quranMeta';
import { ensureQcfPageFont, getMushafPage, getQcfFontFamily } from '../services/quranApi';

interface MushafViewProps {
  pageNumber: number;
  onChangePage: (page: number) => void;
  activeVerseKey: string | null;
  activeWordPosition: number | null;
  fontMode: 'qcf_v2' | 'uthmani_unicode';
  onToggleFontMode: () => void;
  fontScale: number;
  onChangeFontScale: (scale: number) => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  hideTextForRecitation: boolean;
  onToggleHideText: () => void;
  onPlayAyah: (surah: number, ayah: number) => void;
  onPlayPageFrom: (page: number, verseKey?: string) => void;
  onOpenQuickReview: (page: number) => void;
  onOpenVerifyPage: (page: number) => void;
}

interface RenderLineItem {
  verseKey: string;
  surahNumber: number;
  ayahNumber: number;
  word: MushafWord;
}

interface PageLineGroup {
  lineNumber: number;
  surahStartsBefore: number[];
  items: RenderLineItem[];
}

export const MushafView: React.FC<MushafViewProps> = ({
  pageNumber,
  onChangePage,
  activeVerseKey,
  activeWordPosition,
  fontMode,
  onToggleFontMode,
  fontScale,
  onChangeFontScale,
  focusMode,
  onToggleFocusMode,
  hideTextForRecitation,
  onToggleHideText,
  onPlayAyah,
  onPlayPageFrom,
  onOpenQuickReview,
  onOpenVerifyPage,
}) => {
  const [pageData, setPageData] = useState<MushafPageRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qcfLoaded, setQcfLoaded] = useState(false);
  const [selectedVerseKey, setSelectedVerseKey] = useState<string | null>(null);
  const [revealedVerses, setRevealedVerses] = useState<Set<string>>(() => new Set());
  const [bookmarksMap, setBookmarksMap] = useState<Map<string, BookmarkRecord>>(() => new Map());
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteSavedFlash, setNoteSavedFlash] = useState(false);

  const structuralMeta = useMemo(() => getPageStructuralMeta(pageNumber), [pageNumber]);
  const primarySurah = useMemo(
    () => getSurahInfo(structuralMeta.firstSurah),
    [structuralMeta.firstSurah],
  );

  // Load page data, QCF V2 font, bookmarks, and page note in parallel
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSelectedVerseKey(null);
    setRevealedVerses(new Set());

    async function loadAll() {
      try {
        const [page, fontOk, pageBookmarks, noteRow] = await Promise.all([
          getMushafPage(pageNumber),
          fontMode === 'qcf_v2' ? ensureQcfPageFont(pageNumber) : Promise.resolve(false),
          db.bookmarks.where('pageNumber').equals(pageNumber).toArray(),
          db.notes.get(pageNumber),
        ]);
        if (cancelled) return;
        setPageData(page);
        setQcfLoaded(fontOk);
        setBookmarksMap(new Map(pageBookmarks.map((b) => [b.verseKey, b])));
        setNoteText(noteRow?.content ?? '');
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : 'تعذر تحميل صفحة المصحف. تأكد من الاتصال أو نزّل الصفحات للاستخدام دون إنترنت.',
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadAll();
    return () => {
      cancelled = true;
    };
  }, [pageNumber, fontMode]);

  // Group words strictly by Madani Mushaf line_number (1..15)
  const lineGroups = useMemo<PageLineGroup[]>(() => {
    if (!pageData || pageData.source !== 'quran.com-v4') return [];
    const map = new Map<number, PageLineGroup>();
    const seenSurahStarts = new Set<number>();

    for (const verse of pageData.verses) {
      for (const word of verse.words) {
        const ln = word.lineNumber || 1;
        let group = map.get(ln);
        if (!group) {
          group = { lineNumber: ln, surahStartsBefore: [], items: [] };
          map.set(ln, group);
        }
        if (verse.ayahNumber === 1 && word.position === 1 && !seenSurahStarts.has(verse.surahNumber)) {
          seenSurahStarts.add(verse.surahNumber);
          group.surahStartsBefore.push(verse.surahNumber);
        }
        group.items.push({
          verseKey: verse.verseKey,
          surahNumber: verse.surahNumber,
          ayahNumber: verse.ayahNumber,
          word,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.lineNumber - b.lineNumber);
  }, [pageData]);

  const useQcfRendering = fontMode === 'qcf_v2' && qcfLoaded && pageData?.source === 'quran.com-v4';

  const handleToggleBookmark = async (verseKey: string, surahNumber: number, ayahNumber: number) => {
    if (bookmarksMap.has(verseKey)) {
      await db.bookmarks.delete(verseKey);
      const next = new Map(bookmarksMap);
      next.delete(verseKey);
      setBookmarksMap(next);
    } else {
      const surah = getSurahInfo(surahNumber);
      const record: BookmarkRecord = {
        verseKey,
        pageNumber,
        surahNumber,
        ayahNumber,
        label: `سورة ${surah.nameAr} — الآية ${ayahNumber}`,
        createdAt: Date.now(),
      };
      await db.bookmarks.put(record);
      const next = new Map(bookmarksMap);
      next.set(verseKey, record);
      setBookmarksMap(next);
    }
  };

  const handleSaveNote = async () => {
    const trimmed = noteText.trim();
    if (!trimmed) {
      await db.notes.delete(pageNumber);
    } else {
      await db.notes.put({ pageNumber, content: trimmed, updatedAt: Date.now() });
    }
    setNoteSavedFlash(true);
    setTimeout(() => setNoteSavedFlash(false), 1800);
  };

  const handleVerseTap = (verseKey: string) => {
    if (hideTextForRecitation) {
      setRevealedVerses((prev) => {
        const next = new Set(prev);
        if (next.has(verseKey)) next.delete(verseKey);
        else next.add(verseKey);
        return next;
      });
    }
    setSelectedVerseKey((prev) => (prev === verseKey ? null : verseKey));
  };

  const selectedVerseObj = useMemo(
    () => pageData?.verses.find((v) => v.verseKey === selectedVerseKey) ?? null,
    [pageData, selectedVerseKey],
  );

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3">
      {/* Top Mushaf Navigation & Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#d9c59a]/70 bg-white/85 px-3 py-2.5 shadow-xs backdrop-blur-xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* Surah selector */}
          <select
            aria-label="اختر السورة"
            value={structuralMeta.firstSurah}
            onChange={(e) => {
              const s = getSurahInfo(Number(e.target.value));
              onChangePage(s.startPage);
            }}
            className="rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-2.5 py-1.5 text-xs font-bold text-[#0f2e25] focus:border-[#b88a2d] focus:outline-hidden sm:text-sm"
          >
            {ALL_SURAHS.map((s) => (
              <option key={s.number} value={s.number}>
                {s.number}. {s.nameAr}
              </option>
            ))}
          </select>

          {/* Juz selector */}
          <select
            aria-label="اختر الجزء"
            value={structuralMeta.juzNumber}
            onChange={(e) => onChangePage(getStartPageOfJuz(Number(e.target.value)))}
            className="rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-2 py-1.5 text-xs font-semibold text-[#0f2e25] focus:border-[#b88a2d] focus:outline-hidden"
          >
            {Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).map((j) => (
              <option key={j} value={j}>
                الجزء {j}
              </option>
            ))}
          </select>

          {/* Direct Page Number Jump */}
          <div className="flex items-center gap-1 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-2 py-1 text-xs">
            <span className="text-[#5c6d66]">ص</span>
            <input
              type="number"
              min={1}
              max={TOTAL_PAGES}
              value={pageNumber}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v >= 1 && v <= TOTAL_PAGES) onChangePage(v);
              }}
              aria-label="رقم الصفحة"
              className="w-12 bg-transparent text-center font-bold text-[#0f2e25] focus:outline-hidden"
            />
            <span className="text-[#7c8c85]">/ {TOTAL_PAGES}</span>
          </div>
        </div>

        {/* Display & Tool Toggles */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleFontMode}
            title="تبديل بين رسم مصحف المدينة الأصلي (QCF V2) والنص العثماني Unicode"
            className="rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-2.5 py-1.5 text-xs font-semibold text-[#0f2e25] transition hover:bg-[#f2e8d0]"
          >
            {fontMode === 'qcf_v2' ? 'رسم المدينة QCF' : 'خط عثماني'}
          </button>

          <div className="flex items-center rounded-xl border border-[#d9c59a] bg-[#fdfaf2]">
            <button
              type="button"
              onClick={() => onChangeFontScale(Math.max(0.85, Number((fontScale - 0.1).toFixed(2))))}
              className="px-2 py-1 text-xs font-bold text-[#0f2e25] hover:bg-[#f2e8d0]"
              title="تصغير الخط"
            >
              أ-
            </button>
            <button
              type="button"
              onClick={() => onChangeFontScale(Math.min(1.4, Number((fontScale + 0.1).toFixed(2))))}
              className="border-r border-[#d9c59a] px-2 py-1 text-xs font-bold text-[#0f2e25] hover:bg-[#f2e8d0]"
              title="تكبير الخط"
            >
              أ+
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleHideText}
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
              hideTextForRecitation
                ? 'border-[#0f2e25] bg-[#0f2e25] text-[#f5df9c]'
                : 'border-[#d9c59a] bg-[#fdfaf2] text-[#0f2e25] hover:bg-[#f2e8d0]'
            }`}
            title="إخفاء الآيات للتسميع والاسترجاع النشط"
          >
            {hideTextForRecitation ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>{hideTextForRecitation ? 'إظهار' : 'وضع التسميع'}</span>
          </button>

          <button
            type="button"
            onClick={() => setNoteOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
              noteOpen || noteText
                ? 'border-[#b88a2d] bg-[#fdf3db] text-[#7a560f]'
                : 'border-[#d9c59a] bg-[#fdfaf2] text-[#0f2e25] hover:bg-[#f2e8d0]'
            }`}
            title="ملاحظات شخصية لهذه الصفحة"
          >
            <FileText className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">ملاحظة</span>
          </button>

          <button
            type="button"
            onClick={onToggleFocusMode}
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition ${
              focusMode
                ? 'border-[#0f2e25] bg-[#0f2e25] text-white'
                : 'border-[#d9c59a] bg-[#fdfaf2] text-[#0f2e25] hover:bg-[#f2e8d0]'
            }`}
            title="وضع التركيز (عرض المصحف والمشغل فقط)"
          >
            {focusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{focusMode ? 'إنهاء التركيز' : 'تركيز'}</span>
          </button>
        </div>
      </div>

      {/* Personal Page Notes Drawer (Feature #4) */}
      {noteOpen ? (
        <div className="rounded-2xl border border-[#d9c59a] bg-[#fffdf7] p-3.5 shadow-xs">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#0f2e25]">
              ملاحظاتك الشخصية — صفحة {pageNumber} (سورة {primarySurah.nameAr})
            </h3>
            {noteSavedFlash ? (
              <span className="text-xs font-semibold text-emerald-700">تم الحفظ محلياً ✓</span>
            ) : null}
          </div>
          <textarea
            rows={3}
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="دوّن المتشابهات، مواضع الوقف، أو ملاحظات التدبر والحفظ لهذه الصفحة..."
            className="w-full rounded-xl border border-[#d9c59a] bg-white p-2.5 text-sm text-[#17241f] focus:border-[#0f2e25] focus:outline-hidden"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setNoteOpen(false)}
              className="rounded-xl px-3 py-1.5 text-xs font-semibold text-[#5c6d66] hover:bg-[#f2e8d0]"
            >
              إغلاق
            </button>
            <button
              type="button"
              onClick={() => void handleSaveNote()}
              className="rounded-xl bg-[#0f2e25] px-4 py-1.5 text-xs font-bold text-[#f7e2a4] hover:bg-[#184437]"
            >
              حفظ الملاحظة
            </button>
          </div>
        </div>
      ) : null}

      {/* Selected Ayah Action Bar */}
      {selectedVerseObj ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#0f2e25]/25 bg-[#0f2e25] px-3.5 py-2.5 text-white shadow-sm">
          <div className="flex items-center gap-2 text-xs sm:text-sm">
            <span className="rounded-lg bg-[#b88a2d]/30 px-2 py-0.5 font-bold text-[#f6de9b]">
              {selectedVerseObj.verseKey}
            </span>
            <span className="font-semibold">
              سورة {getSurahInfo(selectedVerseObj.surahNumber).nameAr} — الآية {selectedVerseObj.ayahNumber}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onPlayAyah(selectedVerseObj.surahNumber, selectedVerseObj.ayahNumber)}
              className="inline-flex items-center gap-1 rounded-xl bg-[#d4a948] px-3 py-1.5 text-xs font-bold text-[#0f2e25] hover:bg-[#e4bc5e]"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>تشغيل الآية</span>
            </button>
            <button
              type="button"
              onClick={() => onPlayPageFrom(pageNumber, selectedVerseObj.verseKey)}
              className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span>من هنا لنهاية الصفحة</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void handleToggleBookmark(
                  selectedVerseObj.verseKey,
                  selectedVerseObj.surahNumber,
                  selectedVerseObj.ayahNumber,
                )
              }
              className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
            >
              {bookmarksMap.has(selectedVerseObj.verseKey) ? (
                <>
                  <BookmarkCheck className="h-3.5 w-3.5 text-[#f6de9b]" />
                  <span>إزالة العلامة</span>
                </>
              ) : (
                <>
                  <Bookmark className="h-3.5 w-3.5" />
                  <span>حفظ علامة</span>
                </>
              )}
            </button>
          </div>
        </div>
      ) : null}

      {/* Authentic Madani Mushaf Page Frame */}
      <div className="mushaf-page-frame relative rounded-3xl px-4 py-5 sm:px-8 sm:py-7">
        {/* Mushaf Top Metadata Header */}
        <div className="mb-4 flex items-center justify-between border-b border-[#d9c59a]/80 pb-2.5 text-xs font-semibold text-[#5b4721] sm:text-sm">
          <div className="flex items-center gap-2">
            <span>الجزء {toArabicIndicDigits(structuralMeta.juzNumber)}</span>
            <span className="text-[#c5a463]">•</span>
            <span>
              الحزب {toArabicIndicDigits(structuralMeta.hizbNumber)} ({formatQuarterLabel(structuralMeta.quarterInHizb)})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-bold text-[#0f2e25]">
              {structuralMeta.surahNumbersOnPage.map((s) => getSurahInfo(s).nameAr).join(' • ')}
            </span>
          </div>
        </div>

        {/* Page Body */}
        {loading ? (
          <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 text-[#5c6d66]">
            <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#d9c59a] border-t-[#0f2e25]" />
            <p className="text-sm font-semibold">جارٍ تحميل صفحة {pageNumber} من مصحف المدينة...</p>
          </div>
        ) : error ? (
          <div className="flex min-h-[360px] flex-col items-center justify-center gap-3 text-center">
            <p className="max-w-md text-sm font-semibold text-red-700">{error}</p>
            <button
              type="button"
              onClick={() => onChangePage(pageNumber)}
              className="rounded-xl bg-[#0f2e25] px-4 py-2 text-xs font-bold text-white"
            >
              إعادة المحاولة
            </button>
          </div>
        ) : useQcfRendering ? (
          /* Authentic 15-Line Madani Mushaf using Official King Fahd Complex QCF V2 Page Font */
          <div
            className="mx-auto max-w-[600px] select-none py-1"
            style={{
              fontFamily: `'${getQcfFontFamily(pageNumber)}', 'Amiri Quran', serif`,
              fontSize: `clamp(${(1.25 * fontScale).toFixed(2)}rem, ${(4.3 * fontScale).toFixed(2)}vw, ${(2.05 * fontScale).toFixed(2)}rem)`,
            }}
          >
            {lineGroups.map((group) => (
              <React.Fragment key={group.lineNumber}>
                {group.surahStartsBefore.map((sNum) => {
                  const sInfo = getSurahInfo(sNum);
                  return (
                    <div key={`hdr-${sNum}`} className="my-2.5 text-center font-sans">
                      <div className="surah-ornament-banner mx-auto rounded-xl px-4 py-1.5 text-base font-extrabold text-[#0f2e25] sm:text-lg">
                        سورة {sInfo.nameAr}
                      </div>
                      {sNum !== 1 && sNum !== 9 ? (
                        <div className="font-uthmani mt-1 text-lg text-[#2c3b35] sm:text-xl">
                          بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ
                        </div>
                      ) : null}
                    </div>
                  );
                })}

                <div
                  className={`mushaf-line-qcf ${
                    pageNumber <= 2 || group.items.length <= 5 ? 'mushaf-line-qcf-centered' : ''
                  }`}
                >
                  {group.items.map((item) => {
                    const isActiveVerse = activeVerseKey === item.verseKey;
                    const isActiveWord = isActiveVerse && activeWordPosition === item.word.position;
                    const isSelected = selectedVerseKey === item.verseKey;
                    const isBookmarked = bookmarksMap.has(item.verseKey);
                    const isBlurred = hideTextForRecitation && !revealedVerses.has(item.verseKey);

                    return (
                      <span
                        key={`${item.verseKey}-${item.word.id}`}
                        onClick={() => handleVerseTap(item.verseKey)}
                        className={`cursor-pointer rounded-md px-[1px] transition-colors ${
                          isActiveWord
                            ? 'bg-[#d4a948]/55 text-[#0a231b]'
                            : isActiveVerse
                              ? 'bg-[#e9d59c]/50 text-[#0f2e25]'
                              : isSelected
                                ? 'bg-[#0f2e25]/12'
                                : 'hover:bg-[#d9c59a]/25'
                        } ${isBookmarked && item.word.charTypeName === 'end' ? 'text-[#b88a2d]' : ''} ${
                          isBlurred && item.word.charTypeName !== 'end' ? 'blur-[7px] hover:blur-[3px]' : ''
                        }`}
                        title={`${item.verseKey} — اضغط للتشغيل أو العلامة`}
                      >
                        {item.word.codeV2 || item.word.textUthmani}
                      </span>
                    );
                  })}
                </div>
              </React.Fragment>
            ))}
          </div>
        ) : (
          /* Clean Unicode Uthmani Rendering (Amiri Quran) with exact verse markers */
          <div
            className="font-uthmani text-justify text-[#14201b]"
            style={{ fontSize: `${(1.55 * fontScale).toFixed(2)}rem` }}
          >
            {pageData?.verses.map((v) => {
              const isActiveVerse = activeVerseKey === v.verseKey;
              const isSelected = selectedVerseKey === v.verseKey;
              const isBookmarked = bookmarksMap.has(v.verseKey);
              const isBlurred = hideTextForRecitation && !revealedVerses.has(v.verseKey);
              const showSurahHeader = v.ayahNumber === 1;
              const sInfo = getSurahInfo(v.surahNumber);

              return (
                <React.Fragment key={v.verseKey}>
                  {showSurahHeader ? (
                    <div className="my-3 text-center font-sans">
                      <div className="surah-ornament-banner mx-auto rounded-xl px-4 py-1.5 text-base font-extrabold text-[#0f2e25]">
                        سورة {sInfo.nameAr}
                      </div>
                      {v.surahNumber !== 1 && v.surahNumber !== 9 ? (
                        <div className="font-uthmani mt-1 text-lg text-[#2c3b35]">
                          بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <span
                    onClick={() => handleVerseTap(v.verseKey)}
                    className={`cursor-pointer rounded-lg px-1 transition ${
                      isActiveVerse
                        ? 'bg-[#e9d59c]/60 text-[#0f2e25]'
                        : isSelected
                          ? 'bg-[#0f2e25]/12'
                          : 'hover:bg-[#d9c59a]/25'
                    }`}
                  >
                    <span className={isBlurred ? 'blur-[7px] transition' : ''}>{v.textUthmani}</span>
                    <span
                      className={`mx-1.5 inline-block text-[0.78em] font-semibold ${
                        isBookmarked ? 'text-[#b88a2d]' : 'text-[#0f2e25]/80'
                      }`}
                    >
                      ﴿{toArabicIndicDigits(v.ayahNumber)}﴾
                    </span>
                  </span>{' '}
                </React.Fragment>
              );
            })}
          </div>
        )}

        {/* Mushaf Bottom Page Number & Quick Actions */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#d9c59a]/80 pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onPlayPageFrom(pageNumber)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f2e25] px-3 py-1.5 text-xs font-bold text-[#f6de9b] transition hover:bg-[#19473a]"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>تلاوة الصفحة</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenQuickReview(pageNumber)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0f2e25]/25 bg-[#f2e8d0] px-3 py-1.5 text-xs font-bold text-[#0f2e25] transition hover:bg-[#e8d9b4]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>تسجيل مراجعة الورد</span>
            </button>
          </div>

          {/* Center Page Number Medallion (Feature #1) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pageNumber <= 1}
              onClick={() => onChangePage(Math.max(1, pageNumber - 1))}
              className="rounded-full border border-[#d9c59a] bg-white p-1.5 text-[#0f2e25] transition hover:bg-[#f2e8d0] disabled:opacity-35"
              title="الصفحة السابقة"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <span className="rounded-full border border-[#c8a863] bg-[#0f2e25] px-4 py-1 text-xs font-extrabold text-[#f7e2a4]">
              صفحة {toArabicIndicDigits(pageNumber)}
            </span>
            <button
              type="button"
              disabled={pageNumber >= TOTAL_PAGES}
              onClick={() => onChangePage(Math.min(TOTAL_PAGES, pageNumber + 1))}
              className="rounded-full border border-[#d9c59a] bg-white p-1.5 text-[#0f2e25] transition hover:bg-[#f2e8d0] disabled:opacity-35"
              title="الصفحة التالية"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpenVerifyPage(pageNumber)}
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-700/25 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
            title="مطابقة نص وسطور هذه الصفحة مع المصدر المرجعي"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{pageData?.verificationPassed ? 'مطابقة موثّقة ✓' : 'تحقق من المطابقة'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
