import React, { useEffect, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Car,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  MessageSquareText,
  Mic,
  Moon,
  Pause,
  Play,
  Radio,
  Repeat,
  RotateCcw,
  RotateCw,
  ScrollText,
  SkipBack,
  SkipForward,
  Volume2,
} from 'lucide-react';
import { RECITERS } from '../data/reciters';
import { TOTAL_PAGES } from '../data/quranMeta';
import {
  audioEngine,
  formatWirdLoopStatusAr,
  type AudioEngineSnapshot,
  type TafsirNarrationFrequency,
  type TafsirPriorityMode,
} from '../services/audioEngine';
import { khatmaService } from '../services/khatmaService';
import { authService } from '../services/authService';
import { arabicError, formatClock, surahName } from '../lib/format';
import { Button, cx, IconButton, Notice, NumberField, Segmented, Sheet, Spinner, SwitchRow, toast } from './ui';

interface AudioPlayerBarProps {
  snapshot: AudioEngineSnapshot;
  currentMushafPage: number;
  /** On the Mushaf tab, an idle player offers the page being read */
  onMushaf?: boolean;
  onJumpToAudioPage?: (page: number) => void;
  onOpenDrivingMode?: () => void;
}

const REPEAT_OPTIONS = [
  { value: 1, label: 'مرة' },
  { value: 3, label: '3' },
  { value: 5, label: '5' },
  { value: 10, label: '10' },
  { value: 0, label: 'دائم' },
];

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5].map((v) => ({ value: v, label: <span dir="ltr">{v}×</span> }));

const TAFSIR_PRIORITY_OPTIONS: Array<{ value: TafsirPriorityMode; label: string }> = [
  { value: 'without_tafsir', label: 'بدون تفسير' },
  { value: 'with_tafsir', label: 'مع التفسير' },
];

const TAFSIR_FREQ_OPTIONS: Array<{ value: TafsirNarrationFrequency; label: string }> = [
  { value: 'every_ayah', label: 'بعد كل آية' },
  { value: 'every_3_ayahs', label: 'كل 3 آيات' },
  { value: 'every_5_ayahs', label: 'كل 5 آيات' },
];

const TAFSIR_RATE_OPTIONS = [0.9, 1, 1.15].map((v) => ({ value: v, label: <span dir="ltr">{v}×</span> }));

type SleepChoice = 'off' | '15' | '30' | 'end';

const SLEEP_OPTIONS: Array<{ value: SleepChoice; label: string }> = [
  { value: 'off', label: 'بلا' },
  { value: '15', label: '15 د' },
  { value: '30', label: '30 د' },
  { value: 'end', label: 'آخر السورة' },
];

function sleepChoice(s: AudioEngineSnapshot): SleepChoice {
  if (s.sleepTimerMode === 'end_of_surah') return 'end';
  if (s.sleepTimerMode === 'minutes') return s.sleepTimerRemainingSec > 15 * 60 ? '30' : '15';
  return 'off';
}

const Scrubber: React.FC<{ snapshot: AudioEngineSnapshot; onDark?: boolean }> = ({ snapshot, onDark }) => {
  const max = Math.max(1, snapshot.durationSec || 1);
  const value = Math.min(snapshot.currentTimeSec, max);
  return (
    <input
      type="range"
      dir="ltr"
      min={0}
      max={max}
      step={0.25}
      value={value}
      onChange={(e) => audioEngine.seekTo(Number(e.target.value))}
      aria-label="موضع التلاوة"
      aria-valuetext={`${formatClock(value)} من ${formatClock(snapshot.durationSec)}`}
      className="scrubber w-full min-w-0 flex-1"
      style={
        {
          '--pos': `${(value / max) * 100}%`,
          ...(onDark ? { '--scrub-rest': 'rgb(255 255 255 / 0.24)', '--scrub-ring': 'var(--ground)' } : {}),
        } as React.CSSProperties
      }
    />
  );
};

const PlayGlyph: React.FC<{ snapshot: AudioEngineSnapshot; className: string }> = ({ snapshot, className }) =>
  snapshot.status === 'loading' ? (
    <Spinner className={className} />
  ) : snapshot.isPlaying ? (
    <Pause className={cx(className, 'fill-current')} />
  ) : (
    <Play className={cx(className, 'fill-current')} />
  );

export const AudioPlayerBar: React.FC<AudioPlayerBarProps> = ({
  snapshot,
  currentMushafPage,
  onMushaf = false,
  onJumpToAudioPage,
  onOpenDrivingMode,
}) => {
  const [open, setOpen] = useState(false);
  const [rangeStart, setRangeStart] = useState(currentMushafPage);
  const [rangeEnd, setRangeEnd] = useState(Math.min(TOTAL_PAGES, currentMushafPage + 2));

  useEffect(() => {
    if (!open) return;
    setRangeStart(currentMushafPage);
    setRangeEnd(Math.min(TOTAL_PAGES, currentMushafPage + 2));
    // Reset only when the sheet opens, so typing is never overwritten while following along
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const offerPage =
    onMushaf && !snapshot.isPlaying && snapshot.status !== 'loading' && snapshot.pageNumber !== currentMushafPage;

  const errorText = snapshot.errorMessage
    ? arabicError(snapshot.errorMessage, 'لم تبدأ التلاوة. تحقق من اتصالك بالإنترنت، أو جرّب قارئاً آخر.')
    : null;

  const title = offerPage ? `تلاوة صفحة ${currentMushafPage}` : `سورة ${surahName(snapshot.surahNumber)}`;
  const pct = snapshot.durationSec > 0 ? (snapshot.currentTimeSec / snapshot.durationSec) * 100 : 0;
  const wirdLoopText = formatWirdLoopStatusAr(snapshot);

  const togglePlay = () => {
    if (offerPage) void audioEngine.playPage(currentMushafPage);
    else void audioEngine.togglePlayPause();
  };

  const playLabel = offerPage ? `شغّل صفحة ${currentMushafPage}` : snapshot.isPlaying ? 'إيقاف مؤقت' : 'تشغيل';

  return (
    <>
      <div
        role="region"
        aria-label="مشغل التلاوة"
        className="on-ground relative overflow-hidden rounded-2xl bg-ground text-on-ground shadow-float"
      >
        {errorText ? (
          <p role="alert" className="border-b border-white/10 px-4 py-2 text-xs leading-relaxed text-accent">
            {errorText}
          </p>
        ) : null}

        {snapshot.hifzEchoActive && snapshot.hifzEchoPhase === 'user_repeat' ? (
          <div className="border-b border-white/12 bg-accent px-3.5 py-2 text-on-accent">
            <div className="flex items-center justify-between gap-2">
              <span className="tabular inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold">
                <Mic className="size-3.5 shrink-0 animate-pulse" />
                <span className="truncate">
                  دورك الآن — ردّد الآية {snapshot.ayahNumber} •{' '}
                  {(snapshot.hifzEchoRemainingMs / 1000).toFixed(1)} ث / {(snapshot.hifzEchoTotalMs / 1000).toFixed(1)} ث
                </span>
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void audioEngine.replayCurrentHifzAyah()}
                  className="rounded-full bg-black/15 px-2 py-0.5 text-[11px] font-semibold hover:bg-black/25"
                >
                  أعد
                </button>
                <button
                  type="button"
                  onClick={() => audioEngine.skipCurrentHifzWait()}
                  className="rounded-full bg-black/15 px-2.5 py-0.5 text-[11px] font-semibold hover:bg-black/25"
                >
                  تخطي
                </button>
              </div>
            </div>
            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-black/20" dir="ltr">
              <div
                className="h-full rounded-full bg-on-accent transition-[width] duration-100 ease-linear"
                style={{
                  width: `${
                    snapshot.hifzEchoTotalMs > 0
                      ? Math.max(0, Math.min(100, (snapshot.hifzEchoRemainingMs / snapshot.hifzEchoTotalMs) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        ) : null}

        {snapshot.isNarratingTafsir && snapshot.activeTafsirNarration ? (
          <div className="border-b border-white/12 bg-primary px-3.5 py-2 text-on-primary">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-accent">
                <Volume2 className="size-3.5 shrink-0 animate-pulse" />
                <span className="truncate">
                  {snapshot.activeTafsirNarration.fromAyah === snapshot.activeTafsirNarration.toAyah
                    ? `يشرح الآية ${snapshot.activeTafsirNarration.fromAyah}`
                    : `يشرح الآيات ${snapshot.activeTafsirNarration.fromAyah}–${snapshot.activeTafsirNarration.toAyah}`}
                  {snapshot.activeTafsirNarration.hasStory ? ' • قصة وتفسير' : ' • التفسير الميسّر'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => audioEngine.skipCurrentNarration()}
                className="shrink-0 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-white/25"
              >
                تخطي
              </button>
            </div>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-white/90">
              {snapshot.activeTafsirNarration.text}
            </p>
          </div>
        ) : null}

        {wirdLoopText ? (
          <div className="tabular flex items-center justify-between gap-2 border-b border-white/10 bg-white/8 px-3.5 py-1.5 text-[11px] font-medium text-accent">
            <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
              <Repeat className="size-3.5 shrink-0" />
              <span className="truncate">{wirdLoopText}</span>
            </span>
            {snapshot.activeListeningContext ? (
              <span className="shrink-0 rounded-full bg-white/12 px-2 py-0.5 text-[10px] text-on-ground">
                {snapshot.activeListeningContext === 'recall'
                  ? 'استرجاع'
                  : snapshot.activeListeningContext === 'work'
                    ? 'أثناء العمل'
                    : 'القيادة'}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="flex h-15 items-center gap-1 ps-2 pe-1">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={playLabel}
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent hover:bg-accent-hover"
          >
            <PlayGlyph snapshot={snapshot} className="size-5" />
          </button>

          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={`${title}، افتح خيارات التلاوة`}
            className="flex h-full min-w-0 flex-1 items-center gap-2 ps-2 text-start active:scale-100! lg:max-w-72"
          >
            <span className="min-w-0 flex-1">
              <span className="tabular block truncate text-sm font-semibold">{title}</span>
              <span className="tabular mt-0.5 flex items-center gap-2 text-xs text-on-ground-2">
                <span className="truncate">
                  {offerPage
                    ? snapshot.reciter.nameAr
                    : `الآية ${snapshot.ayahNumber}، ${snapshot.reciter.nameAr}`}
                </span>
                {snapshot.hifzEchoActive ? (
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-accent/25 px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                    ترديد
                  </span>
                ) : null}
                {snapshot.isKhatmaMode ? (
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-white/12 px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                    الختمة
                  </span>
                ) : null}
                {snapshot.tafsirNarrationEnabled ? (
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-accent">
                    <MessageSquareText className="size-3.5" />
                    شرح
                  </span>
                ) : null}
                {snapshot.repeatCount !== 1 ? (
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-accent">
                    <Repeat className="size-3.5" />
                    {snapshot.repeatCount === 0 ? '∞' : snapshot.repeatCount}
                  </span>
                ) : null}
                {snapshot.sleepTimerMode !== 'off' ? (
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-accent">
                    <Moon className="size-3.5" />
                    {snapshot.sleepTimerMode === 'minutes' ? formatClock(snapshot.sleepTimerRemainingSec) : null}
                  </span>
                ) : null}
              </span>
            </span>
            <ChevronUp className="size-5 shrink-0 text-on-ground-2 lg:hidden" />
          </button>

          {/* Wide screens: full transport and scrubber in the bar */}
          <div className="hidden flex-1 items-center gap-3 px-4 lg:flex" dir="ltr">
            <IconButton
              label="الآية السابقة"
              onClick={() => void audioEngine.prevAyah()}
              className="text-white! hover:bg-white/12!"
            >
              <SkipBack className="size-5" />
            </IconButton>
            <IconButton
              label="الآية التالية"
              onClick={() => void audioEngine.nextAyah()}
              className="text-white! hover:bg-white/12!"
            >
              <SkipForward className="size-5" />
            </IconButton>
            <span className="tabular w-12 text-right text-xs text-on-ground-2">
              {formatClock(snapshot.currentTimeSec)}
            </span>
            <Scrubber snapshot={snapshot} onDark />
            <span className="tabular w-12 text-xs text-on-ground-2">{formatClock(snapshot.durationSec)}</span>
          </div>

          <div className="flex items-center lg:hidden">
            <IconButton
              label="ارجع آية"
              onClick={() => void audioEngine.prevAyah()}
              className="text-white! hover:bg-white/12!"
            >
              <ChevronRight className="size-5" />
            </IconButton>
            <IconButton
              label="قدّم آية"
              onClick={() => void audioEngine.nextAyah()}
              className="text-white! hover:bg-white/12!"
            >
              <ChevronLeft className="size-5" />
            </IconButton>
          </div>
          <span className="me-2 hidden lg:block">
            <Button variant="glass" size="sm" onClick={() => setOpen(true)}>
              خيارات التلاوة
            </Button>
          </span>
        </div>

        <div aria-hidden="true" dir="ltr" className="absolute inset-x-0 bottom-0 h-[3px] bg-white/12 lg:hidden">
          <div className="h-full bg-accent" style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
      </div>

      <Sheet open={open} onClose={() => setOpen(false)} title="خيارات التلاوة">
        <div className="space-y-6">
          {/* Now playing */}
          <div className="on-ground rounded-[1.5rem] bg-ground px-5 pt-6 pb-5 text-center text-on-ground">
            <p className="font-kufi text-3xl font-semibold">سورة {surahName(snapshot.surahNumber)}</p>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onJumpToAudioPage?.(snapshot.pageNumber);
              }}
              className="tabular mt-1.5 inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[13px] text-on-ground-2 hover:bg-white/10"
            >
              <BookOpen className="size-4" />
              الآية {snapshot.ayahNumber}، صفحة {snapshot.pageNumber}
            </button>

            {wirdLoopText ? (
              <p className="tabular mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3 py-1 text-xs font-medium text-accent">
                <Repeat className="size-3.5 shrink-0" />
                {wirdLoopText}
              </p>
            ) : null}

            <div className="mt-3" dir="ltr">
              <Scrubber snapshot={snapshot} onDark />
              <div className="tabular flex justify-between text-xs text-on-ground-2">
                <span>{formatClock(snapshot.currentTimeSec)}</span>
                <span>{formatClock(snapshot.durationSec)}</span>
              </div>
              <div className="mt-2 flex items-center justify-center gap-2.5">
                <IconButton
                  label="الآية السابقة"
                  className="text-white! hover:bg-white/12!"
                  onClick={() => void audioEngine.prevAyah()}
                >
                  <SkipBack className="size-6" />
                </IconButton>
                <IconButton
                  label="رجوع 10 ثوانٍ"
                  className="text-white! hover:bg-white/12!"
                  onClick={() => audioEngine.seekBy(-10)}
                >
                  <RotateCcw className="size-5" />
                </IconButton>
                <button
                  type="button"
                  onClick={() => void audioEngine.togglePlayPause()}
                  aria-label={snapshot.isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                  className="mx-1 flex size-16 items-center justify-center rounded-full bg-accent text-on-accent hover:bg-accent-hover"
                >
                  <PlayGlyph snapshot={snapshot} className="size-7" />
                </button>
                <IconButton
                  label="تقديم 10 ثوانٍ"
                  className="text-white! hover:bg-white/12!"
                  onClick={() => audioEngine.seekBy(10)}
                >
                  <RotateCw className="size-5" />
                </IconButton>
                <IconButton
                  label="الآية التالية"
                  className="text-white! hover:bg-white/12!"
                  onClick={() => void audioEngine.nextAyah()}
                >
                  <SkipForward className="size-6" />
                </IconButton>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2" dir="rtl">
                <Button
                  variant="glass"
                  size="sm"
                  icon={<ChevronRight className="size-4" />}
                  onClick={() => void audioEngine.prevAyah()}
                >
                  ارجع آية
                </Button>
                <Button
                  variant="glass"
                  size="sm"
                  onClick={() => void audioEngine.nextAyah()}
                >
                  قدّم آية
                  <ChevronLeft className="size-4" />
                </Button>
                <Button
                  variant="glass"
                  size="sm"
                  icon={<BookMarked className="size-4 text-accent" />}
                  onClick={() => {
                    const saved = khatmaService.savePosition(snapshot.surahNumber, snapshot.ayahNumber, {
                      reciterId: snapshot.reciter.id,
                    });
                    authService.scheduleAutoCloudSync();
                    toast(
                      `حُفظ مكان وقوفك في الختمة: سورة ${surahName(saved.surahNumber)} — الآية ${saved.ayahNumber} (ص ${saved.pageNumber}).`,
                    );
                  }}
                >
                  احفظ وقوفي للختمة
                </Button>
              </div>
            </div>
          </div>

          {errorText ? <Notice tone="warn">{errorText}</Notice> : null}

          <div className="space-y-4">
            <label className="block">
              <span className="mb-2 block text-sm font-medium">القارئ</span>
              <select
                value={snapshot.reciter.id}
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
            <div>
              <h3 className="mb-2 text-sm font-medium">التكرار</h3>
              <Segmented
                label="عدد مرات التكرار"
                value={snapshot.repeatCount}
                options={REPEAT_OPTIONS}
                onChange={(v) => audioEngine.setRepeatCount(v)}
              />
            </div>
            <div>
              <h3 className="mb-2 text-sm font-medium">السرعة</h3>
              <Segmented
                label="سرعة التلاوة"
                value={snapshot.playbackRate}
                options={SPEED_OPTIONS}
                onChange={(v) => audioEngine.setPlaybackRate(v)}
              />
            </div>
            <div>
              <h3 className="mb-2 text-sm font-medium">مؤقت النوم</h3>
              <Segmented
                label="مؤقت النوم"
                value={sleepChoice(snapshot)}
                options={SLEEP_OPTIONS}
                onChange={(v) => {
                  if (v === 'off') audioEngine.setSleepTimer('off');
                  else if (v === 'end') audioEngine.setSleepTimer('end_of_surah');
                  else audioEngine.setSleepTimer('minutes', Number(v));
                }}
              />
            </div>
          </div>

          <div className="card divide-y divide-line">
            <div className="space-y-2 p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium">أولوية التفسير الصوتي</h3>
                <span className="text-xs text-ink-2">
                  {snapshot.tafsirPriorityMode === 'with_tafsir' ? 'مع التفسير' : 'بدون تفسير'}
                </span>
              </div>
              <Segmented
                label="أولوية التفسير الصوتي"
                value={snapshot.tafsirPriorityMode}
                options={TAFSIR_PRIORITY_OPTIONS}
                onChange={(mode) => {
                  audioEngine.setTafsirPriorityMode(mode);
                  toast(
                    mode === 'with_tafsir'
                      ? 'تم ضبط الأولوية إلى: مع التفسير الصوتي.'
                      : 'تم ضبط الأولوية إلى: تلاوة فقط بدون تفسير.',
                  );
                }}
              />
              <p className="text-xs leading-relaxed text-ink-2">
                {snapshot.tafsirPriorityMode === 'with_tafsir'
                  ? 'يتوقف القارئ تلقائياً لنطق التفسير وسبب النزول ثم يكمل.'
                  : 'تلاوة صافية فقط — لن يشتغل التفسير تلقائياً أثناء الورد أو الختمة.'}
              </p>
            </div>
            {snapshot.tafsirPriorityMode === 'with_tafsir' || snapshot.tafsirNarrationEnabled ? (
              <div className="space-y-3 p-4">
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-ink-2">متى ينطق الشرح؟</span>
                  <Segmented
                    label="وتيرة الشرح الصوتي"
                    value={snapshot.tafsirNarrationFrequency}
                    options={TAFSIR_FREQ_OPTIONS}
                    onChange={(v) => audioEngine.setTafsirNarrationFrequency(v)}
                  />
                </div>
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-ink-2">سرعة صوت الشرح</span>
                  <Segmented
                    label="سرعة صوت الشرح"
                    value={snapshot.tafsirNarrationRate}
                    options={TAFSIR_RATE_OPTIONS}
                    onChange={(v) => audioEngine.setTafsirNarrationRate(v)}
                  />
                </div>
                {snapshot.isNarratingTafsir && snapshot.activeTafsirNarration ? (
                  <div className="rounded-xl bg-primary-soft p-3 text-xs leading-relaxed text-ink">
                    <div className="mb-1 flex items-center justify-between gap-2 font-semibold text-primary-ink">
                      <span>
                        {snapshot.activeTafsirNarration.storyTitleAr ||
                          `شرح الآية ${snapshot.activeTafsirNarration.fromAyah}`}
                      </span>
                      <Button size="sm" variant="ghost" onClick={() => audioEngine.skipCurrentNarration()}>
                        تخطي
                      </Button>
                    </div>
                    <p>{snapshot.activeTafsirNarration.text}</p>
                  </div>
                ) : (
                  <Button
                    variant="tonal"
                    size="sm"
                    icon={<Volume2 className="size-4" />}
                    onClick={() => {
                      void audioEngine.previewCurrentAyahNarration().then((ok) => {
                        if (!ok) toast('تعذر جلب تفسير الآية حالياً، تحقق من الاتصال.');
                      });
                    }}
                  >
                    جرّب صوت الشرح على الآية الحالية
                  </Button>
                )}
              </div>
            ) : null}
            <SwitchRow
              title="المصحف يتبع التلاوة"
              hint="تنقلب الصفحات وحدها مع القارئ"
              checked={snapshot.autoFollowMushaf}
              onChange={(v) => audioEngine.setAutoFollowMushaf(v)}
            />
          </div>

          <div>
            <h3 className="mb-2 text-sm font-medium">ماذا تسمع؟</h3>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                icon={<BookOpen className="size-4" />}
                onClick={() => void audioEngine.playPage(currentMushafPage)}
              >
                صفحة {currentMushafPage}
              </Button>
              <Button
                variant="outline"
                icon={<ScrollText className="size-4" />}
                onClick={() => void audioEngine.playSurah(snapshot.surahNumber, { mode: 'surah' })}
              >
                السورة كاملة
              </Button>
              <Button
                variant="outline"
                icon={<BookMarked className="size-4" />}
                onClick={() => {
                  setOpen(false);
                  void audioEngine.playKhatma();
                  toast('بدأ تشغيل الختمة الكاملة من آخر آية وقفت عندها.');
                }}
              >
                أكمل الختمة
              </Button>
              <Button
                variant="outline"
                icon={<Radio className="size-4" />}
                onClick={() => void audioEngine.playSurah(snapshot.surahNumber, { mode: 'continuous' })}
              >
                تلاوة متواصلة
              </Button>
              {onOpenDrivingMode ? (
                <Button
                  variant="outline"
                  icon={<Car className="size-4" />}
                  onClick={() => {
                    setOpen(false);
                    onOpenDrivingMode();
                  }}
                >
                  وضع القيادة
                </Button>
              ) : null}
            </div>

            <div className="card mt-2.5 p-4">
              <div className="flex gap-2.5">
                <NumberField label="من صفحة" value={rangeStart} min={1} max={TOTAL_PAGES} onChange={setRangeStart} />
                <NumberField label="إلى صفحة" value={rangeEnd} min={1} max={TOTAL_PAGES} onChange={setRangeEnd} />
              </div>
              <Button
                variant="tonal"
                className="mt-3 w-full"
                icon={<Play className="size-4 fill-current" />}
                onClick={() =>
                  void audioEngine.playPageRange(Math.min(rangeStart, rangeEnd), Math.max(rangeStart, rangeEnd))
                }
              >
                شغّل المقطع
              </Button>
            </div>
          </div>
        </div>
      </Sheet>
    </>
  );
};
