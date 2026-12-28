import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FastForward,
  Mic,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Sparkles,
  Volume2,
} from 'lucide-react';
import {
  ALL_SURAHS,
  getAyahKeysForHalfHizbRange,
  getAyahKeysForPage,
  getPageForAyah,
  getSurahInfo,
} from '../data/quranMeta';
import { RECITERS } from '../data/reciters';
import {
  audioEngine,
  type AudioEngineSnapshot,
  type AyahQueueItem,
} from '../services/audioEngine';
import { buildContinuousSchedule, getAllPlanData } from '../services/continuousPlan';
import { getMushafPage } from '../services/quranApi';
import { surahName } from '../lib/format';
import { Button, cx, NumberField, Section, Segmented, SwitchRow, toast } from './ui';

interface MemorizationEchoPanelProps {
  audioSnap: AudioEngineSnapshot;
  currentMushafPage: number;
  onOpenMushafPage: (page: number, enableRecitation?: boolean) => void;
}

interface SavedHifzPrefs {
  surah: number;
  fromAyah: number;
  toAyah: number;
  ayahRepeatCount: number;
  timeMultiplier: number;
  loopPassage: boolean;
  hideText: boolean;
}

const LS_HIFZ_PREFS_KEY = 'yusr_hifz_echo_prefs_v1';

function readSavedHifzPrefs(fallbackSurah: number): SavedHifzPrefs {
  const def: SavedHifzPrefs = {
    surah: fallbackSurah || 2,
    fromAyah: 1,
    toAyah: Math.min(5, getSurahInfo(fallbackSurah || 2).ayahCount),
    ayahRepeatCount: 1,
    timeMultiplier: 1,
    loopPassage: false,
    hideText: false,
  };
  if (typeof window === 'undefined') return def;
  try {
    const raw = window.localStorage.getItem(LS_HIFZ_PREFS_KEY);
    if (!raw) return def;
    const p = JSON.parse(raw) as Partial<SavedHifzPrefs>;
    const sInfo = getSurahInfo(p.surah ?? def.surah);
    const fromAyah = Math.max(1, Math.min(sInfo.ayahCount, Math.trunc(p.fromAyah ?? 1)));
    const toAyah = Math.max(fromAyah, Math.min(sInfo.ayahCount, Math.trunc(p.toAyah ?? Math.min(sInfo.ayahCount, fromAyah + 4))));
    return {
      surah: sInfo.number,
      fromAyah,
      toAyah,
      ayahRepeatCount: [1, 2, 3, 5].includes(Number(p.ayahRepeatCount)) ? Number(p.ayahRepeatCount) : 1,
      timeMultiplier: [0.85, 1, 1.25].includes(Number(p.timeMultiplier)) ? Number(p.timeMultiplier) : 1,
      loopPassage: Boolean(p.loopPassage),
      hideText: Boolean(p.hideText),
    };
  } catch {
    return def;
  }
}

function saveHifzPrefs(prefs: SavedHifzPrefs) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_HIFZ_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

const REPEAT_OPTIONS = [
  { value: 1, label: 'مرة' },
  { value: 2, label: 'مرتان' },
  { value: 3, label: '3 مرات' },
  { value: 5, label: '5 مرات' },
];

const MULTIPLIER_OPTIONS = [
  { value: 1, label: 'نفس وقت الشيخ (1×)' },
  { value: 1.25, label: 'أهدأ (+25%)' },
  { value: 0.85, label: 'أسرع (-15%)' },
];

function formatSecondsAr(ms: number): string {
  const sec = Math.max(0, ms / 1000);
  if (sec >= 10) return `${Math.round(sec)} ث`;
  return `${sec.toFixed(1)} ث`;
}

export const MemorizationEchoPanel: React.FC<MemorizationEchoPanelProps> = ({
  audioSnap,
  currentMushafPage,
  onOpenMushafPage,
}) => {
  const initial = useMemo(() => readSavedHifzPrefs(audioSnap.surahNumber || 2), []);
  const [selectedSurah, setSelectedSurah] = useState<number>(initial.surah);
  const [fromAyah, setFromAyah] = useState<number>(initial.fromAyah);
  const [toAyah, setToAyah] = useState<number>(initial.toAyah);
  const [ayahRepeatCount, setAyahRepeatCount] = useState<number>(
    audioSnap.hifzEchoActive ? audioSnap.hifzEchoAyahRepeatCount : initial.ayahRepeatCount,
  );
  const [timeMultiplier, setTimeMultiplier] = useState<number>(
    audioSnap.hifzEchoActive ? audioSnap.hifzEchoTimeMultiplier : initial.timeMultiplier,
  );
  const [loopPassage, setLoopPassage] = useState<boolean>(
    audioSnap.hifzEchoActive ? audioSnap.hifzEchoLoopPassage : initial.loopPassage,
  );
  const [hideText, setHideText] = useState<boolean>(initial.hideText);
  const [ayahText, setAyahText] = useState<string | null>(null);
  const [loadingText, setLoadingText] = useState(false);

  const surahInfo = useMemo(() => getSurahInfo(selectedSurah), [selectedSurah]);

  const activeSurah = audioSnap.hifzEchoActive ? audioSnap.surahNumber : selectedSurah;
  const activeAyah = audioSnap.hifzEchoActive ? audioSnap.ayahNumber : fromAyah;
  const activePage = audioSnap.hifzEchoActive
    ? audioSnap.pageNumber
    : getPageForAyah(selectedSurah, fromAyah);

  const isRunning =
    audioSnap.hifzEchoActive &&
    (audioSnap.isPlaying || audioSnap.hifzEchoPhase === 'user_repeat');
  const isUserTurn = audioSnap.hifzEchoActive && audioSnap.hifzEchoPhase === 'user_repeat';
  const isReciterTurn = audioSnap.hifzEchoActive && audioSnap.hifzEchoPhase === 'reciter' && audioSnap.isPlaying;

  useEffect(() => {
    saveHifzPrefs({
      surah: selectedSurah,
      fromAyah,
      toAyah,
      ayahRepeatCount,
      timeMultiplier,
      loopPassage,
      hideText,
    });
  }, [selectedSurah, fromAyah, toAyah, ayahRepeatCount, timeMultiplier, loopPassage, hideText]);

  // Load Uthmani text of current ayah being memorized
  useEffect(() => {
    let cancelled = false;
    setLoadingText(true);
    void getMushafPage(activePage)
      .then((page) => {
        if (cancelled) return;
        const verse = page.verses.find(
          (v) => v.surahNumber === activeSurah && v.ayahNumber === activeAyah,
        );
        setAyahText(verse?.textUthmani ?? null);
      })
      .catch(() => {
        if (!cancelled) setAyahText(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingText(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeSurah, activeAyah, activePage]);

  const buildSelectedItems = (): AyahQueueItem[] => {
    const start = Math.max(1, Math.min(surahInfo.ayahCount, Math.trunc(fromAyah || 1)));
    const end = Math.max(start, Math.min(surahInfo.ayahCount, Math.trunc(toAyah || start)));
    const items: AyahQueueItem[] = [];
    for (let a = start; a <= end; a++) {
      items.push({
        surah: surahInfo.number,
        ayah: a,
        verseKey: `${surahInfo.number}:${a}`,
        page: getPageForAyah(surahInfo.number, a),
      });
    }
    return items;
  };

  const handleStartOrToggle = async () => {
    if (isRunning) {
      audioEngine.pause();
      return;
    }
    if (audioSnap.hifzEchoActive && audioSnap.queueLength > 0) {
      await audioEngine.resume();
      return;
    }
    const items = buildSelectedItems();
    await audioEngine.playHifzEcho(items, {
      ayahRepeatCount,
      timeMultiplier,
      loopPassage,
      rangeMeta: {
        surah: surahInfo.number,
        fromAyah: items[0].ayah,
        toAyah: items[items.length - 1].ayah,
      },
    });
    toast(
      `بدأ الحفظ والترديد التلقائي: سورة ${surahInfo.nameAr} (${items[0].ayah}–${items[items.length - 1].ayah}).`,
    );
  };

  const handleStartTodayWird = async () => {
    const data = await getAllPlanData();
    const sched = buildContinuousSchedule({
      plan: data.plan,
      cards: data.cards,
      logs: data.logs,
      liveSessionListenSec: 0,
      reciterMinPerHalfHizb: audioSnap.reciter.avgMinPerHalfHizb,
    });
    const seg = sched.todaySegment;
    const items = getAyahKeysForHalfHizbRange(seg.startHalfHizb, seg.spanHalfHizbs);
    if (items.length === 0) return;
    setSelectedSurah(items[0].surah);
    setFromAyah(items[0].ayah);
    const lastSameSurah = [...items].reverse().find((i) => i.surah === items[0].surah);
    setToAyah(lastSameSurah?.ayah ?? items[0].ayah);
    await audioEngine.playHifzEcho(items, {
      ayahRepeatCount,
      timeMultiplier,
      loopPassage,
      rangeMeta: {
        surah: items[0].surah,
        fromAyah: items[0].ayah,
        toAyah: items[items.length - 1].ayah,
      },
    });
    toast(`بدأ الحفظ والترديد على ورد اليوم (${seg.shortCodeAr} • ${items.length} آية).`);
  };

  const handleStartCurrentPage = async () => {
    const keys = getAyahKeysForPage(currentMushafPage);
    if (keys.length === 0) return;
    const items: AyahQueueItem[] = keys.map((k) => ({ ...k, page: currentMushafPage }));
    setSelectedSurah(items[0].surah);
    setFromAyah(items[0].ayah);
    const lastSameSurah = [...items].reverse().find((i) => i.surah === items[0].surah);
    setToAyah(lastSameSurah?.ayah ?? items[0].ayah);
    await audioEngine.playHifzEcho(items, {
      ayahRepeatCount,
      timeMultiplier,
      loopPassage,
      rangeMeta: {
        surah: items[0].surah,
        fromAyah: items[0].ayah,
        toAyah: items[items.length - 1].ayah,
      },
    });
    toast(`بدأ الحفظ والترديد على صفحة ${currentMushafPage} (${items.length} آية).`);
  };

  const waitPct =
    audioSnap.hifzEchoTotalMs > 0
      ? Math.max(0, Math.min(100, (audioSnap.hifzEchoRemainingMs / audioSnap.hifzEchoTotalMs) * 100))
      : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Main Interactive Hifz Echo Stage */}
      <section className="on-ground overflow-hidden rounded-[1.75rem] bg-ground px-5 py-6 text-on-ground shadow-float sm:px-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={cx(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold',
              isUserTurn
                ? 'bg-accent text-on-accent'
                : isReciterTurn
                  ? 'bg-white/18 text-on-ground'
                  : 'bg-white/12 text-accent',
            )}
          >
            {isUserTurn ? (
              <>
                <Mic className="size-3.5 animate-pulse" />
                دورك الآن — ردّد خلف القارئ
              </>
            ) : isReciterTurn ? (
              <>
                <Volume2 className="size-3.5 animate-pulse" />
                الشيخ يقرأ الآن — استمع جيداً
              </>
            ) : (
              <>
                <Sparkles className="size-3.5" />
                ترديد تلقائي بنفس مدة الآية
              </>
            )}
          </span>

          {audioSnap.hifzEchoActive && audioSnap.hifzEchoAyahRepeatCount > 1 ? (
            <span className="tabular inline-flex items-center gap-1 rounded-full bg-white/12 px-2.5 py-1 text-xs text-on-ground">
              <Repeat className="size-3.5 text-accent" />
              التكرار {audioSnap.hifzEchoCurrentAyahRepeat} من {audioSnap.hifzEchoAyahRepeatCount}
            </span>
          ) : null}
        </div>

        <div className="mt-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-kufi text-3xl font-semibold sm:text-4xl">
              سورة {surahName(activeSurah)}
            </h2>
            <p className="tabular mt-1 text-sm text-on-ground-2">
              الآية <span className="font-semibold text-on-ground">{activeAyah}</span>
              <span className="mx-1.5 opacity-60">•</span>
              صفحة {activePage}
              <span className="mx-1.5 opacity-60">•</span>
              {audioSnap.reciter.nameAr}
              {audioSnap.hifzEchoActive && audioSnap.queueLength > 0 ? (
                <>
                  <span className="mx-1.5 opacity-60">•</span>
                  ({audioSnap.queueIndex + 1}/{audioSnap.queueLength})
                </>
              ) : null}
            </p>
          </div>
          <Button
            variant="glass"
            size="sm"
            icon={hideText ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
            onClick={() => setHideText((v) => !v)}
          >
            {hideText ? 'أظهر الآية' : 'أخفِ للتسميع'}
          </Button>
        </div>

        {/* Live Exact-Duration Countdown Bar (shows when Sheikh finishes & gives you exact same seconds!) */}
        {isUserTurn ? (
          <div className="mt-4 rounded-2xl border border-accent/40 bg-accent/15 p-4">
            <div className="tabular flex items-center justify-between gap-2 text-sm font-semibold">
              <span className="inline-flex items-center gap-2 text-accent">
                <Mic className="size-4 animate-pulse" />
                انطق الآية الآن
              </span>
              <span className="text-on-ground">
                متبقي {formatSecondsAr(audioSnap.hifzEchoRemainingMs)} من {formatSecondsAr(audioSnap.hifzEchoTotalMs)}
              </span>
            </div>
            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-white/15" dir="ltr">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-100 ease-linear"
                style={{ width: `${waitPct}%` }}
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="glass"
                size="sm"
                icon={<FastForward className="size-4" />}
                onClick={() => audioEngine.skipCurrentHifzWait()}
              >
                أكملت النطق — انتقل الآن
              </Button>
              <Button
                variant="glass"
                size="sm"
                icon={<RotateCcw className="size-4" />}
                onClick={() => void audioEngine.replayCurrentHifzAyah()}
              >
                أعد سماع الآية
              </Button>
            </div>
          </div>
        ) : audioSnap.hifzEchoActive && audioSnap.hifzEchoTotalMs > 0 && isReciterTurn ? (
          <p className="tabular mt-3 rounded-xl bg-white/10 px-3.5 py-2 text-xs text-on-ground-2">
            مدة هذه الآية بصوت الشيخ: <strong className="text-accent">{formatSecondsAr(audioSnap.hifzEchoTotalMs)}</strong> — سيمنحك نفس المدة تلقائياً لترديدها فور انتهائه.
          </p>
        ) : null}

        {/* Current Ayah Uthmani Text Box */}
        <div className="mt-4 rounded-2xl bg-white/8 px-4 py-4">
          {hideText ? (
            <button
              type="button"
              onClick={() => setHideText(false)}
              className="flex w-full flex-col items-center justify-center gap-1.5 py-3 text-center text-sm text-on-ground-2 hover:text-on-ground"
            >
              <EyeOff className="size-5 text-accent" />
              <span>النص مخفي للتسميع — المس هنا لإظهار الآية عند الحاجة</span>
            </button>
          ) : loadingText ? (
            <p className="text-center text-xs text-on-ground-2">جارٍ تحميل نص الآية…</p>
          ) : ayahText ? (
            <p className="font-uthmani text-center text-xl leading-[2.2] text-on-ground sm:text-2xl">
              ﴿{ayahText}﴾
            </p>
          ) : (
            <p className="text-center text-xs text-on-ground-2">
              سورة {surahName(activeSurah)} — الآية {activeAyah}
            </p>
          )}
        </div>

        {/* Main Transport Controls */}
        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-[auto_1fr_auto]">
          <Button
            variant="glass"
            size="lg"
            icon={<ChevronRight className="size-5" />}
            onClick={() => {
              if (audioSnap.hifzEchoActive) {
                void audioEngine.prevAyah();
              } else {
                setFromAyah((a) => Math.max(1, a - 1));
              }
            }}
            className="order-2 sm:order-1"
          >
            الآية السابقة
          </Button>

          <Button
            variant="accent"
            size="lg"
            onClick={() => void handleStartOrToggle()}
            icon={
              isRunning ? (
                <Pause className="size-5 fill-current" />
              ) : (
                <Play className="size-5 fill-current" />
              )
            }
            className="order-1 sm:order-2"
          >
            {isRunning ? 'إيقاف مؤقت' : 'ابدأ الحفظ والترديد التلقائي'}
          </Button>

          <Button
            variant="glass"
            size="lg"
            onClick={() => {
              if (audioSnap.hifzEchoActive) {
                void audioEngine.nextAyah();
              } else {
                setFromAyah((a) => Math.min(surahInfo.ayahCount, a + 1));
              }
            }}
            className="order-3"
          >
            الآية التالية
            <ChevronLeft className="size-5" />
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="glass"
            size="sm"
            icon={<BookOpen className="size-4" />}
            onClick={() => onOpenMushafPage(activePage, hideText)}
          >
            افتح صفحة {activePage} في المصحف
          </Button>
          {audioSnap.hifzEchoActive ? (
            <Button
              variant="glass"
              size="sm"
              icon={<RotateCcw className="size-4" />}
              onClick={() => void audioEngine.replayCurrentHifzAyah()}
            >
              أعد الآية الحالية
            </Button>
          ) : null}
        </div>
      </section>

      {/* Quick 1-Tap Presets */}
      <Section title="بدء سريع" hint="شغّل الحفظ والترديد فوراً على وردك أو صفحتك الحالية">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Button variant="tonal" size="lg" icon={<Sparkles className="size-4" />} onClick={() => void handleStartTodayWird()}>
            حفظ وترديد ورد اليوم
          </Button>
          <Button variant="outline" size="lg" icon={<BookOpen className="size-4" />} onClick={() => void handleStartCurrentPage()}>
            حفظ صفحة المصحف الحالية (ص {currentMushafPage})
          </Button>
        </div>
      </Section>

      {/* Surah & Ayah Range Picker */}
      <Section title="اختر مقطع الحفظ" hint="يقرأ الشيخ كل آية ثم ينتظر تلقائياً بنفس مدتها بالضبط حتى تنتهي من الترديد">
        <div className="card space-y-4 p-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-ink-2">السورة</span>
            <select
              value={selectedSurah}
              onChange={(e) => {
                const sNum = Number(e.target.value);
                const info = getSurahInfo(sNum);
                setSelectedSurah(sNum);
                setFromAyah(1);
                setToAyah(Math.min(10, info.ayahCount));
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

          <Button
            className="w-full"
            icon={<Play className="size-4 fill-current" />}
            onClick={async () => {
              const items = buildSelectedItems();
              await audioEngine.playHifzEcho(items, {
                ayahRepeatCount,
                timeMultiplier,
                loopPassage,
                rangeMeta: {
                  surah: surahInfo.number,
                  fromAyah: items[0].ayah,
                  toAyah: items[items.length - 1].ayah,
                },
              });
              toast(`بدأ الحفظ والترديد: سورة ${surahInfo.nameAr} (${items[0].ayah}–${items[items.length - 1].ayah}).`);
            }}
          >
            شغّل هذا المقطع للحفظ ({Math.max(1, toAyah - fromAyah + 1)} آية)
          </Button>
        </div>
      </Section>

      {/* Auto-Echo Settings */}
      <Section title="إعدادات الترديد التلقائي">
        <div className="card divide-y divide-line overflow-hidden">
          <div className="space-y-4 p-4">
            <div>
              <span className="mb-1.5 block text-sm font-medium">مهلة الترديد بعد كل آية</span>
              <Segmented
                label="مهلة الترديد بعد كل آية"
                value={timeMultiplier}
                options={MULTIPLIER_OPTIONS}
                onChange={(v) => {
                  setTimeMultiplier(v);
                  audioEngine.setHifzEchoOptions({ timeMultiplier: v });
                }}
              />
              <p className="mt-1.5 text-xs leading-relaxed text-ink-2">
                تُحسب تلقائياً حسب مدة كل آية: لو قرأها الشيخ في 3 ثوانٍ يمنحك 3 ثوانٍ، ولو في 10 ثوانٍ يمنحك 10 ثوانٍ بالضبط.
              </p>
            </div>

            <div>
              <span className="mb-1.5 block text-sm font-medium">عدد مرات تكرار كل آية قبل الانتقال للتالية</span>
              <Segmented
                label="تكرار كل آية"
                value={ayahRepeatCount}
                options={REPEAT_OPTIONS}
                onChange={(v) => {
                  setAyahRepeatCount(v);
                  audioEngine.setHifzEchoOptions({ ayahRepeatCount: v });
                }}
              />
            </div>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">القارئ</span>
              <select
                value={audioSnap.reciter.id}
                onChange={(e) => void audioEngine.switchReciter(e.target.value)}
                className="field w-full"
              >
                {RECITERS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nameAr}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <SwitchRow
            title="إعادة المقطع بالكامل تلقائياً"
            hint="عند انتهاء آخر آية في المقطع يرجع تلقائياً للبداية لترسيخ الحفظ"
            checked={loopPassage}
            onChange={(v) => {
              setLoopPassage(v);
              audioEngine.setHifzEchoOptions({ loopPassage: v });
            }}
          />
          <SwitchRow
            title="إخفاء النص للتسميع"
            hint="يُخفي نص الآية لتختبر حفظك أثناء الترديد خلف الشيخ"
            checked={hideText}
            onChange={setHideText}
          />
        </div>
      </Section>
    </div>
  );
};
