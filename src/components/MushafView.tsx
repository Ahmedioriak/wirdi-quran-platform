import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Eye,
  EyeOff,
  ImageDown,
  Lightbulb,
  ListStart,
  Loader,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Play,
  Repeat,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { db, type BookmarkRecord, type MushafPageRecord, type MushafWord } from '../db/wirdiDb';
import {
  formatQuarterLabel,
  getPageStructuralMeta,
  getSurahInfo,
  toArabicIndicDigits,
  TOTAL_PAGES,
} from '../data/quranMeta';
import { ensureQcfPageFont, getMushafPage, getQcfFontFamily } from '../services/quranApi';
import { getAyahTafsirMuyassar, type TafsirEntry } from '../services/tafsirService';
import { khatmaService } from '../services/khatmaService';
import { audioEngine } from '../services/audioEngine';
import {
  buildRecitationTargets,
  RecitationSessionAligner,
  type AlignmentSnapshot,
} from '../services/quranRecitationMatcher';
import {
  isWebSpeechSupported,
  QuranSpeechEngine,
  type SpeechEngineMode,
  type SpeechEngineState,
} from '../services/quranSpeechEngine';
import { shareOrDownloadAyahCard } from '../services/ayahCardGenerator';
import { arabicError, surahName } from '../lib/format';
import { MushafIndexSheet } from './MushafIndexSheet';
import { SurahBanner } from './SurahBanner';
import { Button, cx, IconButton, Notice, Segmented, Sheet, SwitchRow, toast } from './ui';

type ThemeMode = 'light' | 'sepia' | 'dark';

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
  /** Incrementing signal from Home/More to open inline live voice recitation directly on this Mushaf page */
  voiceReciteTrigger?: number;
  themeMode: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onOpenSearch: () => void;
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
  voiceReciteTrigger = 0,
  themeMode,
  onChangeTheme,
  onOpenSearch,
}) => {
  const [pageData, setPageData] = useState<MushafPageRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qcfLoaded, setQcfLoaded] = useState(false);
  const [selectedVerseKey, setSelectedVerseKey] = useState<string | null>(null);
  const [revealedVerses, setRevealedVerses] = useState<Set<string>>(() => new Set());
  const [bookmarksMap, setBookmarksMap] = useState<Map<string, BookmarkRecord>>(() => new Map());
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [indexOpen, setIndexOpen] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [noteText, setNoteText] = useState('');
  const [tafsirOpen, setTafsirOpen] = useState(false);
  const [tafsirLoading, setTafsirLoading] = useState(false);
  const [tafsirEntry, setTafsirEntry] = useState<TafsirEntry | null>(null);
  const [tafsirError, setTafsirError] = useState<string | null>(null);
  const [sharingCard, setSharingCard] = useState(false);
  const [turnDir, setTurnDir] = useState<'next' | 'prev' | null>(null);
  const prevPageRef = useRef<number>(pageNumber);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);
  const lastTapAtRef = useRef(0);
  const bodyContainerRef = useRef<HTMLDivElement | null>(null);
  const [bodyBox, setBodyBox] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  // Inline Live Word-by-Word Voice Recitation right on the 15-line Madani Mushaf page!
  const [voiceReciteOpen, setVoiceReciteOpen] = useState(false);
  const [voiceEngineMode, setVoiceEngineMode] = useState<SpeechEngineMode>(() =>
    isWebSpeechSupported() ? 'instant' : 'tarteel_ai',
  );
  const [voiceState, setVoiceState] = useState<SpeechEngineState>('idle');
  const [voiceStatusMsg, setVoiceStatusMsg] = useState<string>('اقرأ أي آية من الصفحة لتظهر الكلمات معك تلقائياً.');
  const [voiceHeardText, setVoiceHeardText] = useState<string>('');
  const [voiceModelPct, setVoiceModelPct] = useState<number>(0);
  const speechEngineRef = useRef<QuranSpeechEngine | null>(null);
  const voiceAlignerRef = useRef<RecitationSessionAligner>(new RecitationSessionAligner([]));
  const [voiceAlignSnap, setVoiceAlignSnap] = useState<AlignmentSnapshot>(() => voiceAlignerRef.current.getSnapshot());
  const voiceAutoTurnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handledTriggerRef = useRef<number>(0);

  // Initialize & dispose speech engine cleanly
  useEffect(() => {
    const engine = new QuranSpeechEngine();
    speechEngineRef.current = engine;
    return () => {
      if (voiceAutoTurnTimerRef.current) clearTimeout(voiceAutoTurnTimerRef.current);
      engine.dispose();
      speechEngineRef.current = null;
    };
  }, []);

  // Build exact word-index lookup map for the current Mushaf page whenever pageData loads
  const voiceWordIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!pageData?.verses?.length) {
      voiceAlignerRef.current = new RecitationSessionAligner([]);
      return map;
    }
    const targets = buildRecitationTargets(pageData.verses);
    voiceAlignerRef.current = new RecitationSessionAligner(targets);
    for (const t of targets) {
      map.set(`${t.verseKey}:${t.positionInVerse}`, t.index);
    }
    return map;
  }, [pageData]);

  useEffect(() => {
    setVoiceAlignSnap(voiceAlignerRef.current.getSnapshot());
    setVoiceHeardText('');
  }, [voiceWordIndexMap]);

  const startVoiceMic = async (modeOverride?: SpeechEngineMode) => {
    const engine = speechEngineRef.current;
    if (!engine) return;
    const chosenMode = modeOverride ?? voiceEngineMode;
    audioEngine.pause();
    engine.setMode(chosenMode);
    await engine.start({
      onTranscript: (text, isFinal, alts) => {
        setVoiceHeardText(text);
        const snap =
          alts && alts.length > 1
            ? voiceAlignerRef.current.ingestSpokenAlternatives(alts, isFinal)
            : voiceAlignerRef.current.ingestSpokenText(text, isFinal);
        setVoiceAlignSnap(snap);
        if (snap.completed) {
          toast(`ما شاء الله! أتممت تسميع صفحة ${pageNumber} بدقة ${snap.accuracyPercent}%.`);
          if (pageNumber < TOTAL_PAGES) {
            if (voiceAutoTurnTimerRef.current) clearTimeout(voiceAutoTurnTimerRef.current);
            voiceAutoTurnTimerRef.current = setTimeout(() => {
              onChangePage(pageNumber + 1);
            }, 900);
          } else {
            engine.stop();
            setVoiceState('idle');
          }
        }
      },
      onStateChange: (st, msg) => {
        setVoiceState(st);
        if (msg) setVoiceStatusMsg(msg);
      },
      onModelProgress: (pct, msg) => {
        setVoiceModelPct(pct);
        if (msg) setVoiceStatusMsg(msg);
      },
    });
  };

  const handleToggleVoiceReciteMode = () => {
    if (voiceReciteOpen) {
      speechEngineRef.current?.stop();
      setVoiceState('idle');
      setVoiceReciteOpen(false);
      return;
    }
    setSelectedVerseKey(null);
    voiceAlignerRef.current.reset();
    setVoiceAlignSnap(voiceAlignerRef.current.getSnapshot());
    setVoiceHeardText('');
    setVoiceReciteOpen(true);
    void startVoiceMic();
  };

  // Auto-open inline Mushaf voice recitation when triggered from Home / More
  useEffect(() => {
    if (voiceReciteTrigger > 0 && voiceReciteTrigger !== handledTriggerRef.current) {
      handledTriggerRef.current = voiceReciteTrigger;
      setSelectedVerseKey(null);
      voiceAlignerRef.current.reset();
      setVoiceAlignSnap(voiceAlignerRef.current.getSnapshot());
      setVoiceHeardText('');
      setVoiceReciteOpen(true);
      void startVoiceMic();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceReciteTrigger]);

  const handleToggleVoiceMic = () => {
    const isActive = voiceState === 'listening' || voiceState === 'loading_model' || voiceState === 'processing';
    if (isActive) {
      speechEngineRef.current?.stop();
      setVoiceState('idle');
      setVoiceStatusMsg('الميكروفون متوقف مؤقتاً — اضغط «ابدأ» للمتابعة من نفس الكلمة.');
    } else {
      void startVoiceMic();
    }
  };

  const handleSwitchVoiceEngine = () => {
    const nextMode: SpeechEngineMode = voiceEngineMode === 'instant' ? 'tarteel_ai' : 'instant';
    setVoiceEngineMode(nextMode);
    speechEngineRef.current?.stop();
    setVoiceState('idle');
    toast(
      nextMode === 'tarteel_ai'
        ? 'تم التحويل إلى ذكاء ترتيل القرآني المحلي (Whisper ONNX).'
        : 'تم التحويل إلى التعرّف الفوري السريع (ar-SA).',
    );
    void startVoiceMic(nextMode);
  };

  const handleVoiceRevealHint = () => {
    setVoiceAlignSnap(voiceAlignerRef.current.revealNextHint());
  };

  const handleVoicePlayCurrentAyah = () => {
    const targets = voiceAlignerRef.current.getTargets();
    const cur = targets[voiceAlignSnap.cursor] ?? targets[0];
    if (!cur) return;
    speechEngineRef.current?.stop();
    setVoiceState('idle');
    onPlayAyah(cur.surahNumber, cur.ayahNumber);
    toast(`تلاوة مساعدة: سورة ${surahName(cur.surahNumber)} — الآية ${cur.ayahNumber}`);
  };

  const handleVoiceResetPage = () => {
    voiceAlignerRef.current.reset();
    setVoiceAlignSnap(voiceAlignerRef.current.getSnapshot());
    setVoiceHeardText('');
  };

  const handleVoiceWordTap = (wordIdx: number | undefined) => {
    if (wordIdx === undefined) return;
    if (wordIdx === voiceAlignSnap.cursor) {
      setVoiceAlignSnap(voiceAlignerRef.current.revealNextHint());
    } else {
      setVoiceAlignSnap(voiceAlignerRef.current.jumpToWord(wordIdx, false));
    }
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
  }, [pageNumber, loading, error, fontMode, focusMode, qcfLoaded, pageData, voiceReciteOpen]);

  const structuralMeta = useMemo(() => getPageStructuralMeta(pageNumber), [pageNumber]);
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
        /* Warm the neighbouring pages so turning a page does not wait on the network */
        for (const p of [pageNumber + 1, pageNumber - 1]) {
          if (p < 1 || p > TOTAL_PAGES) continue;
          void getMushafPage(p).catch(() => undefined);
          if (fontMode === 'qcf_v2') void ensureQcfPageFont(p);
        }
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error && /[\u0600-\u06FF]/.test(err.message)
            ? err.message
            : 'لم تُحمّل هذه الصفحة. تحقق من اتصالك بالإنترنت ثم أعد المحاولة.',
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadAll();
    return () => {
      cancelled = true;
    };
  }, [pageNumber, fontMode, retryToken]);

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

  /*
   * Natural width, in ems, of the page's widest line in its own font, plus a hair of space between
   * words. Measuring the real glyphs lets the Quran text fill the page instead of assuming a width.
   */
  const widestLineEm = useMemo(() => {
    const fallback = pageNumber <= 2 ? 15.5 : 20.5;
    if (!useQcfRendering || lineGroups.length === 0) return fallback;
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return fallback;
    ctx.font = `100px '${getQcfFontFamily(pageNumber)}'`;
    /* Centered pages (1 and 2) add a fixed 0.15em gap between words */
    const gap = pageNumber <= 2 ? 0.27 : 0.09;
    const widest = Math.max(
      ...lineGroups.map((g) =>
        g.items.reduce((sum, it) => sum + ctx.measureText(it.word.codeV2 || it.word.textUthmani).width / 100 + gap, 0),
      ),
    );
    return Number.isFinite(widest) && widest > 5 && widest < 40 ? widest : fallback;
  }, [useQcfRendering, lineGroups, pageNumber]);

  // Dynamically compute exact QCF V2 font size from measured available container box so all 15 lines
  // (plus diacritics & any Surah banner) fit inside ONE screen with ZERO clipping on any iPhone/Android.
  const qcfComputedFontSize = useMemo(() => {
    if (bodyBox.width <= 0 || bodyBox.height <= 0) {
      return `clamp(${(0.84 * fontScale).toFixed(2)}rem, min(${(3.95 * fontScale).toFixed(2)}vw, ${(2.05 * fontScale).toFixed(2)}dvh), ${(1.42 * fontScale).toFixed(2)}rem)`;
    }
    const lineCount = Math.max(1, pageNumber <= 2 ? 8 : lineGroups.length);
    const surahHeaderCount = lineGroups.reduce((sum, g) => sum + g.surahStartsBefore.length, 0);
    // Reserve 60px per surah banner + basmala (pages 1 and 2 already count spare lines for theirs)
    const usableHeight = Math.max(180, bodyBox.height - (pageNumber <= 2 ? 46 : 60) * surahHeaderCount - 4);
    const usableWidth = Math.max(240, bodyBox.width - 6);
    // Each line is 1.44em tall; 1.5em leaves clearance for tall diacritics
    const maxByHeight = usableHeight / (lineCount * 1.5);
    const maxByWidth = usableWidth / widestLineEm;
    const basePx = Math.max(11.5, Math.min(34, Math.min(maxByHeight, maxByWidth)));
    return `${(basePx * fontScale).toFixed(2)}px`;
  }, [bodyBox.width, bodyBox.height, lineGroups, pageNumber, fontScale, widestLineEm]);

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
    toast(trimmed ? 'حُفظت ملاحظة الصفحة.' : 'حُذفت ملاحظة الصفحة.');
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
      toast(`تتكرر الآية ${ayahNumber} ثلاث مرات.`);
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
      setTafsirError(arabicError(err, 'لم يُحمّل التفسير. تحقق من اتصالك بالإنترنت ثم أعد فتحه.'));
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
      toast(result === 'shared' ? 'بطاقة الآية جاهزة للمشاركة.' : 'نزّلت بطاقة الآية كصورة.');
    } catch {
      toast('تعذّر إنشاء صورة الآية. أعد المحاولة.');
    } finally {
      setSharingCard(false);
    }
  };

  /* Arrow keys follow the Mushaf's direction: left turns forward */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key === 'ArrowLeft' && pageNumber < TOTAL_PAGES) onChangePage(pageNumber + 1);
      else if (e.key === 'ArrowRight' && pageNumber > 1) onChangePage(pageNumber - 1);
      else if (e.key === 'Escape') setSelectedVerseKey(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pageNumber, onChangePage]);

  const selectedVerseObj = useMemo(
    () => pageData?.verses.find((v) => v.verseKey === selectedVerseKey) ?? null,
    [pageData, selectedVerseKey],
  );

  /* Keep the ayah in view: open its actions on the opposite half of the page */
  const selectedLine = selectedVerseObj?.words[0]?.lineNumber ?? 1;
  const panelOnTop = selectedLine > 8;
  const selectedBookmarked = selectedVerseObj ? bookmarksMap.has(selectedVerseObj.verseKey) : false;

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col gap-1.5">
      <h1 className="sr-only">
        المصحف، صفحة {pageNumber}، سورة {surahName(structuralMeta.firstSurah)}
      </h1>
      {!focusMode ? (
        <div className="flex h-13 shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => setIndexOpen(true)}
            aria-label={`سورة ${surahName(structuralMeta.firstSurah)}، صفحة ${pageNumber}. افتح الفهرس`}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-1 text-start hover:bg-sunken"
          >
            <span className="min-w-0">
              <span className="flex items-center gap-1.5">
                <span className="font-kufi truncate text-xl leading-tight font-semibold">
                  {surahName(structuralMeta.firstSurah)}
                </span>
                <ChevronDown className="size-4 shrink-0 text-ink-2" />
              </span>
              <span className="tabular block truncate text-xs text-ink-2">
                الحزب {structuralMeta.hizbNumber}، {formatQuarterLabel(structuralMeta.quarterInHizb)}
              </span>
            </span>
          </button>
          <IconButton
            label={voiceReciteOpen ? 'إيقاف التسميع الصوتي في المصحف' : 'التسميع الصوتي كلمة بكلمة في المصحف'}
            active={voiceReciteOpen}
            onClick={handleToggleVoiceReciteMode}
          >
            <Mic className={cx('size-5', voiceReciteOpen ? 'text-accent-ink animate-pulse' : 'text-primary')} />
          </IconButton>
          <IconButton
            label={hideTextForRecitation ? 'أظهر النص' : 'أخفِ النص للتسميع'}
            active={hideTextForRecitation}
            onClick={onToggleHideText}
          >
            {hideTextForRecitation ? <Eye className="size-5" /> : <EyeOff className="size-5" />}
          </IconButton>
          <IconButton label="ابحث في القرآن" onClick={onOpenSearch}>
            <Search className="size-5" />
          </IconButton>
          <IconButton label="خيارات الصفحة" onClick={() => setOptionsOpen(true)}>
            <SlidersHorizontal className="size-5" />
          </IconButton>
          <IconButton label="قراءة بملء الشاشة" onClick={onToggleFocusMode}>
            <Maximize2 className="size-5" />
          </IconButton>
        </div>
      ) : null}

      {/* Inline Voice Recitation Control Strip — right inside the Mushaf page, NO separate page! */}
      {voiceReciteOpen ? (
        <div
          role="region"
          aria-label="التسميع الصوتي المباشر في المصحف"
          className="on-ground mb-1 shrink-0 rounded-2xl bg-ground px-3 py-2 text-on-ground shadow-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleVoiceMic}
                className={cx(
                  'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors',
                  voiceState === 'listening'
                    ? 'bg-accent text-on-accent'
                    : voiceState === 'loading_model' || voiceState === 'processing'
                      ? 'bg-white/20 text-on-ground'
                      : 'bg-white/15 text-on-ground hover:bg-white/25',
                )}
              >
                {voiceState === 'loading_model' ? (
                  <Loader className="size-3.5 animate-spin" />
                ) : voiceState === 'listening' ? (
                  <Mic className="size-3.5 animate-pulse" />
                ) : (
                  <MicOff className="size-3.5" />
                )}
                <span>
                  {voiceState === 'listening'
                    ? 'يستمع…'
                    : voiceState === 'loading_model'
                      ? `تحميل ${voiceModelPct}%`
                      : voiceState === 'processing'
                        ? 'تحليل…'
                        : 'ابدأ الميكروفون'}
                </span>
              </button>

              <span className="tabular text-[11px] text-on-ground-2">
                {voiceAlignSnap.correctCount + voiceAlignSnap.hintedCount}/{voiceAlignSnap.totalWords}
                {voiceAlignSnap.hasAnchored && voiceAlignSnap.activeVerseKey
                  ? ` • آية ${voiceAlignSnap.activeVerseKey.split(':')[1]}`
                  : ''}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleVoiceRevealHint}
                disabled={voiceAlignSnap.completed}
                aria-label="تلميح الكلمة التالية"
                className="inline-flex h-8 items-center gap-1 rounded-full bg-white/12 px-2.5 text-[11px] font-medium text-on-ground hover:bg-white/20 disabled:opacity-40"
              >
                <Lightbulb className="size-3.5 text-accent" />
                تلميح
              </button>
              <button
                type="button"
                onClick={handleVoicePlayCurrentAyah}
                aria-label="اسمع الآية الحالية"
                className="inline-flex h-8 items-center gap-1 rounded-full bg-white/12 px-2.5 text-[11px] font-medium text-on-ground hover:bg-white/20"
              >
                <Volume2 className="size-3.5" />
                اسمع
              </button>
              <button
                type="button"
                onClick={handleSwitchVoiceEngine}
                aria-label="تبديل محرك التعرف الصوتي"
                className="inline-flex h-8 items-center gap-1 rounded-full bg-white/12 px-2 text-[11px] font-medium text-accent hover:bg-white/20"
              >
                {voiceEngineMode === 'tarteel_ai' ? <Cpu className="size-3.5" /> : <Zap className="size-3.5" />}
                <span>{voiceEngineMode === 'tarteel_ai' ? 'AI ترتيل' : 'فوري'}</span>
              </button>
              <button
                type="button"
                onClick={handleVoiceResetPage}
                aria-label="إعادة إخفاء الصفحة"
                className="flex size-8 items-center justify-center rounded-full bg-white/10 text-on-ground-2 hover:bg-white/20 hover:text-on-ground"
              >
                <RotateCcw className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={handleToggleVoiceReciteMode}
                aria-label="إغلاق التسميع الصوتي"
                className="flex size-8 items-center justify-center rounded-full bg-white/10 text-on-ground-2 hover:bg-white/20 hover:text-on-ground"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          <p
            className={cx(
              'mt-1 truncate text-[11px]',
              voiceState === 'error' ? 'font-medium text-accent' : 'text-on-ground-2',
            )}
          >
            {voiceState === 'error'
              ? voiceStatusMsg
              : voiceHeardText
                ? `سُمع: «${voiceHeardText}»`
                : voiceStatusMsg}
          </p>
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          key={`mushaf-frame-${pageNumber}`}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className={cx(
            'mushaf-page-frame relative flex min-h-0 flex-1 flex-col justify-between rounded-xl px-3 py-1.5 sm:px-7 sm:py-3',
            turnDir === 'next' && 'mushaf-turn-next',
            turnDir === 'prev' && 'mushaf-turn-prev',
          )}
        >
          {/* As printed: juz on one side, surah on the other */}
          <div className="flex h-7 shrink-0 items-center justify-between gap-2 px-1 text-[13px]">
            <span className="truncate">
              {structuralMeta.surahNumbersOnPage.map((n) => `سورة ${surahName(n)}`).join('، ')}
            </span>
            {focusMode ? (
              <button
                type="button"
                onClick={onToggleFocusMode}
                className="relative inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-xs font-medium text-primary-ink after:absolute after:-inset-2.5"
              >
                <Minimize2 className="size-3.5" />
                إنهاء ملء الشاشة
              </button>
            ) : null}
            <span className="shrink-0">الجزء {toArabicIndicDigits(structuralMeta.juzNumber)}</span>
          </div>

          {loading ? (
            <div
              role="status"
              aria-label={`جارٍ تحميل صفحة ${pageNumber}`}
              className="mx-auto flex min-h-0 w-full max-w-[530px] flex-1 flex-col justify-evenly px-1 py-1"
            >
              {Array.from({ length: pageNumber <= 2 ? 8 : 15 }, (_, idx) => (
                <div
                  key={idx}
                  className="skeleton h-3 sm:h-3.5"
                  style={{ width: pageNumber <= 2 ? `${58 + (idx % 3) * 9}%` : '100%', marginInline: 'auto' }}
                />
              ))}
            </div>
          ) : error ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
              <WifiOff className="size-8 text-primary" aria-hidden="true" />
              <p className="max-w-xs text-sm leading-relaxed">{error}</p>
              <Button onClick={() => setRetryToken((n) => n + 1)}>أعد المحاولة</Button>
            </div>
          ) : useQcfRendering ? (
            <div
              ref={bodyContainerRef}
              className={cx(
                'mx-auto flex min-h-0 w-full max-w-[530px] flex-1 flex-col justify-evenly px-0.5 py-0.5 select-none',
                fontScale > 1.02 ? 'overflow-y-auto' : 'overflow-hidden',
              )}
              style={{
                fontFamily: `'${getQcfFontFamily(pageNumber)}', 'Amiri Quran', serif`,
                fontSize: qcfComputedFontSize,
              }}
            >
              {lineGroups.map((group) => (
                <React.Fragment key={group.lineNumber}>
                  {group.surahStartsBefore.map((sNum) => (
                    <div key={`hdr-${sNum}`} className="my-0.5 text-center">
                      <SurahBanner name={surahName(sNum)} />
                      {sNum !== 1 && sNum !== 9 ? (
                        <div className="font-uthmani text-base leading-normal!">بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ</div>
                      ) : null}
                    </div>
                  ))}

                  <div
                    className={cx(
                      'mushaf-line-qcf',
                      (pageNumber <= 2 || group.items.length <= 5) && 'mushaf-line-qcf-centered',
                    )}
                    /* When height is the limit, keep natural word spacing instead of stretching the line */
                    style={{ maxWidth: `${(widestLineEm * 1.1).toFixed(2)}em` }}
                  >
                    {group.items.map((item) => {
                      const isActiveVerse = activeVerseKey === item.verseKey;
                      const isActiveWord = isActiveVerse && activeWordPosition === item.word.position;
                      const isSelected = selectedVerseKey === item.verseKey;
                      const isEnd = item.word.charTypeName === 'end';
                      const isBlurred = !voiceReciteOpen && hideTextForRecitation && !revealedVerses.has(item.verseKey);

                      const vWordIdx = voiceReciteOpen && !isEnd
                        ? voiceWordIndexMap.get(`${item.verseKey}:${item.word.position}`)
                        : undefined;
                      const vStatus = vWordIdx !== undefined ? voiceAlignSnap.statuses[vWordIdx] : undefined;
                      const isVoiceHidden = voiceReciteOpen && !isEnd && (vStatus === 'hidden' || vStatus === 'current');
                      const isVoiceCurrent = voiceReciteOpen && !isEnd && vStatus === 'current' && voiceAlignSnap.hasAnchored;
                      const isVoiceJustMatched =
                        voiceReciteOpen && !isEnd && vWordIdx !== undefined && vWordIdx === voiceAlignSnap.lastMatchedWordIndex;
                      const isVoiceMissed = voiceReciteOpen && !isEnd && vStatus === 'missed';

                      return (
                        <span
                          key={`${item.verseKey}-${item.word.id}`}
                          data-state={
                            isVoiceJustMatched || isActiveWord
                              ? 'word'
                              : isActiveVerse
                                ? 'verse'
                                : isSelected
                                  ? 'selected'
                                  : undefined
                          }
                          onClick={() => {
                            if (voiceReciteOpen) {
                              handleVoiceWordTap(vWordIdx);
                            } else {
                              handleVerseTap(item.verseKey);
                            }
                          }}
                          onPointerDown={() => {
                            if (!voiceReciteOpen) startLongPress(item.surahNumber, item.ayahNumber, item.verseKey);
                          }}
                          onPointerUp={cancelLongPress}
                          onPointerLeave={cancelLongPress}
                          onPointerCancel={cancelLongPress}
                          /* One keyboard stop per ayah, on its marker */
                          {...(isEnd
                            ? {
                                role: 'button',
                                tabIndex: 0,
                                'aria-label': `خيارات الآية ${item.ayahNumber} من سورة ${surahName(item.surahNumber)}`,
                                onKeyDown: (e: React.KeyboardEvent) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    if (!voiceReciteOpen) handleVerseTap(item.verseKey);
                                  }
                                },
                              }
                            : {})}
                          className={cx(
                            'ayah-word transition-all duration-200',
                            isEnd && bookmarksMap.has(item.verseKey) && 'text-accent-ink',
                            isEnd && voiceReciteOpen && 'opacity-50',
                            isBlurred && !isEnd && 'blur-[7px]',
                            isVoiceHidden && 'rounded-md bg-(--paper-line)/40',
                            isVoiceCurrent && 'border-b-2 border-accent bg-accent-soft/50',
                            isVoiceMissed && 'text-accent-ink underline decoration-accent decoration-wavy underline-offset-4',
                          )}
                        >
                          <span className={cx(isVoiceHidden && 'opacity-0')}>
                            {item.word.codeV2 || item.word.textUthmani}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                </React.Fragment>
              ))}
            </div>
          ) : (
            <div
              className="font-uthmani min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 text-justify"
              style={{ fontSize: `${(1.55 * fontScale).toFixed(2)}rem` }}
            >
              {pageData?.verses.map((v) => {
                const isActiveVerse = activeVerseKey === v.verseKey;
                const isSelected = selectedVerseKey === v.verseKey;
                const isBlurred = hideTextForRecitation && !revealedVerses.has(v.verseKey);

                return (
                  <React.Fragment key={v.verseKey}>
                    {v.ayahNumber === 1 ? (
                      <div className="my-3 text-center">
                        <SurahBanner name={surahName(v.surahNumber)} />
                        {v.surahNumber !== 1 && v.surahNumber !== 9 ? (
                          <div className="mt-1 text-lg">بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ</div>
                        ) : null}
                      </div>
                    ) : null}
                    <span
                      role="button"
                      tabIndex={0}
                      data-state={isActiveVerse ? 'verse' : isSelected ? 'selected' : undefined}
                      onClick={() => {
                        if (!voiceReciteOpen) handleVerseTap(v.verseKey);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !voiceReciteOpen) handleVerseTap(v.verseKey);
                      }}
                      className="ayah-word"
                    >
                      {voiceReciteOpen && v.words.length > 0 ? (
                        v.words
                          .filter((w) => w.charTypeName !== 'end')
                          .map((w) => {
                            const wIdx = voiceWordIndexMap.get(`${v.verseKey}:${w.position}`);
                            const st = wIdx !== undefined ? voiceAlignSnap.statuses[wIdx] : undefined;
                            const hidden = st === 'hidden' || st === 'current';
                            const cur = st === 'current' && voiceAlignSnap.hasAnchored;
                            const missed = st === 'missed';
                            return (
                              <span
                                key={`${v.verseKey}-${w.id}`}
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  handleVoiceWordTap(wIdx);
                                }}
                                className={cx(
                                  'mx-0.5 inline-block rounded-md px-0.5 transition-all duration-200',
                                  hidden && 'bg-(--paper-line)/40',
                                  cur && 'border-b-2 border-accent bg-accent-soft/50',
                                  missed && 'text-accent-ink underline decoration-accent decoration-wavy',
                                )}
                              >
                                <span className={cx(hidden && 'opacity-0')}>{w.textUthmani}</span>
                              </span>
                            );
                          })
                      ) : (
                        <span className={isBlurred ? 'blur-[7px]' : ''}>{v.textUthmani}</span>
                      )}
                      <span
                        className={cx(
                          'mx-1.5 inline-block text-[0.78em]',
                          bookmarksMap.has(v.verseKey) ? 'text-accent-ink' : 'text-primary-ink',
                          voiceReciteOpen && 'opacity-50',
                        )}
                      >
                        ﴿{toArabicIndicDigits(v.ayahNumber)}﴾
                      </span>
                    </span>{' '}
                  </React.Fragment>
                );
              })}
            </div>
          )}

          <div className="flex h-8 shrink-0 items-center justify-center gap-3">
            <button
              type="button"
              disabled={pageNumber <= 1}
              onClick={() => onChangePage(pageNumber - 1)}
              aria-label="الصفحة السابقة"
              className="relative flex size-8 items-center justify-center rounded-full text-ink-2 after:absolute after:-inset-1.5 hover:bg-primary-soft hover:text-primary-ink disabled:opacity-30"
            >
              <ChevronRight className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => setIndexOpen(true)}
              aria-label={`صفحة ${pageNumber}، انتقل إلى صفحة أخرى`}
              className="relative min-w-14 rounded-full border border-(--paper-line-2) px-3 py-0.5 text-[15px] font-medium after:absolute after:-inset-2 hover:border-primary"
            >
              {toArabicIndicDigits(pageNumber)}
            </button>
            <button
              type="button"
              disabled={pageNumber >= TOTAL_PAGES}
              onClick={() => onChangePage(pageNumber + 1)}
              aria-label="الصفحة التالية"
              className="relative flex size-8 items-center justify-center rounded-full text-ink-2 after:absolute after:-inset-1.5 hover:bg-primary-soft hover:text-primary-ink disabled:opacity-30"
            >
              <ChevronLeft className="size-5" />
            </button>
          </div>
        </div>

        {/* Ayah actions float over the page, so the text never reflows under the finger */}
        {selectedVerseObj ? (
          <div
            role="region"
            aria-label={`خيارات الآية ${selectedVerseObj.ayahNumber}`}
            className={cx(
              'on-ground rise-in absolute inset-x-1.5 z-10 flex max-h-[55%] flex-col rounded-2xl bg-ground text-on-ground shadow-float sm:inset-x-6',
              panelOnTop ? 'top-1.5' : 'bottom-1.5',
            )}
          >
            <div className="flex shrink-0 items-center justify-between ps-4 pe-1 pt-1">
              <span className="text-sm font-semibold">
                سورة {surahName(selectedVerseObj.surahNumber)}، الآية {selectedVerseObj.ayahNumber}
              </span>
              <IconButton
                label="أغلق خيارات الآية"
                className="text-white! hover:bg-white/12!"
                onClick={() => setSelectedVerseKey(null)}
              >
                <X className="size-5" />
              </IconButton>
            </div>
            <div className="grid shrink-0 grid-cols-7 gap-0.5 px-1.5 pb-2.5">
              {[
                {
                  label: 'اسمعها',
                  icon: <Play className="size-5 fill-current" />,
                  onClick: () => onPlayAyah(selectedVerseObj.surahNumber, selectedVerseObj.ayahNumber),
                },
                {
                  label: 'أكمل منها',
                  icon: <ListStart className="size-5" />,
                  onClick: () => onPlayPageFrom(pageNumber, selectedVerseObj.verseKey),
                },
                {
                  label: 'للختمة',
                  icon: <BookMarked className="size-5 text-accent" />,
                  onClick: () => {
                    khatmaService.savePosition(selectedVerseObj.surahNumber, selectedVerseObj.ayahNumber);
                    toast(`حُفظ موضع الختمة عند ${surahName(selectedVerseObj.surahNumber)} — الآية ${selectedVerseObj.ayahNumber}.`);
                  },
                },
                {
                  label: 'كرّر 3',
                  icon: <Repeat className="size-5" />,
                  onClick: () => {
                    onPlayAyahRepeat(selectedVerseObj.surahNumber, selectedVerseObj.ayahNumber, 3);
                    toast(`تتكرر الآية ${selectedVerseObj.ayahNumber} ثلاث مرات.`);
                  },
                },
                {
                  label: 'التفسير',
                  icon: <BookOpen className="size-5" />,
                  active: tafsirOpen,
                  onClick: () => void handleToggleTafsir(selectedVerseObj.surahNumber, selectedVerseObj.ayahNumber),
                },
                {
                  label: selectedBookmarked ? 'محفوظة' : 'علامة',
                  icon: selectedBookmarked ? (
                    <BookmarkCheck className="size-5 text-accent" />
                  ) : (
                    <Bookmark className="size-5" />
                  ),
                  onClick: () =>
                    void handleToggleBookmark(
                      selectedVerseObj.verseKey,
                      selectedVerseObj.surahNumber,
                      selectedVerseObj.ayahNumber,
                    ),
                },
                {
                  label: sharingCard ? 'لحظة…' : 'صورة',
                  icon: <ImageDown className="size-5" />,
                  disabled: sharingCard,
                  onClick: () =>
                    void handleShareAyahCard(
                      selectedVerseObj.surahNumber,
                      selectedVerseObj.ayahNumber,
                      selectedVerseObj.textUthmani,
                    ),
                },
              ].map((a) => (
                <button
                  key={a.label}
                  type="button"
                  disabled={a.disabled}
                  aria-pressed={a.active}
                  onClick={a.onClick}
                  className={cx(
                    'flex h-14 flex-col items-center justify-center gap-1 rounded-xl text-xs disabled:opacity-50',
                    a.active ? 'bg-white/18' : 'hover:bg-white/12',
                  )}
                >
                  {a.icon}
                  {a.label}
                </button>
              ))}
            </div>

            {tafsirOpen ? (
              <div
                className="min-h-0 overflow-y-auto overscroll-contain border-t border-white/12 px-4 py-3 text-sm leading-loose"
                aria-live="polite"
              >
                {tafsirLoading ? (
                  <span className="text-on-ground-2">جارٍ تحميل التفسير…</span>
                ) : tafsirError ? (
                  <span className="text-accent">{tafsirError}</span>
                ) : tafsirEntry ? (
                  <>
                    <p>{tafsirEntry.text}</p>
                    <p className="mt-2 text-xs text-on-ground-2">{tafsirEntry.sourceNameAr}</p>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <MushafIndexSheet
        open={indexOpen}
        onClose={() => setIndexOpen(false)}
        currentPage={pageNumber}
        currentSurah={structuralMeta.firstSurah}
        currentJuz={structuralMeta.juzNumber}
        onSelectPage={(p) => {
          setIndexOpen(false);
          onChangePage(p);
        }}
      />

      <Sheet open={optionsOpen} onClose={() => setOptionsOpen(false)} title={`خيارات صفحة ${pageNumber}`}>
        <div className="space-y-5">
          <div>
            <h3 className="mb-2 text-sm font-medium">لون الصفحة</h3>
            <Segmented
              label="لون الصفحة"
              value={themeMode}
              onChange={onChangeTheme}
              options={[
                { value: 'light', label: 'نهاري' },
                { value: 'sepia', label: 'ورقي' },
                { value: 'dark', label: 'ليلي' },
              ]}
            />
          </div>
          <div>
            <h3 className="mb-2 text-sm font-medium">الخط</h3>
            <Segmented
              label="الخط"
              value={fontMode}
              onChange={(v) => {
                if (v !== fontMode) onToggleFontMode();
              }}
              options={[
                { value: 'qcf_v2', label: 'مصحف المدينة' },
                { value: 'uthmani_unicode', label: 'نص عثماني' },
              ]}
            />
          </div>
          <div>
            <div className="mb-2 flex items-center justify-between text-sm">
              <h3 className="font-medium">حجم الخط</h3>
              <span className="tabular text-ink-2">{Math.round(fontScale * 100)}%</span>
            </div>
            <div className="card flex items-center gap-3 px-4 py-2">
              <span aria-hidden="true" className="text-sm">
                أ
              </span>
              <input
                type="range"
                min={0.8}
                max={1.3}
                step={0.1}
                value={fontScale}
                onChange={(e) => onChangeFontScale(Number(Number(e.target.value).toFixed(2)))}
                aria-label="حجم الخط"
                className="h-8 flex-1 accent-primary"
              />
              <span aria-hidden="true" className="text-2xl">
                أ
              </span>
            </div>
          </div>
          <div className="card divide-y divide-line">
            <SwitchRow
              title="وضع التسميع"
              hint="يخفي الآيات، والمس الآية لتظهر"
              checked={hideTextForRecitation}
              onChange={onToggleHideText}
            />
          </div>

          <div>
            <label htmlFor="page-note" className="mb-2 block text-sm font-medium">
              ملاحظتك على الصفحة
            </label>
            <textarea
              id="page-note"
              rows={3}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="متشابهات، مواضع وقف، أو تدبر…"
              className="field w-full py-2.5 leading-relaxed"
            />
            <Button variant="tonal" size="sm" className="mt-2" onClick={() => void handleSaveNote()}>
              احفظ الملاحظة
            </Button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <Button
              variant="outline"
              icon={<Sparkles className="size-4" />}
              onClick={() => {
                setOptionsOpen(false);
                onOpenQuickReview(pageNumber);
              }}
            >
              سجّل مراجعة للصفحة
            </Button>
            <Button
              variant="outline"
              icon={<ShieldCheck className="size-4" />}
              onClick={() => {
                setOptionsOpen(false);
                onOpenVerifyPage(pageNumber);
              }}
            >
              طابق نص الصفحة
            </Button>
          </div>
          {pageData?.verificationPassed ? <Notice>نص هذه الصفحة مطابق للمصدر المرجعي.</Notice> : null}
          <p className="text-xs leading-relaxed text-ink-2">
            المس الآية لخياراتها، واضغط عليها مطولاً لتتكرر ثلاث مرات. اسحب يميناً للصفحة التالية، والمس مرتين لملء الشاشة.
          </p>
        </div>
      </Sheet>
    </div>
  );
};
