import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  BookMarked,
  BookOpen,
  CalendarCheck,
  CalendarPlus,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Flame,
  MessageSquareText,
  Mic,
  Pause,
  Play,
  Radio,
  RotateCcw,
  ScanText,
  SlidersHorizontal,
} from 'lucide-react';
import type { ReviewLogRecord, SrsCardRecord } from '../db/wirdiDb';
import { getHalfHizbMeta, TOTAL_HALF_HIZBS, type DailyHalfHizbSpan } from '../data/quranMeta';
import {
  advanceToNextHalfHizbDay,
  buildContinuousSchedule,
  commitCompletedDayIfAllDone,
  DAILY_REPEAT_OPTIONS,
  DAILY_UNIT_OPTIONS,
  DEFAULT_CONTINUOUS_PLAN,
  getAllPlanData,
  getDailyUnitListenCounts,
  getDailyUnitTimeProjection,
  getRemainingTodayRoundsSummary,
  resetPlanToBeginning,
  REVIEW_CADENCE_OPTIONS,
  REVIEW_REPEAT_OPTIONS,
  setDailyRepeatCount,
  setDailyUnitPace,
  setPlanHalfHizbPosition,
  setReviewCadence,
  setReviewRepeatCount,
  startNextDayNow,
  stepBackToPreviousHalfHizbDay,
  toggleDailySlotCompleted,
  type ContinuousPlanConfig,
  type DailyRepeatCount,
  type DailySlotTask,
  type ReviewCadence,
  type ReviewRepeatCount,
} from '../services/continuousPlan';
import { audioEngine, type AudioEngineSnapshot } from '../services/audioEngine';
import {
  getKhatmaProgressPercent,
  khatmaService,
  TOTAL_QURAN_AYAHS,
  type FullKhatmaState,
} from '../services/khatmaService';
import { RECITERS } from '../data/reciters';
import type { WirdiMemoryState } from '../services/memoryService';
import {
  downloadDailyTasksIcs,
  formatTime12hAr,
  getNextUpcomingTaskReminder,
  normalizeReminderConfig,
  parseTimeToMinutes,
  playGentleReminderChime,
  requestNotificationPermission,
  sendLocalNotification,
  SMART_DEFAULT_TASK_TIMES,
  TASK_SLOT_ORDER,
  type ReminderConfig,
} from '../services/reminderService';
import { countAr, DAYS, DAYS_AFTER, formatDuration, pageSpan, plain, surahName } from '../lib/format';
import { DayArc, useMinutesNow, type DayStation } from './DayArc';
import { KhatmaStrip } from './KhatmaStrip';
import { Button, cx, IconButton, Section, Sheet, toast } from './ui';

interface HomeDashboardProps {
  audioSnap: AudioEngineSnapshot;
  khatma: FullKhatmaState;
  memory: WirdiMemoryState;
  reminder: ReminderConfig;
  onUpdateReminder: (next: ReminderConfig) => void;
  onOpenMushafPage: (page: number, enableRecitationMode?: boolean) => void;
  onResumeFromMemory: () => void;
  onRestartFromBeginning: () => void;
  onOpenDrivingMode: () => void;
  onOpenFullSchedule: () => void;
  onOpenProgressLedger: () => void;
  onOpenTafsirAudio: () => void;
  onOpenFullKhatma: () => void;
  onOpenHifzEcho: () => void;
  onOpenSmartRecitation: () => void;
  refreshSignal: number;
  onPlanMutated: () => void;
}

const ALL_HALF_HIZB_CHOICES = Array.from({ length: TOTAL_HALF_HIZBS }, (_, i) => getHalfHizbMeta(i + 1));

/** "إعادة المقطع الجديد: نصف الحزب 1 (الحزب 1 — النصف الأول)" → without the technical suffix */
function shortTaskTitle(title: string): string {
  return plain(title.replace(/\s*\([^()]*\)\s*$/, ''));
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  audioSnap,
  khatma,
  reminder,
  onUpdateReminder,
  onOpenMushafPage,
  onRestartFromBeginning,
  onOpenDrivingMode,
  onOpenFullSchedule,
  onOpenProgressLedger,
  onOpenTafsirAudio,
  onOpenFullKhatma,
  onOpenHifzEcho,
  onOpenSmartRecitation,
  refreshSignal,
  onPlanMutated,
}) => {
  const [plan, setPlan] = useState<ContinuousPlanConfig>(DEFAULT_CONTINUOUS_PLAN);
  const [cards, setCards] = useState<SrsCardRecord[]>([]);
  const [logs, setLogs] = useState<ReviewLogRecord[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tuneOpen, setTuneOpen] = useState(false);
  const [todayGateOpen, setTodayGateOpen] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const now = useMinutesNow();

  const normalizedReminder = useMemo(() => normalizeReminderConfig(reminder), [reminder]);

  const reload = async () => {
    const data = await getAllPlanData();
    setPlan(data.plan);
    setCards(data.cards);
    setLogs(data.logs);
  };

  useEffect(() => {
    void reload();
  }, [refreshSignal, audioSnap.listenLogRevision]);

  const schedule = useMemo(
    () =>
      buildContinuousSchedule({
        plan,
        cards,
        logs,
        liveSessionListenSec: audioSnap.unflushedListenSec,
        liveListeningPage: audioSnap.isPlaying ? audioSnap.pageNumber : undefined,
        reciterMinPerHalfHizb: audioSnap.reciter.avgMinPerHalfHizb,
      }),
    [
      plan,
      cards,
      logs,
      audioSnap.unflushedListenSec,
      audioSnap.isPlaying,
      audioSnap.pageNumber,
      audioSnap.reciter.avgMinPerHalfHizb,
    ],
  );

  const nextReminder = useMemo(
    () => getNextUpcomingTaskReminder(normalizedReminder, schedule.dailySlotTasks),
    [normalizedReminder, schedule.dailySlotTasks],
  );

  const segment = schedule.todaySegment;
  const total = schedule.dailySlotTasks.length;
  const allDone = total > 0 && schedule.dailyCompletedCount === total;
  const remainingSummary = useMemo(() => getRemainingTodayRoundsSummary(schedule), [schedule]);
  const singleHalfMeta = useMemo(
    () => (segment.spanHalfHizbs === 1 ? getHalfHizbMeta(segment.startHalfHizb) : null),
    [segment.spanHalfHizbs, segment.startHalfHizb],
  );

  // Fix #6: Only show Hero button as "playing" when Today's Wird itself is active (not Khatma or Hifz!)
  const isPlayingTodayWird =
    audioSnap.isPlaying &&
    !audioSnap.isKhatmaMode &&
    !audioSnap.hifzEchoActive &&
    audioSnap.activeWirdHalfHizb?.startHalfHizb === segment.startHalfHizb;

  // Fix #3: Group today's new-segment repeats into 1 compact card + group each due review lesson into 1 compact card!
  const newSegmentTasks = useMemo(
    () => schedule.dailySlotTasks.filter((t) => t.stageBadgeAr.startsWith('اليوم الأول')),
    [schedule.dailySlotTasks],
  );

  const groupedReviewCards = useMemo(() => {
    const revTasks = schedule.dailySlotTasks.filter((t) => !t.stageBadgeAr.startsWith('اليوم الأول'));
    const groups = new Map<
      string,
      {
        key: string;
        title: string;
        stageBadge: string;
        startHalfHizb: number;
        spanHalfHizbs: DailyHalfHizbSpan;
        startPage: number;
        endPage: number;
        subtitle: string;
        estimatedMinPerPass: number;
        tasks: DailySlotTask[];
      }
    >();
    for (const t of revTasks) {
      const k = `${t.startHalfHizb}:${t.spanHalfHizbs}:${t.stageBadgeAr.replace(/\s*\(\d+\/\d+\)/, '')}`;
      const existing = groups.get(k);
      if (existing) {
        existing.tasks.push(t);
      } else {
        groups.set(k, {
          key: k,
          title: t.title.replace(/\s*\(\d+\/\d+\)/, ''),
          stageBadge: t.stageBadgeAr.replace(/\s*\(\d+\/\d+\)/, ''),
          startHalfHizb: t.startHalfHizb,
          spanHalfHizbs: t.spanHalfHizbs,
          startPage: t.startPage,
          endPage: t.endPage,
          subtitle: t.subtitle,
          estimatedMinPerPass: t.estimatedMin,
          tasks: [t],
        });
      }
    }
    return Array.from(groups.values());
  }, [schedule.dailySlotTasks]);

  // Auto-commit today's completion when all stations finish via real audio playback
  useEffect(() => {
    if (!allDone) return;
    let cancelled = false;
    void commitCompletedDayIfAllDone(plan, schedule).then((updated) => {
      if (!cancelled && updated) {
        setPlan(updated);
        onPlanMutated();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [allDone, plan, schedule, onPlanMutated]);

  const stations: DayStation[] = TASK_SLOT_ORDER.filter((slotId) =>
    schedule.dailySlotTasks.some((t) => t.slotId === slotId),
  ).map((slotId) => {
    const tasks = schedule.dailySlotTasks.filter((t) => t.slotId === slotId);
    return {
      slotId,
      minutes: parseTimeToMinutes(normalizedReminder.taskSlots[slotId].time),
      done: tasks.length > 0 && tasks.every((t) => t.completed),
    };
  });

  const handleToggleAllReminders = async () => {
    if (normalizedReminder.enabled) {
      onUpdateReminder({ ...normalizedReminder, enabled: false });
      toast('أوقفت تنبيهات المهام.');
      return;
    }
    const perm = await requestNotificationPermission();
    onUpdateReminder({ ...normalizedReminder, enabled: true });
    if (normalizedReminder.soundEnabled) playGentleReminderChime();
    if (perm === 'granted') {
      sendLocalNotification(
        'تنبيهات يُسر مفعّلة',
        TASK_SLOT_ORDER.map(
          (id) => `${SMART_DEFAULT_TASK_TIMES[id].labelAr} ${formatTime12hAr(normalizedReminder.taskSlots[id].time)}`,
        ).join('، '),
        'wirdi-enabled',
      );
      toast('التنبيهات مفعّلة لكل مهام اليوم.');
    } else {
      toast('ستظهر التنبيهات داخل التطبيق فقط. لتصلك على شاشة القفل أضفها إلى تقويم الهاتف.');
    }
  };

  const handlePlayToday = async () => {
    if (isPlayingTodayWird) {
      audioEngine.pause();
      return;
    }
    onOpenMushafPage(segment.startPage, false);
    await audioEngine.playHalfHizb(segment.startHalfHizb, segment.spanHalfHizbs);
  };

  const handleRecallMode = async () => {
    onOpenMushafPage(segment.startPage, true);
    await audioEngine.playHalfHizb(segment.startHalfHizb, segment.spanHalfHizbs, undefined, {
      autoLoop: true,
      listeningContext: 'recall',
      labelAr: segment.shortCodeAr,
    });
    toast(`بدأ تكرار ورد اليوم (${segment.shortCodeAr}) في وضع الاسترجاع.`);
  };

  const handleWorkMode = async () => {
    await audioEngine.playHalfHizb(segment.startHalfHizb, segment.spanHalfHizbs, undefined, {
      autoLoop: true,
      listeningContext: 'work',
      labelAr: segment.shortCodeAr,
    });
    toast(`يعمل ورد اليوم (${segment.shortCodeAr}) فقط مع الإعادة التلقائية.`);
  };

  const handleDrivingMode = async () => {
    onOpenDrivingMode();
    await audioEngine.playHalfHizb(segment.startHalfHizb, segment.spanHalfHizbs, undefined, {
      autoLoop: true,
      listeningContext: 'driving',
      labelAr: segment.shortCodeAr,
    });
  };

  const handleCompleteRemainingToday = async () => {
    setTodayGateOpen(false);
    if (remainingSummary.remainingNewSegmentRounds > 0) {
      await audioEngine.playHalfHizb(segment.startHalfHizb, segment.spanHalfHizbs, undefined, {
        repeatCount: remainingSummary.remainingNewSegmentRounds,
        labelAr: segment.shortCodeAr,
      });
      toast(`بدأ تشغيل باقي جولات اليوم (${remainingSummary.remainingLabelAr}) على ${segment.shortCodeAr}.`);
      return;
    }
    const firstReview = remainingSummary.remainingReviewTasks[0];
    if (firstReview) {
      await audioEngine.playHalfHizb(firstReview.startHalfHizb, firstReview.spanHalfHizbs, undefined, {
        repeatCount: 1,
        labelAr: shortTaskTitle(firstReview.title),
      });
      toast(`بدأ تشغيل المراجعة المتبقية: ${shortTaskTitle(firstReview.title)}.`);
    }
  };

  const handleContinueToNextDay = async () => {
    const updated = await startNextDayNow(plan, segment, remainingSummary.allCompleted);
    setPlan(updated);
    setTodayGateOpen(false);
    onPlanMutated();
    toast(
      remainingSummary.allCompleted
        ? 'تم فتح مهام اليوم التالي — بالتوفيق في وردك الجديد.'
        : 'تم الانتقال إلى مهام اليوم التالي.',
    );
  };

  const handleSelectUnit = async (span: DailyHalfHizbSpan) => {
    setPlan(await setDailyUnitPace(plan, span));
    onPlanMutated();
  };

  const handleSelectRepeats = async (count: DailyRepeatCount) => {
    setPlan(await setDailyRepeatCount(plan, count));
    toast(count === 2 ? 'تم ضبط التكرار اليومي إلى مرتين.' : `تم ضبط التكرار اليومي إلى ${count} مرات.`);
    onPlanMutated();
  };

  const handleSelectReviewRepeats = async (count: ReviewRepeatCount) => {
    setPlan(await setReviewRepeatCount(plan, count));
    toast(count === 1 ? 'تم ضبط المراجعة إلى مرة واحدة لكل درس مستحق.' : 'تم ضبط المراجعة إلى مرتين لكل درس مستحق.');
    onPlanMutated();
  };

  const handleSelectCadence = async (cadence: ReviewCadence) => {
    setPlan(await setReviewCadence(plan, cadence));
    toast(
      cadence === 'gradual'
        ? 'تم اعتماد الجدول المتدرج المريح (اليوم 1، 2، 7، 14، 30).'
        : 'تم اعتماد الجدول المكثّف (اليوم 1، 2، 4، 7، 14، 30).',
    );
    onPlanMutated();
  };

  const handlePlaySlot = async (task: DailySlotTask) => {
    onOpenMushafPage(task.startPage, task.listeningStyle === 'recall');
    await audioEngine.playHalfHizb(task.startHalfHizb, task.spanHalfHizbs);
  };

  // Fix #1: Check AND Uncheck freely with 1 tap!
  const handleToggleTask = async (task: DailySlotTask) => {
    setBusyId(task.id);
    try {
      const { plan: updated, completedNow, dayCompletedNow } = await toggleDailySlotCompleted(
        plan,
        task,
        audioSnap.reciter.id,
        schedule.dailySlotTasks,
      );
      setPlan(updated);
      await reload();
      if (dayCompletedNow) {
        toast('أتممت جميع جولات اليوم بحمد الله — ستفتح مهام اليوم التالي تلقائياً غداً.');
      } else if (!completedNow) {
        toast('تمت إزالة علامة الإنجاز عن هذه الجولة.');
      }
      onPlanMutated();
    } finally {
      setBusyId(null);
    }
  };

  // Fix #2: Easy direct jump to ANY Half-Hizb 1..120 or clean step +/-
  const handleJumpToHalfHizb = async (targetHalfHizb: number) => {
    const updated = await setPlanHalfHizbPosition(plan, targetHalfHizb);
    setPlan(updated);
    onPlanMutated();
    const meta = getHalfHizbMeta(targetHalfHizb);
    toast(`تم ضبط موضعك إلى نصف حزب ${meta.halfHizbNumber} (${meta.surahRangeAr} • ص ${meta.startPage}–${meta.endPage}).`);
  };

  const handleShiftSegment = async (dir: 1 | -1) => {
    setPlan(dir === 1 ? await advanceToNextHalfHizbDay(plan) : await stepBackToPreviousHalfHizbDay(plan));
    onPlanMutated();
  };

  const handleRestartAll = async () => {
    setPlan(await resetPlanToBeginning(plan, new Date(), true));
    onRestartFromBeginning();
    setConfirmRestart(false);
    setTuneOpen(false);
    toast('بدأت الخطة من أول سورة البقرة.');
    onPlanMutated();
  };

  const newDoneCount = newSegmentTasks.filter((t) => t.completed).length;
  const newAllDone = newSegmentTasks.length > 0 && newDoneCount === newSegmentTasks.length;
  const totalNewMin = newSegmentTasks.reduce((s, t) => s + t.estimatedMin, 0);
  const reviewCountToday = schedule.dailySlotTasks.length - newSegmentTasks.length;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start lg:gap-8">
      <div className="min-w-0 space-y-6">
        {/* Hero: Today's Wird */}
        <section
          aria-labelledby="today-title"
          className="on-ground overflow-hidden rounded-[1.75rem] bg-ground text-on-ground shadow-float"
        >
          <DayArc now={now} stations={stations} />

          <div className="px-5 pt-2 pb-5 sm:px-7 sm:pb-7">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 id="today-title" className="font-kufi text-[2rem] leading-tight font-semibold sm:text-4xl">
                    {segment.shortCodeAr}
                  </h1>
                  <span className="tabular rounded-full bg-white/14 px-2.5 py-0.5 text-xs font-semibold text-accent">
                    اليوم {schedule.journeyDayNumber}
                  </span>
                </div>

                {/* Fix #8: Clean 2-line hierarchy instead of cramped bullet soup */}
                <button
                  type="button"
                  onClick={() => setTuneOpen(true)}
                  className="mt-1.5 block text-start text-sm leading-relaxed text-on-ground hover:underline"
                >
                  {singleHalfMeta
                    ? `الحزب ${singleHalfMeta.hizbNumber} — ${singleHalfMeta.halfInHizb === 1 ? 'النصف الأول' : 'النصف الثاني'}`
                    : plain(segment.labelAr)}{' '}
                  <span className="text-on-ground-2">
                    • {plain(segment.surahRangeAr)} ({pageSpan(segment.startPage, segment.endPage)})
                  </span>
                </button>

                <div className="tabular mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-on-ground-2">
                    {audioSnap.reciter.nameAr}
                  </span>
                  <span className="rounded-full bg-white/12 px-2.5 py-0.5 font-medium text-on-ground">
                    {total} {total <= 10 ? 'جولات' : 'جولة'} اليوم ({schedule.dayOneRepeats} جديد
                    {reviewCountToday > 0 ? ` + ${reviewCountToday} مراجعة` : ''})
                  </span>
                </div>

                {schedule.continuationNoticeAr ? (
                  <p className="mt-2 rounded-xl bg-white/10 px-3 py-1.5 text-xs leading-relaxed text-on-ground">
                    {schedule.continuationNoticeAr}
                  </p>
                ) : null}
                {schedule.dayGateMessageAr ? (
                  <p
                    className={cx(
                      'mt-2 rounded-xl px-3 py-1.5 text-xs leading-relaxed',
                      schedule.dayGateStatus === 'carried_over'
                        ? 'bg-accent/25 font-medium text-on-ground'
                        : 'bg-white/12 text-on-ground',
                    )}
                  >
                    {schedule.dayGateMessageAr}
                  </p>
                ) : null}
              </div>

              <Button
                variant="glass"
                size="sm"
                icon={<SlidersHorizontal className="size-4" />}
                onClick={() => setTuneOpen(true)}
              >
                ضبط الورد
              </Button>
            </div>

            <div className="mt-5 grid grid-cols-[1fr_auto] gap-2.5">
              <Button
                variant="accent"
                size="lg"
                onClick={() => void handlePlayToday()}
                icon={
                  isPlayingTodayWird ? (
                    <Pause className="size-5 fill-current" />
                  ) : (
                    <Play className="size-5 fill-current" />
                  )
                }
              >
                {isPlayingTodayWird ? 'أوقف ورد اليوم' : 'شغّل ورد اليوم'}
              </Button>
              <Button
                variant="glass"
                size="lg"
                className="px-5"
                icon={<BookOpen className="size-5" />}
                onClick={() => onOpenMushafPage(segment.startPage, false)}
              >
                اقرأ
              </Button>
            </div>

            <button
              type="button"
              onClick={() => setTodayGateOpen(true)}
              className="mt-2.5 flex w-full items-center justify-between gap-2 rounded-2xl bg-white/10 px-4 py-2.5 text-start text-sm text-on-ground hover:bg-white/16"
            >
              <span className="inline-flex min-w-0 items-center gap-2">
                <CalendarCheck className="size-4 shrink-0 text-accent" />
                <span className="font-semibold">اليوم {schedule.journeyDayNumber}</span>
                <span className="tabular truncate text-xs text-on-ground-2">
                  • {remainingSummary.remainingLabelAr}
                </span>
              </span>
              <ChevronLeft className="size-4 shrink-0 text-on-ground-2" />
            </button>

            <div className="tabular mt-4 flex items-center justify-between gap-3 text-[13px] text-on-ground-2">
              <p>
                {allDone
                  ? schedule.todayListenedMin > 0
                    ? `أتممت ورد اليوم (${formatDuration(schedule.todayListenedMin)} استماع فعلي)، تقبّل الله.`
                    : 'أتممت ورد اليوم كاملاً، تقبّل الله.'
                  : schedule.todayListenedMin > 0
                    ? schedule.dailyRemainingMin === 0
                      ? `استمعت اليوم ${formatDuration(schedule.todayListenedMin)}${
                          schedule.dailyExtraMin > 0
                            ? ` (+${formatDuration(schedule.dailyExtraMin)} تثبيت إضافي)`
                            : ' — أتممت وقت ورد اليوم'
                        }.`
                      : `استمعت اليوم ${formatDuration(schedule.todayListenedMin)}، وبقي نحو ${formatDuration(schedule.dailyRemainingMin)}.`
                    : `أنجزت ${schedule.dailyCompletedCount} من ${total}، وبقي نحو ${formatDuration(schedule.dailyRemainingMin)}.`}
              </p>
              {schedule.streakDays > 0 ? (
                <span className="inline-flex shrink-0 items-center gap-1 font-medium text-on-ground">
                  <Flame className="size-4 text-accent" />
                  سلسلة {countAr(schedule.streakDays, DAYS_AFTER)}
                </span>
              ) : null}
            </div>
          </div>
        </section>

        {/* Fix #1, #3, #9: Compact, Grouped, Undo-able Today's Stations (NO 8-row wall!) */}
        <Section
          title="محطات اليوم"
          hint={
            allDone
              ? 'مكتملة — اضغط على أي رقم لإزالة الصح أو تعديله، وتفتح مهام الغد تلقائياً'
              : normalizedReminder.enabled && nextReminder
                ? `التنبيه التالي ${nextReminder.slotLabelAr} (${nextReminder.formattedTimeAr}) • اضغط على أي رقم لتسجيل أو إزالة الصح`
                : 'اضغط على أي رقم جولة لتسجيل الإنجاز أو إزالة الصح'
          }
          action={
            <Button
              variant="ghost"
              size="sm"
              icon={normalizedReminder.enabled ? <Bell className="size-4" /> : <BellOff className="size-4" />}
              onClick={() => void handleToggleAllReminders()}
              aria-pressed={normalizedReminder.enabled}
            >
              {normalizedReminder.enabled ? 'التنبيهات مفعّلة' : 'فعّل التنبيهات'}
            </Button>
          }
        >
          <div className="space-y-3">
            {/* Card 1: Today's New Segment — ALL 2..5 repeats grouped cleanly into 1 card with toggleable round pills! */}
            <div className={cx('card p-4 transition-colors', newAllDone && 'border-primary/40 bg-primary-soft/35')}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary-ink">
                      المقطع الجديد
                    </span>
                    <span className="tabular text-xs text-ink-2">
                      {newDoneCount} / {newSegmentTasks.length} جولات • {formatDuration(totalNewMin)}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-base font-semibold">
                    {segment.shortCodeAr}
                    {singleHalfMeta
                      ? ` — الحزب ${singleHalfMeta.hizbNumber} (${singleHalfMeta.halfInHizb === 1 ? 'النصف الأول' : 'النصف الثاني'})`
                      : ''}
                  </h3>
                  <p className="tabular mt-0.5 text-xs text-ink-2">
                    {plain(segment.surahRangeAr)} • {pageSpan(segment.startPage, segment.endPage)}
                  </p>
                </div>
                <IconButton
                  label={`شغّل المقطع الجديد: ${segment.shortCodeAr}`}
                  onClick={() => {
                    const firstPending = newSegmentTasks.find((t) => !t.completed) ?? newSegmentTasks[0];
                    if (firstPending) void handlePlaySlot(firstPending);
                  }}
                  className="bg-primary-soft text-primary-ink"
                >
                  <Play className="size-4 fill-current" />
                </IconButton>
              </div>

              {/* Interactive check / uncheck round pills */}
              <div className="mt-3.5 flex flex-wrap gap-2" role="group" aria-label="جولات المقطع الجديد">
                {newSegmentTasks.map((task, idx) => (
                  <button
                    key={task.id}
                    type="button"
                    disabled={busyId === task.id}
                    aria-pressed={task.completed}
                    aria-label={
                      task.completed
                        ? `إزالة الصح من الجولة ${idx + 1} (${task.slotLabelAr})`
                        : `تأكيد إنجاز الجولة ${idx + 1} (${task.slotLabelAr})`
                    }
                    onClick={() => void handleToggleTask(task)}
                    className={cx(
                      'tabular inline-flex min-h-10 flex-1 basis-[calc(20%-0.5rem)] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors',
                      task.completed
                        ? 'border-primary bg-primary text-on-primary'
                        : 'border-line-strong bg-canvas text-ink hover:border-primary hover:bg-primary-soft',
                    )}
                  >
                    {task.completed ? <Check className="size-3.5 stroke-[3]" /> : null}
                    <span>{idx + 1}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Cards 2+: Due Spaced-Repetition Reviews — 1 compact card per due review lesson! */}
            {groupedReviewCards.length > 0 ? (
              <div className="space-y-2.5">
                {groupedReviewCards.map((revGroup) => {
                  const revDone = revGroup.tasks.filter((t) => t.completed).length;
                  const revAllDone = revDone === revGroup.tasks.length;
                  return (
                    <div
                      key={revGroup.key}
                      className={cx(
                        'card flex flex-col gap-3 p-4 transition-colors',
                        revAllDone && 'border-primary/40 bg-primary-soft/35',
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-ink">
                              {revGroup.stageBadge}
                            </span>
                            <span className="tabular text-xs text-ink-2">
                              {revGroup.tasks.length === 1
                                ? `مرة واحدة • ${formatDuration(revGroup.estimatedMinPerPass)}`
                                : `${revDone}/${revGroup.tasks.length} • ${formatDuration(revGroup.estimatedMinPerPass * revGroup.tasks.length)}`}
                            </span>
                          </div>
                          <p
                            className={cx(
                              'mt-1 text-sm font-semibold',
                              revAllDone && 'text-ink-2 line-through decoration-1',
                            )}
                          >
                            {plain(revGroup.title)}
                          </p>
                          <p className="tabular mt-0.5 text-xs text-ink-2">
                            {plain(revGroup.subtitle)}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <IconButton
                            label={`شغّل: ${plain(revGroup.title)}`}
                            onClick={() => void handlePlaySlot(revGroup.tasks[0])}
                            className="bg-primary-soft text-primary-ink"
                          >
                            <Play className="size-4 fill-current" />
                          </IconButton>
                          {revGroup.tasks.length === 1 ? (
                            <button
                              type="button"
                              disabled={busyId === revGroup.tasks[0].id}
                              aria-pressed={revGroup.tasks[0].completed}
                              aria-label={
                                revGroup.tasks[0].completed
                                  ? `إزالة الصح عن: ${plain(revGroup.title)}`
                                  : `تأكيد إنجاز: ${plain(revGroup.title)}`
                              }
                              onClick={() => void handleToggleTask(revGroup.tasks[0])}
                              className={cx(
                                'flex size-10 items-center justify-center rounded-xl border-2 transition-colors',
                                revGroup.tasks[0].completed
                                  ? 'border-primary bg-primary text-on-primary'
                                  : 'border-line-strong bg-canvas text-transparent hover:border-primary hover:text-primary',
                              )}
                            >
                              <Check className="size-4 stroke-[3]" />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {revGroup.tasks.length > 1 ? (
                        <div className="flex gap-2" role="group" aria-label={`جولات ${plain(revGroup.title)}`}>
                          {revGroup.tasks.map((t, idx) => (
                            <button
                              key={t.id}
                              type="button"
                              disabled={busyId === t.id}
                              aria-pressed={t.completed}
                              onClick={() => void handleToggleTask(t)}
                              className={cx(
                                'tabular inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors',
                                t.completed
                                  ? 'border-primary bg-primary text-on-primary'
                                  : 'border-line-strong bg-canvas text-ink hover:border-primary hover:bg-primary-soft',
                              )}
                            >
                              {t.completed ? <Check className="size-3.5 stroke-[3]" /> : null}
                              <span>المراجعة {idx + 1}</span>
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-2xl bg-canvas px-4 py-3 text-xs leading-relaxed text-ink-2">
                اليوم الأول للخطة — لا توجد مراجعات سابقة بعد. من اليوم الثاني تُضاف مراجعة درس الأمس (+
                {schedule.reviewRepeats}) تلقائياً، وبعد أسبوع تُضاف مراجعة أول درس.
              </p>
            )}
          </div>

          <Button
            variant="ghost"
            size="sm"
            className="mt-2"
            icon={<CalendarPlus className="size-4" />}
            onClick={() => {
              downloadDailyTasksIcs(normalizedReminder);
              toast('نزّلت ملف التقويم. افتحه لتضيف التنبيهات اليومية إلى هاتفك.');
            }}
          >
            أضف التنبيهات إلى تقويم الهاتف
          </Button>
        </Section>
      </div>

      <div className="min-w-0 space-y-6">
        {/* Fix #5: ONE unified Full-Quran Khatma bookmark card (removed duplicate "توقفت عند" card!) */}
        <section
          aria-labelledby="full-khatma-card-title"
          className="card space-y-3.5 p-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-primary-ink">
                <BookMarked className="size-4 shrink-0" />
                <h2 id="full-khatma-card-title">الختمة الكاملة #{khatma.khatmaNumber}</h2>
                <span className="tabular text-ink-2">
                  • {getKhatmaProgressPercent(khatma.surahNumber, khatma.ayahNumber)}%
                </span>
              </div>
              <p className="font-kufi mt-1 truncate text-xl font-semibold">
                سورة {surahName(khatma.surahNumber)}
              </p>
              <p className="tabular mt-0.5 text-[13px] text-ink-2">
                توقفت عند الآية {khatma.ayahNumber} • صفحة {khatma.pageNumber} • الجزء {khatma.juzNumber}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={onOpenFullKhatma}>
              التفاصيل
              <ChevronLeft className="size-4" />
            </Button>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-sunken" dir="rtl">
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{
                width: `${Math.max(1.5, (khatma.globalAyahIndex / TOTAL_QURAN_AYAHS) * 100)}%`,
              }}
            />
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              className="flex-1"
              icon={
                audioSnap.isKhatmaMode && audioSnap.isPlaying ? (
                  <Pause className="size-4 fill-current" />
                ) : (
                  <Play className="size-4 fill-current" />
                )
              }
              onClick={() => {
                if (audioSnap.isKhatmaMode && audioSnap.isPlaying) {
                  audioEngine.pause();
                  const cur = khatmaService.getState();
                  toast(`حُفظ مكان وقوفك: سورة ${surahName(cur.surahNumber)} — الآية ${cur.ayahNumber} لتكمل منها لاحقاً.`);
                } else {
                  void audioEngine.playKhatma(khatma.surahNumber, khatma.ayahNumber);
                }
              }}
            >
              {audioSnap.isKhatmaMode && audioSnap.isPlaying ? 'إيقاف الختمة' : 'أكمل الختمة'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={khatma.surahNumber === 1 && khatma.ayahNumber === 1}
              icon={<ChevronRight className="size-4" />}
              onClick={() => {
                if (audioSnap.isKhatmaMode) {
                  void audioEngine.prevAyah();
                } else {
                  const { state } = khatmaService.stepPrevAyah();
                  toast(`رجعت إلى ${surahName(state.surahNumber)} — الآية ${state.ayahNumber}`);
                }
              }}
            >
              ارجع آية
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (audioSnap.isKhatmaMode) {
                  void audioEngine.nextAyah();
                } else {
                  const { state } = khatmaService.stepNextAyah();
                  toast(`تقدّمت إلى ${surahName(state.surahNumber)} — الآية ${state.ayahNumber}`);
                }
              }}
            >
              قدّم آية
              <ChevronLeft className="size-4" />
            </Button>
          </div>
        </section>

        {/* Fix #7: Compact, scannable 3-column listening modes + 3-column Hifz/Tafsir tools */}
        <Section title="طرق الاستماع للورد" hint={`تكرّر ${segment.shortCodeAr} تلقائياً`}>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'استرجاع', hint: 'مع إخفاء النص', icon: <EyeOff className="size-5" />, onClick: () => void handleRecallMode() },
              { label: 'أثناء العمل', hint: 'إعادة تلقائية', icon: <Radio className="size-5" />, onClick: () => void handleWorkMode() },
              { label: 'القيادة', hint: 'أزرار كبيرة', icon: <Car className="size-5" />, onClick: () => void handleDrivingMode() },
            ].map((m) => (
              <button
                key={m.label}
                type="button"
                onClick={m.onClick}
                className="card flex flex-col items-start gap-1 p-3 text-start hover:bg-primary-soft"
              >
                <span className="mb-1 text-primary">{m.icon}</span>
                <span className="text-sm font-semibold">{m.label}</span>
                <span className="text-[11px] leading-snug text-ink-2">{m.hint}</span>
              </button>
            ))}
          </div>
        </Section>

        <Section title="أدوات الحفظ والتدبّر">
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onOpenSmartRecitation}
              className="card flex flex-col items-start gap-1 p-3 text-start hover:bg-primary-soft"
            >
              <span className="mb-1 text-primary">
                <ScanText className="size-5" />
              </span>
              <span className="text-xs font-semibold leading-snug">التسميع الذكي</span>
              <span className="text-[11px] leading-snug text-ink-2">كلمة بكلمة</span>
            </button>

            <button
              type="button"
              onClick={onOpenHifzEcho}
              className={cx(
                'card flex flex-col items-start gap-1 p-3 text-start hover:bg-primary-soft',
                audioSnap.hifzEchoActive && 'border-primary bg-primary-soft',
              )}
            >
              <span className="mb-1 text-accent-ink">
                <Mic className="size-5" />
              </span>
              <span className="text-xs font-semibold leading-snug">الحفظ والترديد</span>
              <span className="text-[11px] leading-snug text-ink-2">نفس وقت الآية</span>
            </button>

            <button
              type="button"
              onClick={onOpenTafsirAudio}
              className={cx(
                'card flex flex-col items-start gap-1 p-3 text-start hover:bg-primary-soft',
                audioSnap.tafsirPriorityMode === 'with_tafsir' && 'border-primary bg-primary-soft',
              )}
            >
              <span className="mb-1 text-primary">
                <MessageSquareText className="size-5" />
              </span>
              <span className="text-xs font-semibold leading-snug">الشرح الصوتي</span>
              <span className="text-[11px] leading-snug text-ink-2">
                {audioSnap.tafsirPriorityMode === 'with_tafsir' ? 'مفعّل ✓' : 'تفسير وقصص'}
              </span>
            </button>
          </div>
        </Section>

        {/* Fix #5: Renamed clearly to "تقدّم خطة الورد" so it never collides with "الختمة الكاملة #1" */}
        <Section
          title={`تقدّم خطة الورد (الدورة ${schedule.khatmaCycle})`}
          action={
            <Button variant="ghost" size="sm" onClick={onOpenFullSchedule}>
              الخطة كاملة
              <ChevronLeft className="size-4" />
            </Button>
          }
        >
          <div className="card p-4">
            <KhatmaStrip segment={segment} percent={schedule.khatmaPercent} />
            <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3.5 text-[13px]">
              <div>
                <dt className="text-ink-2">هذا الأسبوع</dt>
                <dd className="tabular mt-0.5 font-semibold">
                  {schedule.weekListenedMin > 0 ? (
                    <>
                      <span>استمعت {formatDuration(schedule.weekListenedMin)}</span>
                      <span className="block text-xs font-normal text-ink-2">
                        بقي {formatDuration(schedule.weeklyRemainingMin)}
                      </span>
                    </>
                  ) : (
                    <span>بقي {formatDuration(schedule.weeklyRemainingMin)}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-ink-2">هذا الشهر</dt>
                <dd className="tabular mt-0.5 font-semibold">
                  {schedule.monthListenedMin > 0 ? (
                    <>
                      <span>استمعت {formatDuration(schedule.monthListenedMin)}</span>
                      <span className="block text-xs font-normal text-ink-2">
                        بقي {formatDuration(schedule.monthlyRemainingMin)}
                      </span>
                    </>
                  ) : (
                    <span>بقي {formatDuration(schedule.monthlyRemainingMin)}</span>
                  )}
                </dd>
              </div>
            </dl>
          </div>
        </Section>
      </div>

      {/* Today check: Continue to next day OR finish remaining rounds according to plan */}
      <Sheet
        open={todayGateOpen}
        onClose={() => setTodayGateOpen(false)}
        title={remainingSummary.allCompleted ? 'أتممت جولات اليوم' : 'هل تتابع أم تكمل اليوم؟'}
      >
        {remainingSummary.allCompleted ? (
          <div className="space-y-4">
            <div className="rounded-2xl bg-primary-soft p-4">
              <p className="text-sm font-semibold text-primary-ink">
                أتممت جميع جولات اليوم ({remainingSummary.totalPlannedTasks}/{remainingSummary.totalPlannedTasks}) بحمد الله
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-2">
                مهام اليوم التالي تفتح تلقائياً غداً، أو يمكنك البدء بها الآن مباشرة.
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <Button size="lg" onClick={() => void handleContinueToNextDay()}>
                ابدأ اليوم التالي الآن
              </Button>
              <Button
                variant="outline"
                size="lg"
                icon={<Play className="size-4 fill-current" />}
                onClick={() => {
                  setTodayGateOpen(false);
                  void audioEngine.playHalfHizb(segment.startHalfHizb, segment.spanHalfHizbs, undefined, {
                    repeatCount: 1,
                    labelAr: segment.shortCodeAr,
                  });
                }}
              >
                استمع جولة إضافية لورد اليوم ({segment.shortCodeAr})
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl bg-accent-soft p-4">
              <p className="text-sm font-semibold text-ink">
                لم تُكمل جولات اليوم بعد — هل تتابع لليوم التالي أم تكمل باقي جولاتك؟
              </p>
              <p className="tabular mt-1 text-xs leading-relaxed text-ink-2">
                خطتك: {schedule.unitOption.labelAr} • {schedule.dayOneRepeats} مرات يومياً ({remainingSummary.remainingLabelAr} • نحو{' '}
                {formatDuration(remainingSummary.remainingMinutes)})
              </p>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold text-ink-2">
                باقي جولات الاستماع اليوم ({remainingSummary.remainingTasks.length})
              </h3>
              <ul className="card divide-y divide-line overflow-hidden">
                {remainingSummary.remainingTasks.map((task) => (
                  <li key={task.id} className="flex items-center gap-3 px-3.5 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{shortTaskTitle(task.title)}</p>
                      <p className="tabular text-xs text-ink-2">
                        {task.slotLabelAr} • {formatDuration(task.estimatedMin)}
                      </p>
                    </div>
                    <IconButton
                      label={`شغّل: ${shortTaskTitle(task.title)}`}
                      onClick={() => {
                        setTodayGateOpen(false);
                        void handlePlaySlot(task);
                      }}
                      className="bg-primary-soft text-primary-ink"
                    >
                      <Play className="size-4 fill-current" />
                    </IconButton>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-2.5">
              <Button
                size="lg"
                icon={<Play className="size-4 fill-current" />}
                onClick={() => void handleCompleteRemainingToday()}
              >
                أكمل باقي جولات الاستماع ({remainingSummary.remainingLabelAr})
              </Button>
              <Button variant="outline" size="lg" onClick={() => void handleContinueToNextDay()}>
                المتابعة والانتقال لليوم التالي
              </Button>
            </div>
          </div>
        )}
      </Sheet>

      {/* Tune today's wird — Fix #2, #4, #10 */}
      <Sheet
        open={tuneOpen}
        onClose={() => {
          setTuneOpen(false);
          setConfirmRestart(false);
        }}
        title="ضبط الورد وموضعك"
      >
        <div className="space-y-6">
          {/* Fix #2: Direct, Easy Half-Hizb Picker at the TOP of Tune Wird! */}
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <label htmlFor="direct-half-hizb-select" className="text-sm font-medium">
                موضعك الحالي (اختر نصف الحزب مباشرة)
              </label>
              <span className="tabular text-[11px] text-ink-2">
                {segment.shortCodeAr} • {pageSpan(segment.startPage, segment.endPage)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <IconButton
                label="نصف الحزب السابق"
                disabled={segment.startHalfHizb <= 1}
                onClick={() => void handleShiftSegment(-1)}
                className="border border-line bg-surface"
              >
                <ChevronRight className="size-5" />
              </IconButton>
              <select
                id="direct-half-hizb-select"
                value={segment.startHalfHizb}
                onChange={(e) => void handleJumpToHalfHizb(Number(e.target.value))}
                className="field min-w-0 flex-1 text-sm"
              >
                {ALL_HALF_HIZB_CHOICES.map((hh) => (
                  <option key={hh.halfHizbNumber} value={hh.halfHizbNumber}>
                    نصف حزب {hh.halfHizbNumber} (حزب {hh.hizbNumber} — {hh.halfInHizb === 1 ? 'نصف 1' : 'نصف 2'}) •{' '}
                    {plain(hh.surahRangeAr)} ص {hh.startPage}–{hh.endPage}
                  </option>
                ))}
              </select>
              <IconButton
                label="نصف الحزب التالي"
                onClick={() => void handleShiftSegment(1)}
                className="border border-line bg-surface"
              >
                <ChevronLeft className="size-5" />
              </IconButton>
            </div>
          </div>

          {/* Reciter selector */}
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <label htmlFor="tune-reciter-select" className="text-sm font-medium">
                القارئ
              </label>
              <span className="tabular text-[11px] text-ink-2">
                ~{Math.round(audioSnap.reciter.avgMinPerHalfHizb)} د / نصف حزب
              </span>
            </div>
            <select
              id="tune-reciter-select"
              value={audioSnap.reciter.id}
              onChange={(e) => {
                void audioEngine.switchReciter(e.target.value);
                toast('تم تغيير القارئ وتحديث متوسط الأوقات تلقائياً.');
              }}
              className="field w-full"
            >
              {RECITERS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nameAr} (~{Math.round(r.avgMinPerHalfHizb)} د / نصف حزب)
                </option>
              ))}
            </select>
          </div>

          {/* Daily Repeat Count + Review Repeat Count + Cadence + Clear Visual Formula (#4 & #10) */}
          {(() => {
            const listenCounts = getDailyUnitListenCounts(
              schedule.dayOneRepeats,
              schedule.reviewRepeats,
              schedule.reviewCadence,
            );
            const r = schedule.reviewRepeats;
            const n = schedule.dayOneRepeats;
            const gradual = schedule.reviewCadence === 'gradual';
            return (
              <>
                <div>
                  <div className="mb-2 flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-medium">تكرار المقطع الجديد يومياً</h3>
                    <span className="tabular text-[11px] text-ink-2">
                      بحد أقصى {listenCounts.afterMonthListens} جولات/يوم بعد شهر
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2" role="group" aria-label="عدد التكرار في اليوم">
                    {DAILY_REPEAT_OPTIONS.map((opt) => {
                      const active = schedule.dayOneRepeats === opt.count;
                      const c = getDailyUnitListenCounts(opt.count, schedule.reviewRepeats, schedule.reviewCadence);
                      return (
                        <button
                          key={opt.count}
                          type="button"
                          aria-pressed={active}
                          onClick={() => void handleSelectRepeats(opt.count)}
                          className={cx(
                            'tabular flex flex-col items-center justify-center rounded-2xl border px-2 py-2.5 text-center transition-colors',
                            active
                              ? 'border-primary bg-primary-soft font-semibold text-primary-ink'
                              : 'border-line bg-surface text-ink hover:bg-canvas',
                          )}
                        >
                          <span className="text-sm font-semibold">{opt.shortLabelAr}</span>
                          <span className="mt-0.5 text-[10px] text-ink-2">بعد أسبوع {c.afterWeekListens}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-medium">تكرار كل مراجعة مستحقة</h3>
                    <span className="tabular text-[11px] text-ink-2">
                      اليوم 2: {n}+{r}={n + r}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="تكرار كل مراجعة مستحقة">
                    {REVIEW_REPEAT_OPTIONS.map((opt) => {
                      const active = schedule.reviewRepeats === opt.count;
                      const c = getDailyUnitListenCounts(schedule.dayOneRepeats, opt.count, schedule.reviewCadence);
                      return (
                        <button
                          key={opt.count}
                          type="button"
                          aria-pressed={active}
                          onClick={() => void handleSelectReviewRepeats(opt.count)}
                          className={cx(
                            'flex flex-col items-start rounded-2xl border px-3 py-2 text-start transition-colors',
                            active
                              ? 'border-primary bg-primary-soft font-semibold text-primary-ink'
                              : 'border-line bg-surface text-ink hover:bg-canvas',
                          )}
                        >
                          <span className="text-xs font-semibold">{opt.labelAr}</span>
                          <span className="tabular mt-0.5 text-[10px] text-ink-2">
                            بعد أسبوع: {c.afterWeekListens} • بعد شهر: {c.afterMonthListens}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 text-sm font-medium">نظام تدرّج المراجعات</h3>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="نظام تدرج المراجعات">
                    {REVIEW_CADENCE_OPTIONS.map((opt) => {
                      const active = schedule.reviewCadence === opt.cadence;
                      return (
                        <button
                          key={opt.cadence}
                          type="button"
                          aria-pressed={active}
                          onClick={() => void handleSelectCadence(opt.cadence)}
                          className={cx(
                            'flex flex-col items-start rounded-2xl border px-3 py-2 text-start transition-colors',
                            active
                              ? 'border-primary bg-primary-soft font-semibold text-primary-ink'
                              : 'border-line bg-surface text-ink hover:bg-canvas',
                          )}
                        >
                          <span className="text-xs font-semibold">{opt.labelAr}</span>
                          <span className="tabular mt-0.5 text-[10px] text-ink-2">{opt.stagesLabelAr}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Crystal-clear visual progression formula */}
                  <div className="tabular mt-2.5 rounded-xl bg-canvas px-3 py-2 text-[11px] leading-relaxed text-ink-2">
                    <strong className="text-ink">كيف تزيد الجولات مع الأيام:</strong>{' '}
                    {gradual
                      ? `اليوم 1 (${n}) ← أيام 2–6 (${n + r}) ← بعد أسبوع (${n + 2 * r}) ← بعد أسبوعين (${n + 3 * r}) ← بعد شهر (${n + 4 * r})`
                      : `اليوم 1 (${n}) ← أيام 2–3 (${n + r}) ← أيام 4–6 (${n + 2 * r}) ← بعد أسبوع (${n + 3 * r}) ← بعد شهر (${n + 5 * r})`}
                  </div>
                </div>

                <div>
                  <div className="mb-2.5 flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-medium">مقدار الورد اليومي</h3>
                    <span className="tabular text-[11px] text-ink-2">
                      سرعة {audioSnap.reciter.nameAr.split(' ')[0]}
                    </span>
                  </div>
                  <div className="card divide-y divide-line overflow-hidden" role="group" aria-label="مقدار الورد اليومي">
                    {DAILY_UNIT_OPTIONS.map((opt) => {
                      const active = plan.dailyHalfHizbs === opt.spanHalfHizbs;
                      const proj = getDailyUnitTimeProjection(
                        opt,
                        audioSnap.reciter.avgMinPerHalfHizb,
                        schedule.dayOneRepeats,
                        schedule.reviewRepeats,
                        schedule.reviewCadence,
                      );
                      return (
                        <button
                          key={opt.spanHalfHizbs}
                          type="button"
                          aria-pressed={active}
                          onClick={() => void handleSelectUnit(opt.spanHalfHizbs)}
                          className={cx(
                            'flex w-full flex-col gap-2.5 px-4 py-3 text-start active:scale-100!',
                            active ? 'bg-primary-soft' : 'hover:bg-canvas',
                          )}
                        >
                          <div className="flex w-full items-center gap-3">
                            <span
                              aria-hidden="true"
                              className={cx(
                                'flex size-5 shrink-0 items-center justify-center rounded-full border-2',
                                active ? 'border-primary bg-primary text-on-primary' : 'border-line-strong',
                              )}
                            >
                              {active ? <Check className="size-3 stroke-[4]" /> : null}
                            </span>
                            <span className="flex-1">
                              <span className="block text-sm font-medium">{opt.labelAr}</span>
                              <span className="tabular block text-xs text-ink-2">{opt.approxPagesLabel}</span>
                            </span>
                            <span className="tabular text-xs text-ink-2">ختمة كل {countAr(opt.khatmaDays, DAYS)}</span>
                          </div>

                          <div className="tabular grid w-full grid-cols-3 gap-1.5 ps-8 text-[11px]">
                            <div className="rounded-lg bg-surface/80 px-2 py-1 ring-1 ring-line">
                              <span className="block text-ink-2">اليوم 1 ({listenCounts.afterDayListens})</span>
                              <span className="font-semibold text-ink">{formatDuration(proj.afterDayMin)}</span>
                            </div>
                            <div className="rounded-lg bg-surface/80 px-2 py-1 ring-1 ring-line">
                              <span className="block text-ink-2">
                                بعد أسبوع ({listenCounts.afterWeekListens})
                              </span>
                              <span className="font-semibold text-ink">{formatDuration(proj.afterWeekMin)}</span>
                            </div>
                            <div className="rounded-lg bg-surface/80 px-2 py-1 ring-1 ring-line">
                              <span className="block text-ink-2">
                                بعد شهر ({listenCounts.afterMonthListens})
                              </span>
                              <span className="font-semibold text-ink">{formatDuration(proj.afterMonthMin)}</span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            );
          })()}

          <div className="flex items-center justify-between gap-2 rounded-2xl bg-canvas px-4 py-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold">سجل الإنجاز وضبط التقدم</div>
              <p className="tabular mt-0.5 text-[11px] text-ink-2">
                أكملت {schedule.ledger.completedInCycle.length}/120 نصف حزب
                {schedule.ledger.isContiguous ? ' • متسلسل بلا فجوات ✓' : ` • ${schedule.ledger.gapHalfHizbs.length} فجوة`}
              </p>
            </div>
            <Button
              size="sm"
              variant="tonal"
              onClick={() => {
                setTuneOpen(false);
                onOpenProgressLedger();
              }}
            >
              فتح السجل
            </Button>
          </div>

          {confirmRestart ? (
            <div className="rounded-2xl bg-danger-soft p-4">
              <p className="text-sm leading-relaxed">
                ستعود الخطة إلى أول سورة البقرة، ويبدأ عدّ الأيام من جديد. هل تريد المتابعة؟
              </p>
              <div className="mt-3 flex gap-2">
                <Button className="bg-danger! text-white! dark:text-on-accent!" onClick={() => void handleRestartAll()}>
                  ابدأ من جديد
                </Button>
                <Button variant="outline" onClick={() => setConfirmRestart(false)}>
                  إلغاء
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={() => setConfirmRestart(true)}>
              ابدأ الخطة من البداية…
            </Button>
          )}
        </div>
      </Sheet>
    </div>
  );
};
