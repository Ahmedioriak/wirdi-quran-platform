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
  StepBack,
  StepForward,
} from 'lucide-react';
import type { ReviewLogRecord, SrsCardRecord } from '../db/wirdiDb';
import { getHalfHizbMeta, type DailyHalfHizbSpan } from '../data/quranMeta';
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
  markDailySlotCompleted,
  resetPlanToBeginning,
  REVIEW_REPEAT_OPTIONS,
  setDailyRepeatCount,
  setDailyUnitPace,
  setReviewRepeatCount,
  startNextDayNow,
  stepBackToPreviousHalfHizbDay,
  type ContinuousPlanConfig,
  type DailyRepeatCount,
  type DailySlotId,
  type DailySlotTask,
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
import { Button, cx, IconButton, Section, Sheet, Switch, toast } from './ui';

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

/** "إعادة المقطع الجديد: نصف الحزب 1 (الحزب 1 — النصف الأول)" → without the technical suffix */
function shortTaskTitle(title: string): string {
  return plain(title.replace(/\s*\([^()]*\)\s*$/, ''));
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  audioSnap,
  khatma,
  memory,
  reminder,
  onUpdateReminder,
  onOpenMushafPage,
  onResumeFromMemory,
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
  const [editingSlot, setEditingSlot] = useState<DailySlotId | null>(null);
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
      setEditingSlot(null);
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

  const updateSlotReminder = (
    slotId: DailySlotId,
    patch: Partial<{ enabled: boolean; time: string; autoAssigned: boolean }>,
  ) => {
    onUpdateReminder({
      ...normalizedReminder,
      enabled: true,
      taskSlots: {
        ...normalizedReminder.taskSlots,
        [slotId]: { ...normalizedReminder.taskSlots[slotId], ...patch },
      },
    });
  };

  const handlePlayToday = async () => {
    if (audioSnap.isPlaying) {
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
    toast(count === 2 ? 'تم ضبط التكرار اليومي إلى مرتين (الأساسي).' : `تم ضبط التكرار اليومي إلى ${count} مرات.`);
    onPlanMutated();
  };

  const handleSelectReviewRepeats = async (count: ReviewRepeatCount) => {
    setPlan(await setReviewRepeatCount(plan, count));
    toast(count === 1 ? 'تم ضبط المراجعة إلى مرة واحدة لكل درس مستحق.' : 'تم ضبط المراجعة إلى مرتين لكل درس مستحق.');
    onPlanMutated();
  };

  const handlePlaySlot = async (task: DailySlotTask) => {
    onOpenMushafPage(task.startPage, task.listeningStyle === 'recall');
    await audioEngine.playHalfHizb(task.startHalfHizb, task.spanHalfHizbs);
  };

  const handleCompleteTask = async (task: DailySlotTask) => {
    if (task.completed) return;
    setBusyId(task.id);
    try {
      const { plan: updated, dayCompletedNow } = await markDailySlotCompleted(
        plan,
        task,
        audioSnap.reciter.id,
        schedule.dailySlotTasks,
      );
      setPlan(updated);
      await reload();
      if (dayCompletedNow) {
        toast('أتممت جميع مهام اليوم بحمد الله — ستفتح مهام اليوم التالي تلقائياً غداً.');
      }
      onPlanMutated();
    } finally {
      setBusyId(null);
    }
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

  const styleHint: Record<DailySlotTask['listeningStyle'], string> = {
    background: 'استماع خلفي',
    focused: 'استماع مركّز',
    recall: 'استرجاع',
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start lg:gap-8">
      <div className="min-w-0 space-y-6">
        {/* Today */}
        <section
          aria-labelledby="today-title"
          className="on-ground overflow-hidden rounded-[1.75rem] bg-ground text-on-ground shadow-float"
        >
          <DayArc now={now} stations={stations} />

          <div className="px-5 pt-2 pb-5 sm:px-7 sm:pb-7">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 id="today-title" className="font-kufi text-[2rem] leading-tight font-semibold sm:text-4xl">
                  {segment.shortCodeAr}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-on-ground-2">
                  {singleHalfMeta ? (
                    <>
                      <span className="font-medium text-on-ground">
                        الحزب {singleHalfMeta.hizbNumber} —{' '}
                        {singleHalfMeta.halfInHizb === 1 ? 'النصف الأول' : 'النصف الثاني'}
                      </span>
                      <span className="mx-1.5 opacity-60">•</span>
                    </>
                  ) : null}
                  {plain(segment.surahRangeAr)}،{' '}
                  <span className="whitespace-nowrap">{pageSpan(segment.startPage, segment.endPage)}</span>
                  <span className="mx-1.5 opacity-60">•</span>
                  <span className="whitespace-nowrap">{audioSnap.reciter.nameAr}</span>
                  {schedule.todayDueReviews.length > 0 ? (
                    <>
                      <span className="mx-1.5 opacity-60">•</span>
                      <span className="font-medium text-on-ground">
                        {total} {total <= 10 ? 'محطات' : 'محطة'} ({schedule.dayOneRepeats} جديد +{' '}
                        {total - schedule.dayOneRepeats} مراجعة)
                      </span>
                    </>
                  ) : schedule.dayOneRepeats >= 3 ? (
                    <>
                      <span className="mx-1.5 opacity-60">•</span>
                      <span>{schedule.dayOneRepeats} مرات يومياً</span>
                    </>
                  ) : null}
                </p>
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
                        ? 'bg-accent/25 text-on-ground font-medium'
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
                  audioSnap.isPlaying ? (
                    <Pause className="size-5 fill-current" />
                  ) : (
                    <Play className="size-5 fill-current" />
                  )
                }
              >
                {audioSnap.isPlaying ? 'أوقف التلاوة' : 'شغّل ورد اليوم'}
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
                <span className="font-semibold">اليوم</span>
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

        {/* Today's sessions: a real sequence in time, so it reads as a timeline */}
        <Section
          title="محطات اليوم"
          hint={
            allDone
              ? 'مكتملة — تفتح مهام اليوم الجديد غداً تلقائياً'
              : normalizedReminder.enabled && nextReminder
                ? `التالي ${nextReminder.slotLabelAr}، ${nextReminder.formattedTimeAr.replace(' ', '\u00A0')} • أكملها جميعاً للانتقال غداً`
                : 'أكمل جميع المحطات لتفتح مهام اليوم الجديد غداً'
          }
          action={
            <Button
              variant="ghost"
              size="sm"
              icon={normalizedReminder.enabled ? <Bell className="size-4" /> : <BellOff className="size-4" />}
              onClick={() => void handleToggleAllReminders()}
              aria-pressed={normalizedReminder.enabled}
            >
              {normalizedReminder.enabled ? 'تنبيهات مفعّلة' : 'فعّل التنبيهات'}
            </Button>
          }
        >
          <ol className="card px-4 py-1.5">
            {schedule.dailySlotTasks.map((task, idx) => {
              const slotRem = normalizedReminder.taskSlots[task.slotId];
              const preset = SMART_DEFAULT_TASK_TIMES[task.slotId];
              const slotActive = normalizedReminder.enabled && slotRem.enabled;
              const firstOfSlot = schedule.dailySlotTasks[idx - 1]?.slotId !== task.slotId;
              const isEditing = editingSlot === task.slotId && firstOfSlot;
              const last = idx === schedule.dailySlotTasks.length - 1;

              return (
                <li key={task.id} className="relative flex gap-3">
                  {/* rail */}
                  <div className="relative flex w-7 shrink-0 justify-center">
                    <span
                      aria-hidden="true"
                      className={cx(
                        'absolute w-0.5 bg-line',
                        idx === 0 ? 'top-8' : 'top-0',
                        last ? 'h-8' : 'bottom-0',
                        idx === 0 && last && 'hidden',
                      )}
                    />
                    <button
                      type="button"
                      disabled={task.completed || busyId === task.id}
                      onClick={() => void handleCompleteTask(task)}
                      aria-label={
                        task.completed ? `أُنجزت: ${shortTaskTitle(task.title)}` : `سجّل إنجاز: ${shortTaskTitle(task.title)}`
                      }
                      className={cx(
                        'relative mt-4.5 flex size-7 items-center justify-center rounded-full border-2 after:absolute after:-inset-2.5',
                        task.completed
                          ? 'border-primary bg-primary text-on-primary'
                          : 'border-line-strong bg-surface text-transparent hover:border-primary hover:text-primary',
                      )}
                    >
                      <Check className="size-4 stroke-[3]" />
                    </button>
                  </div>

                  <div className={cx('min-w-0 flex-1 py-3.5', !last && 'border-b border-line')}>
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1">
                        {firstOfSlot ? (
                          <div className="flex flex-wrap items-center gap-x-2">
                            <span className="text-sm font-semibold">{task.slotLabelAr}</span>
                            <button
                              type="button"
                              onClick={() => setEditingSlot(isEditing ? null : task.slotId)}
                              aria-expanded={isEditing}
                              aria-label={`وقت تنبيه ${task.slotLabelAr}: ${formatTime12hAr(slotRem.time)}، عدّله`}
                              className={cx(
                                'tabular relative inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs after:absolute after:-inset-2 hover:bg-sunken',
                                slotActive ? 'text-accent-ink' : 'text-ink-2 line-through',
                              )}
                            >
                              {slotActive ? <Bell className="size-3.5" /> : <BellOff className="size-3.5" />}
                              {formatTime12hAr(slotRem.time)}
                            </button>
                          </div>
                        ) : null}
                        <p
                          className={cx(
                            'mt-0.5 text-sm leading-relaxed text-pretty',
                            task.completed ? 'text-ink-2 line-through decoration-1' : 'text-ink',
                          )}
                        >
                          {shortTaskTitle(task.title)}
                        </p>
                        <p className="tabular mt-0.5 text-xs text-ink-2">
                          {styleHint[task.listeningStyle]}، {formatDuration(task.estimatedMin)}
                          {task.listenedMinToday > 0 ? (
                            <span className="ms-1.5 font-medium text-primary-ink">
                              •{' '}
                              {task.listenPassesToday >= 2
                                ? `سمعتها ${task.listenPassesToday}× (${formatDuration(task.listenedMinToday)})`
                                : `استمعت ${formatDuration(task.listenedMinToday)}`}
                            </span>
                          ) : null}
                        </p>
                      </div>
                      <IconButton
                        label={`شغّل: ${shortTaskTitle(task.title)}`}
                        onClick={() => void handlePlaySlot(task)}
                        className="bg-primary-soft text-primary-ink"
                      >
                        <Play className="size-4 fill-current" />
                      </IconButton>
                    </div>

                    {isEditing ? (
                      <div className="mt-3 space-y-3 rounded-2xl bg-canvas p-3">
                        <div className="flex items-center justify-between gap-3">
                          <label className="flex items-center gap-2.5 text-sm">
                            <Switch
                              aria-label={`تنبيه ${task.slotLabelAr}`}
                              checked={slotRem.enabled}
                              onChange={(enabled) => updateSlotReminder(task.slotId, { enabled })}
                            />
                            نبّهني
                          </label>
                          <input
                            type="time"
                            value={slotRem.time}
                            onChange={(e) => {
                              if (!e.target.value) return;
                              updateSlotReminder(task.slotId, {
                                time: e.target.value,
                                autoAssigned: e.target.value === preset.time,
                              });
                            }}
                            aria-label={`وقت تنبيه ${task.slotLabelAr}`}
                            className="field tabular"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-xs leading-relaxed text-ink-2">{preset.reasonAr}</p>
                          {!slotRem.autoAssigned ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                updateSlotReminder(task.slotId, { time: preset.time, autoAssigned: true, enabled: true })
                              }
                            >
                              أعد {formatTime12hAr(preset.time)}
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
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
        {/* Full-Quran Khatma — auto-saves exact Surah & Ayah + 1-tap Prev/Next Ayah */}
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

        {/* Continue */}
        <section className="card flex items-center gap-3 p-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-[13px] text-ink-2">توقفت عند</h2>
            <p className="font-kufi mt-0.5 truncate text-xl font-semibold">سورة {surahName(memory.lastSurah)}</p>
            <p className="tabular mt-0.5 text-[13px] text-ink-2">
              الآية {memory.lastAyah}، صفحة {memory.lastPage}
            </p>
          </div>
          <IconButton label={`افتح المصحف على صفحة ${memory.lastPage}`} onClick={() => onOpenMushafPage(memory.lastPage, false)}>
            <BookOpen className="size-5" />
          </IconButton>
          <Button icon={<Play className="size-4 fill-current" />} onClick={onResumeFromMemory}>
            أكمل
          </Button>
        </section>

        {/* Ways to listen */}
        <Section title="طرق الاستماع" hint={`تكرّر ورد اليوم (${segment.shortCodeAr}) تلقائياً`}>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              {
                label: 'استرجاع',
                hint: 'ورد اليوم مكرّراً مع إخفاء النص',
                icon: <EyeOff className="size-5" />,
                onClick: () => void handleRecallMode(),
              },
              {
                label: 'أثناء العمل',
                hint: 'ورد اليوم فقط مع إعادة تلقائية',
                icon: <Radio className="size-5" />,
                onClick: () => void handleWorkMode(),
              },
              {
                label: 'القيادة',
                hint: 'ورد اليوم مكرّراً بأزرار كبيرة',
                icon: <Car className="size-5" />,
                onClick: () => void handleDrivingMode(),
              },
            ].map((m) => (
              <button
                key={m.label}
                type="button"
                onClick={m.onClick}
                className="card flex flex-col items-start gap-1 p-3.5 text-start hover:bg-primary-soft"
              >
                <span className="mb-1.5 text-primary">{m.icon}</span>
                <span className="text-sm font-semibold">{m.label}</span>
                <span className="text-xs leading-relaxed text-ink-2">{m.hint}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenSmartRecitation}
            className="card mt-2.5 flex w-full items-center gap-3 p-3.5 text-start transition-colors hover:bg-primary-soft"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-ink">
              <ScanText className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">التسميع الصوتي الذكي (كلمة بكلمة)</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-ink-2">
                اقرأ بصوتك فيتعرّف على الكلمات القرآنية بالرسم العثماني ويُظهرها كلمة بكلمة مع ذكاء ترتيل
              </span>
            </span>
            <ChevronLeft className="size-5 shrink-0 text-ink-2" />
          </button>

          <button
            type="button"
            onClick={onOpenHifzEcho}
            className={cx(
              'card mt-2.5 flex w-full items-center gap-3 p-3.5 text-start transition-colors',
              audioSnap.hifzEchoActive ? 'border-primary bg-primary-soft' : 'hover:bg-primary-soft',
            )}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-ink">
              <Mic className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">قسم الحفظ والترديد خلف القارئ</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-ink-2">
                {audioSnap.hifzEchoActive
                  ? `نشط الآن: سورة ${surahName(audioSnap.surahNumber)} — الآية ${audioSnap.ayahNumber} • اضغط للمتابعة`
                  : 'يقرأ الآية ويمنحك نفس مدتها تلقائياً لترديدها خلفه (3 ث ← 3 ث، 10 ث ← 10 ث)'}
              </span>
            </span>
            <ChevronLeft className="size-5 shrink-0 text-ink-2" />
          </button>

          <button
            type="button"
            onClick={onOpenTafsirAudio}
            className={cx(
              'card mt-2.5 flex w-full items-center gap-3 p-3.5 text-start transition-colors',
              audioSnap.tafsirNarrationEnabled ? 'border-primary bg-primary-soft' : 'hover:bg-primary-soft',
            )}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-ink">
              <MessageSquareText className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">قسم الشرح الصوتي والقصص</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-ink-2">
                {audioSnap.tafsirNarrationEnabled
                  ? `مفعّل (${
                      audioSnap.tafsirNarrationFrequency === 'every_ayah'
                        ? 'بعد كل آية'
                        : audioSnap.tafsirNarrationFrequency === 'every_3_ayahs'
                          ? 'كل 3 آيات'
                          : 'كل 5 آيات'
                    }) • اضغط لضبط القسم أو اختيار سورة وقصة`
                  : 'قسم مستقل: تلاوة + نطق التفسير وسبب النزول بعد كل آية أو مقطع'}
              </span>
            </span>
            <ChevronLeft className="size-5 shrink-0 text-ink-2" />
          </button>
        </Section>

        {/* Khatma */}
        <Section
          title={`الختمة ${schedule.khatmaCycle}`}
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

      {/* Tune today's wird */}
      <Sheet
        open={tuneOpen}
        onClose={() => {
          setTuneOpen(false);
          setConfirmRestart(false);
        }}
        title="ضبط الورد"
      >
        <div className="space-y-6">
          {/* Reciter selector directly inside Tune Wird — instantly updates all Day/Week/Month times */}
          <div>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <label htmlFor="tune-reciter-select" className="text-sm font-medium">
                القارئ
              </label>
              <span className="tabular text-[11px] text-ink-2">
                السرعة المتوسطة: ~{Math.round(audioSnap.reciter.avgMinPerHalfHizb)} د / نصف حزب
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

          {/* Daily Repeat Count selector (2 baseline, or 3 / 4 / 5 times per day) */}
          {(() => {
            const listenCounts = getDailyUnitListenCounts(schedule.dayOneRepeats, schedule.reviewRepeats);
            return (
              <>
                <div>
                  <div className="mb-2 flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-medium">تكرار المقطع الجديد يومياً</h3>
                    <span className="tabular text-[11px] text-ink-2">
                      {listenCounts.afterMonthListens} استماعات للمقطع / شهر
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2" role="group" aria-label="عدد التكرار في اليوم">
                    {DAILY_REPEAT_OPTIONS.map((opt) => {
                      const active = schedule.dayOneRepeats === opt.count;
                      const monthTotal = opt.count + 5 * schedule.reviewRepeats;
                      return (
                        <button
                          key={opt.count}
                          type="button"
                          aria-pressed={active}
                          onClick={() => void handleSelectRepeats(opt.count)}
                          className={cx(
                            'tabular flex flex-col items-center justify-center rounded-2xl border px-2 py-2.5 text-center transition-colors',
                            active
                              ? 'border-primary bg-primary-soft text-primary-ink font-semibold'
                              : 'border-line bg-surface text-ink hover:bg-canvas',
                          )}
                        >
                          <span className="text-sm font-semibold">{opt.shortLabelAr}</span>
                          <span className="mt-0.5 text-[10px] text-ink-2">
                            {opt.count === 2 && schedule.reviewRepeats === 1 ? 'الأساسي' : `${monthTotal}/شهر`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-medium">تكرار كل مراجعة مستحقة</h3>
                    <span className="tabular text-[11px] text-ink-2">
                      تُضاف فوق {schedule.dayOneRepeats} (مثلاً {schedule.dayOneRepeats}+{schedule.reviewRepeats}=
                      {schedule.dayOneRepeats + schedule.reviewRepeats})
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="تكرار كل مراجعة مستحقة">
                    {REVIEW_REPEAT_OPTIONS.map((opt) => {
                      const active = schedule.reviewRepeats === opt.count;
                      return (
                        <button
                          key={opt.count}
                          type="button"
                          aria-pressed={active}
                          onClick={() => void handleSelectReviewRepeats(opt.count)}
                          className={cx(
                            'flex flex-col items-start rounded-2xl border px-3 py-2 text-start transition-colors',
                            active
                              ? 'border-primary bg-primary-soft text-primary-ink font-semibold'
                              : 'border-line bg-surface text-ink hover:bg-canvas',
                          )}
                        >
                          <span className="text-xs font-semibold">{opt.labelAr}</span>
                          <span className="tabular mt-0.5 text-[10px] text-ink-2">
                            بعد أسبوع: {schedule.dayOneRepeats + 3 * opt.count} • بعد شهر:{' '}
                            {schedule.dayOneRepeats + 5 * opt.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="mb-2.5 flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-medium">مقدار الورد اليومي</h3>
                    <span className="tabular text-[11px] text-ink-2">
                      سرعة {audioSnap.reciter.nameAr.split(' ')[0]} • {schedule.dayOneRepeats} جديد + مراجعات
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
                              <span className="block text-ink-2">بعد يوم ({listenCounts.afterDayListens})</span>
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

          <div>
            <h3 className="mb-2.5 text-sm font-medium">موضعك في الخطة</h3>
            <div className="card flex items-center gap-2 p-2">
              <IconButton label="المقطع السابق" disabled={schedule.dayIndex <= 0} onClick={() => void handleShiftSegment(-1)}>
                <StepForward className="size-5" />
              </IconButton>
              <div className="min-w-0 flex-1 text-center">
                <div className="text-base font-semibold">{segment.shortCodeAr}</div>
                <div className="tabular text-xs text-ink-2">{pageSpan(segment.startPage, segment.endPage)}</div>
              </div>
              <IconButton label="المقطع التالي" onClick={() => void handleShiftSegment(1)}>
                <StepBack className="size-5" />
              </IconButton>
            </div>
          </div>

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
