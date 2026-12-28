import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Lightbulb,
  Loader,
  Mic,
  MicOff,
  RotateCcw,
  Sparkles,
  Volume2,
  Zap,
} from 'lucide-react';
import {
  ALL_SURAHS,
  getPageForAyah,
  getSurahInfo,
  toArabicIndicDigits,
  TOTAL_PAGES,
} from '../data/quranMeta';
import type { MushafVerse } from '../db/wirdiDb';
import { audioEngine } from '../services/audioEngine';
import { buildContinuousSchedule, getAllPlanData } from '../services/continuousPlan';
import { getMushafPage } from '../services/quranApi';
import {
  buildRecitationTargets,
  RecitationSessionAligner,
  type AlignmentSnapshot,
  type TargetRecitationWord,
} from '../services/quranRecitationMatcher';
import {
  isWebSpeechSupported,
  QuranSpeechEngine,
  type SpeechEngineMode,
  type SpeechEngineState,
} from '../services/quranSpeechEngine';
import type { TarteelModelPreset } from '../workers/quranAsr.worker';
import { surahName } from '../lib/format';
import { Button, cx, Notice, NumberField, Progress, Section, Segmented, toast } from './ui';

interface SmartRecitationPanelProps {
  currentMushafPage: number;
  initialSource?: 'page' | 'surah';
  onOpenMushafPage: (page: number) => void;
}

type PassageSource = 'page' | 'surah' | 'wird';
type RevealDisplayMode = 'hide_until_spoken' | 'follow_along';

const ENGINE_OPTIONS: Array<{ value: SpeechEngineMode; label: string }> = [
  { value: 'instant', label: 'التعرّف الفوري' },
  { value: 'tarteel_ai', label: 'ذكاء ترتيل (AI)' },
];

const MODEL_PRESET_OPTIONS: Array<{ value: TarteelModelPreset; label: string }> = [
  { value: 'tiny_quran', label: 'سريع (41 م.ب)' },
  { value: 'base_quran', label: 'دقيق جداً (102 م.ب)' },
];

const DISPLAY_MODE_OPTIONS: Array<{ value: RevealDisplayMode; label: string }> = [
  { value: 'hide_until_spoken', label: 'تسميع (يظهر كلمة بكلمة)' },
  { value: 'follow_along', label: 'قراءة ومتابعة' },
];

export const SmartRecitationPanel: React.FC<SmartRecitationPanelProps> = ({
  currentMushafPage,
  initialSource = 'page',
  onOpenMushafPage,
}) => {
  const [source, setSource] = useState<PassageSource>(initialSource);
  const [pageNumber, setPageNumber] = useState<number>(Math.max(1, Math.min(TOTAL_PAGES, currentMushafPage || 1)));
  const [selectedSurah, setSelectedSurah] = useState<number>(1);
  const [fromAyah, setFromAyah] = useState<number>(1);
  const [toAyah, setToAyah] = useState<number>(7);
  const [displayMode, setDisplayMode] = useState<RevealDisplayMode>('hide_until_spoken');

  const [verses, setVerses] = useState<MushafVerse[]>([]);
  const [loadingVerses, setLoadingVerses] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [passageTitle, setPassageTitle] = useState<string>(`صفحة ${currentMushafPage}`);

  // Speech engine state
  const speechRef = useRef<QuranSpeechEngine | null>(null);
  const alignerRef = useRef<RecitationSessionAligner>(new RecitationSessionAligner([]));

  const [engineMode, setEngineMode] = useState<SpeechEngineMode>(() =>
    isWebSpeechSupported() ? 'instant' : 'tarteel_ai',
  );
  const [modelPreset, setModelPreset] = useState<TarteelModelPreset>('tiny_quran');
  const [speechState, setSpeechState] = useState<SpeechEngineState>('idle');
  const [statusMessage, setStatusMessage] = useState<string>('اضغط «ابدأ التسميع بالصوت» واقرأ لتظهر الكلمات معك مباشرة.');
  const [modelProgress, setModelProgress] = useState<number>(0);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [lastHeardText, setLastHeardText] = useState<string>('');
  const [alignSnap, setAlignSnap] = useState<AlignmentSnapshot>(() => alignerRef.current.getSnapshot());

  const surahInfo = useMemo(() => getSurahInfo(selectedSurah), [selectedSurah]);

  // Initialize & clean up speech engine on unmount
  useEffect(() => {
    const engine = new QuranSpeechEngine();
    speechRef.current = engine;
    return () => {
      engine.dispose();
      speechRef.current = null;
    };
  }, []);

  // Load target verses whenever passage selection changes
  useEffect(() => {
    let cancelled = false;

    async function loadPassage() {
      speechRef.current?.stop();
      setSpeechState('idle');
      setLoadingVerses(true);
      setLoadError(null);
      setLastHeardText('');

      try {
        let loadedVerses: MushafVerse[] = [];
        let title = '';

        if (source === 'page') {
          const p = await getMushafPage(pageNumber);
          loadedVerses = p.verses;
          const firstSurah = loadedVerses[0]?.surahNumber ?? 1;
          title = `صفحة ${pageNumber} • سورة ${surahName(firstSurah)}`;
        } else if (source === 'surah') {
          const sInfo = getSurahInfo(selectedSurah);
          const safeFrom = Math.max(1, Math.min(sInfo.ayahCount, Math.trunc(fromAyah || 1)));
          const safeTo = Math.max(safeFrom, Math.min(sInfo.ayahCount, Math.trunc(toAyah || safeFrom)));
          const startPg = getPageForAyah(sInfo.number, safeFrom);
          const endPg = getPageForAyah(sInfo.number, safeTo);
          const collected: MushafVerse[] = [];
          for (let pg = startPg; pg <= endPg; pg++) {
            const p = await getMushafPage(pg);
            for (const v of p.verses) {
              if (v.surahNumber === sInfo.number && v.ayahNumber >= safeFrom && v.ayahNumber <= safeTo) {
                collected.push(v);
              }
            }
          }
          loadedVerses = collected;
          title = `سورة ${sInfo.nameAr} (الآيات ${safeFrom}–${safeTo})`;
        } else {
          const planData = await getAllPlanData();
          const sched = buildContinuousSchedule({
            plan: planData.plan,
            cards: planData.cards,
            logs: planData.logs,
            liveSessionListenSec: 0,
          });
          const seg = sched.todaySegment;
          const p = await getMushafPage(seg.startPage);
          loadedVerses = p.verses;
          title = `ورد اليوم (${seg.shortCodeAr}) — صفحة ${seg.startPage}`;
        }

        if (cancelled) return;
        setVerses(loadedVerses);
        setPassageTitle(title);

        const targets = buildRecitationTargets(loadedVerses);
        const aligner = new RecitationSessionAligner(targets);
        alignerRef.current = aligner;
        setAlignSnap(aligner.getSnapshot());
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'تعذر تحميل الآيات حالياً.');
        }
      } finally {
        if (!cancelled) setLoadingVerses(false);
      }
    }

    void loadPassage();
    return () => {
      cancelled = true;
    };
  }, [source, pageNumber, selectedSurah, fromAyah, toAyah]);

  // Group target words by verseKey for authentic Mushaf display
  const groupedVerses = useMemo(() => {
    const targets = alignerRef.current.getTargets();
    const map = new Map<
      string,
      { verseKey: string; surahNumber: number; ayahNumber: number; pageNumber: number; words: TargetRecitationWord[] }
    >();
    for (const w of targets) {
      let g = map.get(w.verseKey);
      if (!g) {
        g = {
          verseKey: w.verseKey,
          surahNumber: w.surahNumber,
          ayahNumber: w.ayahNumber,
          pageNumber: w.pageNumber,
          words: [],
        };
        map.set(w.verseKey, g);
      }
      g.words.push(w);
    }
    return Array.from(map.values());
  }, [verses]);

  const currentTargetWord = useMemo(() => {
    const targets = alignerRef.current.getTargets();
    return targets[alignSnap.cursor] ?? null;
  }, [alignSnap.cursor, verses]);

  const makeCallbacks = () => ({
    onTranscript: (text: string, isFinal: boolean) => {
      setLastHeardText(text);
      const next = alignerRef.current.ingestSpokenText(text, isFinal);
      setAlignSnap(next);
      if (next.completed) {
        speechRef.current?.stop();
        setSpeechState('idle');
        toast(`ما شاء الله! أتممت التسميع بدقة ${next.accuracyPercent}%.`);
      }
    },
    onStateChange: (st: SpeechEngineState, msg?: string) => {
      setSpeechState(st);
      if (msg) setStatusMessage(msg);
    },
    onModelProgress: (pct: number, msg?: string) => {
      setModelProgress(pct);
      if (msg) setStatusMessage(msg);
    },
    onAudioLevel: (lvl: number) => {
      setAudioLevel(lvl);
    },
  });

  const handleToggleListening = async () => {
    const engine = speechRef.current;
    if (!engine) return;

    if (speechState === 'listening' || speechState === 'loading_model' || speechState === 'processing') {
      engine.stop();
      setSpeechState('idle');
      setStatusMessage('تم إيقاف الميكروفون مؤقتاً — يمكنك الاستكمال من نفس الكلمة في أي وقت.');
      return;
    }

    // Pause Quran audio player so mic only hears the user's voice
    audioEngine.pause();
    engine.setMode(engineMode);
    engine.setModelPreset(modelPreset);
    await engine.start(makeCallbacks());
  };

  const handleSwitchEngine = (nextMode: SpeechEngineMode) => {
    setEngineMode(nextMode);
    const engine = speechRef.current;
    if (!engine) return;
    if (engine.isRunning()) {
      engine.stop();
      setSpeechState('idle');
    }
    engine.setMode(nextMode);
    if (nextMode === 'tarteel_ai') {
      setStatusMessage('محرك ذكاء ترتيل القرآني (ONNX محلي): يُحمّل مرة واحدة ويعمل بدقة قرآنية عالية حتى دون إنترنت.');
    } else {
      setStatusMessage('محرك التعرّف الفوري السريع: يبدأ فوراً ويُظهر الكلمات لحظياً أثناء تلاوتك.');
    }
  };

  const handlePreloadModel = () => {
    const engine = speechRef.current;
    if (!engine) return;
    engine.setModelPreset(modelPreset);
    engine.preloadTarteelModel(makeCallbacks(), modelPreset);
  };

  const handleRevealHint = () => {
    const next = alignerRef.current.revealNextHint();
    setAlignSnap(next);
  };

  const handlePlayCurrentAyahHint = () => {
    if (!currentTargetWord) return;
    speechRef.current?.stop();
    setSpeechState('idle');
    void audioEngine.playAyah(currentTargetWord.surahNumber, currentTargetWord.ayahNumber);
    toast(`تلاوة مساعدة: سورة ${surahName(currentTargetWord.surahNumber)} — الآية ${currentTargetWord.ayahNumber}`);
  };

  const handleReset = () => {
    alignerRef.current.reset();
    setAlignSnap(alignerRef.current.getSnapshot());
    setLastHeardText('');
    toast('أُعيدت الصفحة لبداية التسميع.');
  };

  const isListeningActive =
    speechState === 'listening' || speechState === 'processing' || speechState === 'loading_model';

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Hero Recitation Stage */}
      <section className="on-ground overflow-hidden rounded-[1.75rem] bg-ground px-5 py-6 text-on-ground shadow-float sm:px-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={cx(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold',
              speechState === 'listening'
                ? 'bg-accent text-on-accent'
                : speechState === 'loading_model' || speechState === 'processing'
                  ? 'bg-white/20 text-on-ground'
                  : 'bg-white/12 text-accent',
            )}
          >
            {speechState === 'listening' ? (
              <>
                <Mic className="size-3.5 animate-pulse" />
                يستمع لتلاوتك الآن — كلمة بكلمة
              </>
            ) : speechState === 'loading_model' ? (
              <>
                <Loader className="size-3.5 animate-spin" />
                تحميل نموذج ترتيل ({modelProgress}%)
              </>
            ) : speechState === 'processing' ? (
              <>
                <Cpu className="size-3.5 animate-pulse" />
                تحليل التلاوة…
              </>
            ) : (
              <>
                <Sparkles className="size-3.5" />
                تعرّف صوتي قرآني (رسم عثماني + ذكاء ترتيل)
              </>
            )}
          </span>

          <span className="tabular text-xs text-on-ground-2">
            {alignSnap.cursor} / {alignSnap.totalWords} كلمة • الدقة{' '}
            <strong className="text-accent">{alignSnap.accuracyPercent}%</strong>
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-kufi text-2xl font-semibold sm:text-3xl">{passageTitle}</h2>
            <p className="mt-1 text-xs leading-relaxed text-on-ground-2">{statusMessage}</p>
          </div>
        </div>

        {/* Model download bar when loading Tarteel ONNX */}
        {speechState === 'loading_model' ? (
          <div className="mt-3 space-y-1.5">
            <Progress value={modelProgress} label="تحميل نموذج ترتيل القرآني" />
            <p className="tabular text-xs text-on-ground-2">
              يُحفظ النموذج تلقائياً في ذاكرة المتصفح ليفتح فوراً في المرات القادمة ({modelProgress}%).
            </p>
          </div>
        ) : null}

        {/* Live Audio Waveform Meter while listening */}
        {isListeningActive ? (
          <div className="mt-4 flex h-8 items-center justify-center gap-1 rounded-xl bg-white/8 px-4" aria-hidden="true">
            {Array.from({ length: 18 }, (_, i) => {
              const wave = Math.sin((i / 17) * Math.PI);
              const hPct = Math.max(16, Math.min(100, Math.round(18 + audioLevel * wave * 95)));
              return (
                <span
                  key={i}
                  className="w-1 rounded-full bg-accent transition-[height] duration-75"
                  style={{ height: `${hPct}%` }}
                />
              );
            })}
          </div>
        ) : null}

        {/* Primary Mic + Hint + Reset Controls */}
        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto_auto]">
          <Button
            variant="accent"
            size="lg"
            disabled={loadingVerses || alignSnap.totalWords === 0}
            onClick={() => void handleToggleListening()}
            icon={isListeningActive ? <MicOff className="size-5" /> : <Mic className="size-5" />}
          >
            {isListeningActive
              ? 'إيقاف التسميع الصوتي'
              : alignSnap.cursor > 0 && !alignSnap.completed
                ? 'أكمل التسميع بالصوت'
                : 'ابدأ التسميع بالصوت'}
          </Button>
          <Button
            variant="glass"
            size="lg"
            disabled={alignSnap.completed || alignSnap.totalWords === 0}
            icon={<Lightbulb className="size-5" />}
            onClick={handleRevealHint}
          >
            تلميح كلمة
          </Button>
          <Button
            variant="glass"
            size="lg"
            disabled={!currentTargetWord}
            icon={<Volume2 className="size-5" />}
            onClick={handlePlayCurrentAyahHint}
          >
            اسمع الآية
          </Button>
        </div>

        {/* Live heard transcript strip */}
        {lastHeardText ? (
          <p className="mt-3 truncate rounded-xl bg-white/8 px-3 py-1.5 text-xs text-on-ground-2">
            آخر ما سُمع: <span className="font-medium text-on-ground">«{lastHeardText}»</span>
          </p>
        ) : null}

        {/* Progress Bar */}
        <div className="mt-4">
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/15" dir="rtl">
            <div
              className="h-full rounded-full bg-accent transition-all duration-200"
              style={{ width: `${Math.max(1, alignSnap.progressPercent)}%` }}
            />
          </div>
        </div>
      </section>

      {speechState === 'error' ? <Notice tone="warn">{statusMessage}</Notice> : null}

      {/* Gentle Mistake Feedback Banner */}
      {alignSnap.lastMistake ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-accent/40 bg-accent-soft px-4 py-3 text-sm"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertCircle className="size-4 shrink-0 text-accent-ink" />
            <p className="text-xs leading-relaxed text-ink">
              سُمع «<strong>{alignSnap.lastMistake.heardWord}</strong>» — راجع الكلمة الحالية في الآية{' '}
              {alignSnap.lastMistake.expectedVerseKey.split(':')[1]} أو اطلب تلميحاً.
            </p>
          </div>
          <div className="flex gap-1.5">
            <Button size="sm" variant="tonal" onClick={handleRevealHint}>
              أظهر الكلمة
            </Button>
            <Button size="sm" variant="outline" onClick={handlePlayCurrentAyahHint}>
              اسمعها
            </Button>
          </div>
        </div>
      ) : null}

      {/* Completion Celebration */}
      {alignSnap.completed ? (
        <div className="card flex flex-wrap items-center justify-between gap-3 border-primary bg-primary-soft p-4">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="size-6 shrink-0 text-primary" />
            <div>
              <p className="text-sm font-semibold text-primary-ink">
                أتممت التسميع بحمد الله — الدقة {alignSnap.accuracyPercent}%
              </p>
              <p className="tabular text-xs text-ink-2">
                صحيح: {alignSnap.correctCount} • تلميح: {alignSnap.hintedCount} • متجاوز: {alignSnap.missedCount}
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" icon={<RotateCcw className="size-4" />} onClick={handleReset}>
              أعد التسميع
            </Button>
            {source === 'page' && pageNumber < TOTAL_PAGES ? (
              <Button size="sm" onClick={() => setPageNumber((p) => Math.min(TOTAL_PAGES, p + 1))}>
                الصفحة التالية ({pageNumber + 1})
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Interactive Word-by-Word Mushaf Canvas */}
      <Section
        title="لوحة التسميع (كلمة بكلمة)"
        hint="المس أي كلمة للبدء منها — الكلمات التي تنطقها تظهر فوراً باللون الأخضر"
        action={
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              icon={displayMode === 'hide_until_spoken' ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
              onClick={() =>
                setDisplayMode((m) => (m === 'hide_until_spoken' ? 'follow_along' : 'hide_until_spoken'))
              }
            >
              {displayMode === 'hide_until_spoken' ? 'أظهر الكل' : 'أخفِ للتسميع'}
            </Button>
            <Button size="sm" variant="ghost" icon={<RotateCcw className="size-4" />} onClick={handleReset}>
              إعادة
            </Button>
          </div>
        }
      >
        <div className="card p-4 sm:p-6">
          <div className="mb-4">
            <Segmented
              label="وضع عرض الكلمات"
              value={displayMode}
              options={DISPLAY_MODE_OPTIONS}
              onChange={setDisplayMode}
            />
          </div>

          {loadingVerses ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-ink-2">
              <Loader className="size-5 animate-spin text-primary" />
              جارٍ تجهيز كلمات الآيات…
            </div>
          ) : loadError ? (
            <Notice tone="warn">{loadError}</Notice>
          ) : (
            <div
              dir="rtl"
              className="font-uthmani flex flex-wrap items-center gap-x-2 gap-y-3 rounded-2xl bg-canvas p-4 text-2xl leading-[2.3] sm:p-5 sm:text-[1.7rem]"
            >
              {groupedVerses.map((group) => (
                <React.Fragment key={group.verseKey}>
                  {group.words.map((w) => {
                    const st = alignSnap.statuses[w.index] ?? 'hidden';
                    const isHidden = displayMode === 'hide_until_spoken' && (st === 'hidden' || st === 'current');
                    return (
                      <button
                        key={`${w.verseKey}-${w.index}`}
                        type="button"
                        onClick={() => {
                          const snap = alignerRef.current.jumpToWord(w.index);
                          setAlignSnap(snap);
                        }}
                        title={`الآية ${w.ayahNumber} — اضغط للانتقال لهذه الكلمة`}
                        className={cx(
                          'inline-flex min-h-10 items-center rounded-xl px-2 py-0.5 transition-all duration-200',
                          st === 'correct' && 'bg-primary-soft text-ink',
                          st === 'missed' &&
                            'bg-accent-soft text-accent-ink underline decoration-accent decoration-wavy underline-offset-4',
                          st === 'hinted' && 'bg-sunken text-ink underline decoration-dotted underline-offset-4',
                          st === 'current' &&
                            'ring-2 ring-accent bg-accent-soft/60 text-ink animate-pulse',
                          st === 'hidden' &&
                            (isHidden
                              ? 'bg-sunken text-transparent select-none hover:bg-line'
                              : 'text-ink-2 hover:bg-sunken'),
                        )}
                      >
                        <span className={cx(isHidden && 'blur-[6px] opacity-35')}>{w.displayText}</span>
                      </button>
                    );
                  })}
                  <span
                    className="tabular inline-flex items-center justify-center rounded-full border border-line px-2 py-0.5 font-sans text-xs font-semibold text-primary-ink"
                    aria-label={`نهاية الآية ${group.ayahNumber}`}
                  >
                    ﴿{toArabicIndicDigits(group.ayahNumber)}﴾
                  </span>
                </React.Fragment>
              ))}
            </div>
          )}

          {/* Legend */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-ink-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-primary" />
                قراءة صحيحة ({alignSnap.correctCount})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-accent" />
                الكلمة الحالية / متجاوزة ({alignSnap.missedCount})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full bg-line-strong" />
                تلميح ({alignSnap.hintedCount})
              </span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              icon={<BookOpen className="size-4" />}
              onClick={() => onOpenMushafPage(currentTargetWord?.pageNumber ?? pageNumber)}
            >
              افتح في المصحف
            </Button>
          </div>
        </div>
      </Section>

      {/* Passage Selector */}
      <Section title="اختر ما تريد تسميعه">
        <div className="card space-y-4 p-4">
          <div className="grid grid-cols-3 gap-2">
            <Button
              size="sm"
              variant={source === 'page' ? 'primary' : 'outline'}
              onClick={() => setSource('page')}
            >
              صفحة مصحف
            </Button>
            <Button
              size="sm"
              variant={source === 'surah' ? 'primary' : 'outline'}
              onClick={() => setSource('surah')}
            >
              سورة وآيات
            </Button>
            <Button
              size="sm"
              variant={source === 'wird' ? 'primary' : 'outline'}
              onClick={() => setSource('wird')}
            >
              ورد اليوم
            </Button>
          </div>

          {source === 'page' ? (
            <div className="flex items-end gap-2.5">
              <div className="flex-1">
                <NumberField
                  label={`رقم الصفحة (1–${TOTAL_PAGES})`}
                  value={pageNumber}
                  min={1}
                  max={TOTAL_PAGES}
                  onChange={setPageNumber}
                />
              </div>
              <Button
                variant="outline"
                onClick={() => setPageNumber(Math.max(1, pageNumber - 1))}
                disabled={pageNumber <= 1}
              >
                السابقة
              </Button>
              <Button
                variant="outline"
                onClick={() => setPageNumber(Math.min(TOTAL_PAGES, pageNumber + 1))}
                disabled={pageNumber >= TOTAL_PAGES}
              >
                التالية
              </Button>
            </div>
          ) : null}

          {source === 'surah' ? (
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-ink-2">السورة</span>
                <select
                  value={selectedSurah}
                  onChange={(e) => {
                    const s = Number(e.target.value);
                    const info = getSurahInfo(s);
                    setSelectedSurah(s);
                    setFromAyah(1);
                    setToAyah(Math.min(7, info.ayahCount));
                  }}
                  className="field w-full"
                >
                  {ALL_SURAHS.map((s) => (
                    <option key={s.number} value={s.number}>
                      {s.number}. {s.nameAr} ({s.ayahCount} آية)
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="من آية"
                  value={fromAyah}
                  min={1}
                  max={surahInfo.ayahCount}
                  onChange={(v) => {
                    setFromAyah(v);
                    if (v > toAyah) setToAyah(v);
                  }}
                />
                <NumberField
                  label={`إلى آية (حتى ${surahInfo.ayahCount})`}
                  value={toAyah}
                  min={fromAyah}
                  max={surahInfo.ayahCount}
                  onChange={setToAyah}
                />
              </div>
            </div>
          ) : null}
        </div>
      </Section>

      {/* Dual Speech Engine Selector */}
      <Section
        title="محرك التعرّف الصوتي القرآني"
        hint="يمكنك التبديل بين التعرّف الفوري السريع أو نموذج ذكاء ترتيل القرآني المحلي (Whisper ONNX)"
      >
        <div className="card space-y-4 p-4">
          <Segmented
            label="محرك التعرّف الصوتي"
            value={engineMode}
            options={ENGINE_OPTIONS}
            onChange={handleSwitchEngine}
          />

          {engineMode === 'instant' ? (
            <div className="flex items-start gap-2.5 rounded-xl bg-canvas p-3 text-xs leading-relaxed text-ink-2">
              <Zap className="mt-0.5 size-4 shrink-0 text-primary" />
              <p>
                <strong className="text-ink">التعرّف الفوري السريع (ar-SA):</strong> يعمل فوراً دون تحميل، ويُعالج
                الكلمات عبر محلّل رسم عثماني متخصص (الألف الخنجرية، الحروف المقطعة، الصلوة/الزكوة، يأيها) ليُظهر كل
                كلمة لحظة نطقها.
              </p>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl bg-canvas p-3.5">
              <div className="flex items-start gap-2.5 text-xs leading-relaxed text-ink-2">
                <Cpu className="mt-0.5 size-4 shrink-0 text-primary" />
                <p>
                  <strong className="text-ink">ذكاء ترتيل القرآني المحلي (Tarteel Whisper ONNX):</strong> نموذج ذكاء
                  اصطناعي مفتوح المصدر مدرّب خصيصاً على تلاوة القرآن الكريم ويعمل محلياً داخل متصفحك (عبر Web Worker
                  وWebAssembly) دون خادم خارجي، ويُحفظ للعمل دون إنترنت.
                </p>
              </div>
              <div>
                <span className="mb-1.5 block text-xs font-medium text-ink-2">حجم النموذج</span>
                <Segmented
                  label="حجم نموذج ترتيل"
                  value={modelPreset}
                  options={MODEL_PRESET_OPTIONS}
                  onChange={(p) => {
                    setModelPreset(p);
                    speechRef.current?.setModelPreset(p);
                  }}
                />
              </div>
              <Button
                variant="tonal"
                size="sm"
                icon={<Download className="size-4" />}
                disabled={speechState === 'loading_model'}
                onClick={handlePreloadModel}
              >
                {modelProgress === 100
                  ? 'النموذج محمّل وجاهز محلياً ✓'
                  : speechState === 'loading_model'
                    ? `جارٍ التحميل (${modelProgress}%)…`
                    : 'تحميل النموذج الآن وحفظه في الجهاز'}
              </Button>
            </div>
          )}
        </div>
      </Section>
    </div>
  );
};
