import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileText,
  Maximize2,
  Minimize2,
  Play,
  Repeat,
  Share2,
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
import { getAyahTafsirMuyassar, type TafsirEntry } from '../services/tafsirService';
import { shareOrDownloadAyahCard } from '../services/ayahCardGenerator';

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
  onPlayAyahRepeat: (surah: number, ayah: number, repeatCount: number) => void;
  onPlayPageFrom: (page: number, verseKey?: string) => void;
  onOpenQuickReview: (page: number) => void;
  onOpenVerifyPage: (page: number) => void;
  themeMode?: 'light' | 'sepia' | 'dark';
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
  onPlayAyahRepeat,
  onPlayPageFrom,
  onOpenQuickReview,
  onOpenVerifyPage,
  themeMode = 'light',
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
  const [tafsirOpen, setTafsirOpen] = useState(false);
  const [tafsirLoading, setTafsirLoading] = useState(false);
  const [tafsirEntry, setTafsirEntry] = useState<TafsirEntry | null>(null);
  const [tafsirError, setTafsirError] = useState<string | null>(null);
  const [sharingCard, setSharingCard] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [turnDir, setTurnDir] = useState<'next' | 'prev' | null>(null);
  const prevPageRef = useRef<number>(pageNumber);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);
  const lastTapAtRef = useRef(0);
  const bodyContainerRef = useRef<HTMLDivElement | null>(null);
  const [bodyBox, setBodyBox] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 2800);
  };

  useEffect(() => {
    if (pageNumber !== prevPageRef.current) {
      setTurnDir(pageNumber > prevPageRef.current ? 'next' : 'prev');
      prevPageRef.current = pageNumber;
    }
    setTafsirOpen(false);
    setTafsirEntry(null);
    setTafsirError(null);
  }, [pageNumber]);

  useEffect(() => {
    const el = bodyContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setBodyBox((prev) =>
        Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pageNumber, loading, error, fontMode, focusMode, qcfLoaded, pageData]);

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

  // Dynamically compute exact QCF V2 font size from measured available container box so all 15 lines
  // (plus diacritics & any Surah banner) fit inside ONE screen with ZERO clipping on any iPhone/Android.
  const qcfComputedFontSize = useMemo(() => {
    if (bodyBox.width <= 0 || bodyBox.height <= 0) {
      return `clamp(${(0.84 * fontScale).toFixed(2)}rem, min(${(3.95 * fontScale).toFixed(2)}vw, ${(2.05 * fontScale).toFixed(2)}dvh), ${(1.42 * fontScale).toFixed(2)}rem)`;
    }
    const lineCount = Math.max(lineGroups.length, pageNumber <= 2 ? 8 : 15);
    const surahHeaderCount = lineGroups.reduce((sum, g) => sum + g.surahStartsBefore.length, 0);
    // Reserve ~46px per surah header+basmala and ~4px vertical breathing room
    const usableHeight = Math.max(180, bodyBox.height - surahHeaderCount * 46 - 4);
    const usableWidth = Math.max(240, bodyBox.width - 6);
    // Each QCF line needs ~1.60x font-size vertical clearance for tall Arabic tashkeel/diacritics
    const maxByHeight = usableHeight / (lineCount * 1.6);
    // Standard 15-line Madani Mushaf line spans ~20.5 QCF ems horizontally
    const maxByWidth = usableWidth / (pageNumber <= 2 ? 15.5 : 20.5);
    const basePx = Math.max(11.5, Math.min(25, Math.min(maxByHeight, maxByWidth)));
    return `${(basePx * fontScale).toFixed(2)}px`;
  }, [bodyBox.width, bodyBox.height, lineGroups, pageNumber, fontScale]);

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
    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }
    const now = Date.now();
    // Double-tap anywhere on the Mushaf toggles Pure Reading Focus Mode (#10)
    if (now - lastTapAtRef.current < 280) {
      lastTapAtRef.current = 0;
      setSelectedVerseKey(null);
      onToggleFocusMode();
      return;
    }
    lastTapAtRef.current = now;

    if (hideTextForRecitation) {
      setRevealedVerses((prev) => {
        const next = new Set(prev);
        if (next.has(verseKey)) next.delete(verseKey);
        else next.add(verseKey);
        return next;
      });
    }
    setSelectedVerseKey((prev) => {
      const next = prev === verseKey ? null : verseKey;
      if (next !== prev) {
        setTafsirOpen(false);
        setTafsirEntry(null);
        setTafsirError(null);
      }
      return next;
    });
  };

  // Long-press on any Ayah immediately repeats it 3x (#7)
  const startLongPress = (surahNumber: number, ayahNumber: number, verseKey: string) => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTriggeredRef.current = false;
    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      setSelectedVerseKey(verseKey);
      onPlayAyahRepeat(surahNumber, ayahNumber, 3);
      showToast(`تكرار الآية ${ayahNumber} (3×) لتثبيت الحفظ ✓`);
    }, 550);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  // Horizontal touch swipe to turn Madani Mushaf pages (#1)
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: Date.now(),
    };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    cancelLongPress();
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    const dt = Date.now() - start.time;
    if (dt > 650 || Math.abs(dy) > 58 || Math.abs(dx) < 52) return;
    // RTL Arabic Mushaf: swipe right -> next page (+1), swipe left -> previous page (-1)
    if (dx > 52 && pageNumber < TOTAL_PAGES) {
      onChangePage(pageNumber + 1);
    } else if (dx < -52 && pageNumber > 1) {
      onChangePage(pageNumber - 1);
    }
  };

  const handleToggleTafsir = async (surah: number, ayah: number) => {
    if (tafsirOpen) {
      setTafsirOpen(false);
      return;
    }
    setTafsirOpen(true);
    setTafsirLoading(true);
    setTafsirError(null);
    try {
      const entry = await getAyahTafsirMuyassar(surah, ayah);
      setTafsirEntry(entry);
    } catch (err) {
      setTafsirError(err instanceof Error ? err.message : 'تعذر تحميل التفسير الميسّر.');
    } finally {
      setTafsirLoading(false);
    }
  };

  const handleShareAyahCard = async (surah: number, ayah: number, textUthmani: string) => {
    setSharingCard(true);
    try {
      const result = await shareOrDownloadAyahCard({
        surahNumber: surah,
        ayahNumber: ayah,
        textUthmani,
        theme: themeMode === 'sepia' ? 'sepia' : 'emerald',
      });
      showToast(result === 'shared' ? 'تم تجهيز بطاقة الآية للمشاركة ✓' : 'تم تنزيل بطاقة الآية كصورة PNG ✓');
    } catch {
      showToast('تعذر إنشاء بطاقة الصورة حالياً.');
    } finally {
      setSharingCard(false);
    }
  };

  const selectedVerseObj = useMemo(
    () => pageData?.verses.find((v) => v.verseKey === selectedVerseKey) ?? null,
    [pageData, selectedVerseKey],
  );

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-1.5">
      {/* Compact Single-Row Mushaf Toolbar (hidden in 100% Pure Reading Focus Mode #10) */}
      {!focusMode ? (
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-[#d9c59a]/70 bg-white/90 px-2.5 py-1.5 shadow-xs">
        <div className="flex items-center gap-1.5">
          {/* Surah selector */}
          <select
            aria-label="اختر السورة"
            value={structuralMeta.firstSurah}
            onChange={(e) => {
              const s = getSurahInfo(Number(e.target.value));
              onChangePage(s.startPage);
            }}
            className="rounded-lg border border-[#d9c59a] bg-[#fdfaf2] px-2 py-1 text-xs font-bold text-[#0f2e25] focus:border-[#b88a2d] focus:outline-hidden"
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
            className="hidden rounded-lg border border-[#d9c59a] bg-[#fdfaf2] px-2 py-1 text-xs font-semibold text-[#0f2e25] sm:block"
          >
            {Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).map((j) => (
              <option key={j} value={j}>
                ج {j}
              </option>
            ))}
          </select>

          {/* Direct Page Number Jump */}
          <div className="flex items-center gap-1 rounded-lg border border-[#d9c59a] bg-[#fdfaf2] px-1.5 py-0.5 text-xs">
            <span className="text-[#5c6d66]">ص</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={TOTAL_PAGES}
              value={pageNumber}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v >= 1 && v <= TOTAL_PAGES) onChangePage(v);
              }}
              aria-label="رقم الصفحة"
              className="tabular-nums w-10 bg-transparent text-center font-bold text-[#0f2e25] focus:outline-hidden"
            />
            <span className="text-[#7c8c85]">/{TOTAL_PAGES}</span>
          </div>
        </div>

        {/* Display & Tool Toggles */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleFontMode}
            title="تبديل بين رسم مصحف المدينة الأصلي (QCF V2) والنص العثماني"
            className="hidden rounded-lg border border-[#d9c59a] bg-[#fdfaf2] px-2 py-1 text-[11px] font-semibold text-[#0f2e25] hover:bg-[#f2e8d0] sm:inline-block"
          >
            {fontMode === 'qcf_v2' ? 'QCF' : 'عثماني'}
          </button>

          <div className="flex items-center rounded-lg border border-[#d9c59a] bg-[#fdfaf2]">
            <button
              type="button"
              onClick={() => onChangeFontScale(Math.max(0.8, Number((fontScale - 0.1).toFixed(2))))}
              className="px-1.5 py-0.5 text-xs font-bold text-[#0f2e25] hover:bg-[#f2e8d0]"
              title="تصغير الخط"
            >
              أ-
            </button>
            <button
              type="button"
              onClick={() => onChangeFontScale(Math.min(1.3, Number((fontScale + 0.1).toFixed(2))))}
              className="border-r border-[#d9c59a] px-1.5 py-0.5 text-xs font-bold text-[#0f2e25] hover:bg-[#f2e8d0]"
              title="تكبير الخط"
            >
              أ+
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleHideText}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
              hideTextForRecitation
                ? 'border-[#0f2e25] bg-[#0f2e25] text-[#f5df9c]'
                : 'border-[#d9c59a] bg-[#fdfaf2] text-[#0f2e25] hover:bg-[#f2e8d0]'
            }`}
            title="وضع التسميع"
          >
            {hideTextForRecitation ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{hideTextForRecitation ? 'إظهار' : 'تسميع'}</span>
          </button>

          <button
            type="button"
            onClick={() => setNoteOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
              noteOpen || noteText
                ? 'border-[#b88a2d] bg-[#fdf3db] text-[#7a560f]'
                : 'border-[#d9c59a] bg-[#fdfaf2] text-[#0f2e25] hover:bg-[#f2e8d0]'
            }`}
            title="ملاحظة الصفحة"
          >
            <FileText className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleFocusMode}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
              focusMode
                ? 'border-[#0f2e25] bg-[#0f2e25] text-white'
                : 'border-[#d9c59a] bg-[#fdfaf2] text-[#0f2e25] hover:bg-[#f2e8d0]'
            }`}
            title="وضع القراءة الصافية (أو لمس مزدوج على الصفحة)"
          >
            {focusMode ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
      ) : null}

      {/* Brief Non-Intrusive Toast (Long-Press Repeat / Share Card feedback) */}
      {toastMsg ? (
        <div className="rounded-xl bg-[#0f2e25] px-3 py-1.5 text-center text-xs font-bold text-[#f6de9b] shadow-sm">
          {toastMsg}
        </div>
      ) : null}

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

      {/* Selected Ayah Action Bar (Play • Repeat 3×/5× • Tafsir Al-Muyassar #8 • Share Card #9 • Bookmark) */}
      {selectedVerseObj ? (
        <div className="space-y-2 rounded-2xl border border-[#0f2e25]/25 bg-[#0f2e25] px-3 py-2 text-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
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
                className="inline-flex items-center gap-1 rounded-xl bg-[#d4a948] px-2.5 py-1 text-[11px] font-bold text-[#0f2e25] hover:bg-[#e4bc5e]"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>تشغيل</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onPlayAyahRepeat(selectedVerseObj.surahNumber, selectedVerseObj.ayahNumber, 3);
                  showToast(`تكرار الآية ${selectedVerseObj.ayahNumber} (3×) ✓`);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-[#f6de9b] hover:bg-white/25"
                title="تكرار الآية 3 مرات (أو بالضغط المطوّل على الآية)"
              >
                <Repeat className="h-3 w-3" />
                <span>3×</span>
              </button>
              <button
                type="button"
                onClick={() => void handleToggleTafsir(selectedVerseObj.surahNumber, selectedVerseObj.ayahNumber)}
                className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-semibold transition ${
                  tafsirOpen ? 'bg-[#d4a948] text-[#0f2e25]' : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                <BookOpen className="h-3 w-3" />
                <span>التفسير الميسّر</span>
              </button>
              <button
                type="button"
                disabled={sharingCard}
                onClick={() =>
                  void handleShareAyahCard(
                    selectedVerseObj.surahNumber,
                    selectedVerseObj.ayahNumber,
                    selectedVerseObj.textUthmani,
                  )
                }
                className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/25 disabled:opacity-50"
              >
                <Share2 className="h-3 w-3" />
                <span>{sharingCard ? 'جارٍ التجهيز...' : 'مشاركة كصورة'}</span>
              </button>
              <button
                type="button"
                onClick={() => onPlayPageFrom(pageNumber, selectedVerseObj.verseKey)}
                className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/25"
              >
                <Volume2 className="h-3 w-3" />
                <span>لنهاية الصفحة</span>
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
                className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/25"
              >
                {bookmarksMap.has(selectedVerseObj.verseKey) ? (
                  <>
                    <BookmarkCheck className="h-3 w-3 text-[#f6de9b]" />
                    <span>محفوظة</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="h-3 w-3" />
                    <span>علامة</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* On-Demand Concise Tafsir Al-Muyassar Drawer (#8) */}
          {tafsirOpen ? (
            <div className="rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-xs leading-relaxed text-emerald-50">
              {tafsirLoading ? (
                <span className="text-[#f6de9b]">جارٍ جلب التفسير الميسّر...</span>
              ) : tafsirError ? (
                <span className="text-amber-300">{tafsirError}</span>
              ) : tafsirEntry ? (
                <div>
                  <p>{tafsirEntry.text}</p>
                  <div className="mt-1 text-[10px] font-bold text-[#f6de9b]/80">{tafsirEntry.sourceNameAr}</div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Authentic Single-Screen No-Scroll Madani Mushaf Page Frame (Swipe #1 + Smooth Turn + Double-Tap Zen #10) */}
      <div
        key={`mushaf-frame-${pageNumber}`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`mushaf-page-frame relative flex min-h-0 flex-1 flex-col justify-between rounded-2xl px-3 py-1.5 sm:rounded-3xl sm:px-7 sm:py-2.5 ${
          turnDir === 'next' ? 'mushaf-turn-next' : turnDir === 'prev' ? 'mushaf-turn-prev' : ''
        }`}
      >
        {/* Mushaf Top Metadata Header */}
        <div className="mb-0.5 flex shrink-0 items-center justify-between border-b border-[#d9c59a]/70 pb-0.5 text-[11px] font-semibold text-[#5b4721] sm:mb-1 sm:pb-1 sm:text-xs">
          <div className="flex items-center gap-1.5">
            <span>الجزء {toArabicIndicDigits(structuralMeta.juzNumber)}</span>
            <span className="text-[#c5a463]">•</span>
            <span>
              الحزب {toArabicIndicDigits(structuralMeta.hizbNumber)} ({formatQuarterLabel(structuralMeta.quarterInHizb)})
            </span>
          </div>
          <span className="font-bold text-[#0f2e25]">
            {structuralMeta.surahNumbersOnPage.map((s) => getSurahInfo(s).nameAr).join(' • ')}
          </span>
        </div>

        {/* Page Body — Authentic 15-line Shimmer Skeleton (Zero CLS) + ResizeObserver Exact Fit */}
        {loading ? (
          <div className="mx-auto flex min-h-0 w-full max-w-[530px] flex-1 flex-col justify-evenly px-1 py-1" aria-label={`جارٍ تحميل صفحة ${pageNumber}`}>
            {Array.from({ length: pageNumber <= 2 ? 8 : 15 }, (_, idx) => (
              <div
                key={idx}
                className="wirdi-skeleton-line h-3.5 sm:h-4"
                style={{ width: idx % 4 === 3 ? '86%' : '100%', marginInline: 'auto' }}
              />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <p className="max-w-md text-xs font-semibold text-red-700">{error}</p>
            <button
              type="button"
              onClick={() => onChangePage(pageNumber)}
              className="rounded-xl bg-[#0f2e25] px-4 py-1.5 text-xs font-bold text-white"
            >
              إعادة المحاولة
            </button>
          </div>
        ) : useQcfRendering ? (
          <div
            ref={bodyContainerRef}
            className={`mx-auto flex min-h-0 w-full max-w-[530px] flex-1 flex-col justify-evenly px-0.5 py-0.5 select-none ${
              fontScale > 1.02 ? 'overflow-y-auto' : 'overflow-hidden'
            }`}
            style={{
              fontFamily: `'${getQcfFontFamily(pageNumber)}', 'Amiri Quran', serif`,
              fontSize: qcfComputedFontSize,
            }}
          >
            {lineGroups.map((group) => (
              <React.Fragment key={group.lineNumber}>
                {group.surahStartsBefore.map((sNum) => {
                  const sInfo = getSurahInfo(sNum);
                  return (
                    <div key={`hdr-${sNum}`} className="my-1 text-center font-sans">
                      <div className="surah-ornament-banner mx-auto rounded-lg px-3 py-0.5 text-sm font-extrabold text-[#0f2e25]">
                        سورة {sInfo.nameAr}
                      </div>
                      {sNum !== 1 && sNum !== 9 ? (
                        <div className="font-uthmani text-base leading-normal text-[#2c3b35]">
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
                        onPointerDown={() => startLongPress(item.surahNumber, item.ayahNumber, item.verseKey)}
                        onPointerUp={cancelLongPress}
                        onPointerLeave={cancelLongPress}
                        onPointerCancel={cancelLongPress}
                        className={`cursor-pointer rounded-md px-[1px] transition-colors ${
                          isActiveWord
                            ? 'mushaf-ayah-active-glow bg-[#d4a948]/55 text-[#0a231b]'
                            : isActiveVerse
                              ? 'mushaf-ayah-active-glow bg-[#e9d59c]/50 text-[#0f2e25]'
                              : isSelected
                                ? 'bg-[#0f2e25]/12'
                                : 'hover:bg-[#d9c59a]/25'
                        } ${isBookmarked && item.word.charTypeName === 'end' ? 'text-[#b88a2d]' : ''} ${
                          isBlurred && item.word.charTypeName !== 'end' ? 'blur-[7px] hover:blur-[3px]' : ''
                        }`}
                        title={`${item.verseKey} — اضغط للتفسير والمشاركة • اضغط مطوّلاً لتكرار 3×`}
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
        <div className="mt-0.5 flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-t border-[#d9c59a]/70 pt-1 sm:mt-1 sm:pt-1.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onPlayPageFrom(pageNumber)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0f2e25] px-2.5 py-1 text-[11px] font-bold text-[#f6de9b] transition hover:bg-[#19473a]"
            >
              <Play className="h-3 w-3 fill-current" />
              <span>تلاوة الصفحة</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenQuickReview(pageNumber)}
              className="hidden items-center gap-1 rounded-lg border border-[#0f2e25]/25 bg-[#f2e8d0] px-2.5 py-1 text-[11px] font-bold text-[#0f2e25] hover:bg-[#e8d9b4] sm:inline-flex"
            >
              <Sparkles className="h-3 w-3" />
              <span>مراجعة</span>
            </button>
          </div>

          {/* Center Page Number Medallion */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pageNumber <= 1}
              onClick={() => onChangePage(Math.max(1, pageNumber - 1))}
              className="rounded-full border border-[#d9c59a] bg-white p-1 text-[#0f2e25] transition hover:bg-[#f2e8d0] disabled:opacity-35"
              title="الصفحة السابقة"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <span className="rounded-full border border-[#c8a863] bg-[#0f2e25] px-3.5 py-0.5 text-xs font-extrabold text-[#f7e2a4]">
              صفحة {toArabicIndicDigits(pageNumber)}
            </span>
            <button
              type="button"
              disabled={pageNumber >= TOTAL_PAGES}
              onClick={() => onChangePage(Math.min(TOTAL_PAGES, pageNumber + 1))}
              className="rounded-full border border-[#d9c59a] bg-white p-1 text-[#0f2e25] transition hover:bg-[#f2e8d0] disabled:opacity-35"
              title="الصفحة التالية"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpenVerifyPage(pageNumber)}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-700/25 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-900 hover:bg-emerald-100"
            title="مطابقة نص وسطور هذه الصفحة مع المصدر المرجعي"
          >
            <ShieldCheck className="h-3 w-3" />
            <span>{pageData?.verificationPassed ? 'موثّقة ✓' : 'مطابقة'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
