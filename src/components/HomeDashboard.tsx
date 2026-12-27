import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  BookOpen,
  BookmarkCheck,
  Briefcase,
  CalendarPlus,
  Car,
  Check,
  Clock,
  EyeOff,
  Flame,
  Moon,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Sun,
  Sunrise,
} from 'lucide-react';
import type { ReviewLogRecord, SrsCardRecord } from '../db/wirdiDb';
import type { DailyHalfHizbSpan } from '../data/quranMeta';
import {
  advanceToNextHalfHizbDay,
  buildContinuousSchedule,
  DAILY_UNIT_OPTIONS,
  DEFAULT_CONTINUOUS_PLAN,
  getAllPlanData,
  markDailySlotCompleted,
  resetPlanToBeginning,
  setDailyUnitPace,
  stepBackToPreviousHalfHizbDay,
  type ContinuousPlanConfig,
  type DailySlotId,
  type DailySlotTask,
} from '../services/continuousPlan';
import { audioEngine, type AudioEngineSnapshot } from '../services/audioEngine';
import { formatMemorySummaryAr, type WirdiMemoryState } from '../services/memoryService';
import {
  downloadDailyTasksIcs,
  formatTime12hAr,
  getNextUpcomingTaskReminder,
  normalizeReminderConfig,
  playGentleReminderChime,
  requestNotificationPermission,
  sendLocalNotification,
  SMART_DEFAULT_TASK_TIMES,
  supportsBrowserNotifications,
  type ReminderConfig,
} from '../services/reminderService';

interface HomeDashboardProps {
  audioSnap: AudioEngineSnapshot;
  memory: WirdiMemoryState;
  reminder: ReminderConfig;
  onUpdateReminder: (next: ReminderConfig) => void;
  onOpenMushafPage: (page: number, enableRecitationMode?: boolean) => void;
  onResumeFromMemory: () => void;
  onRestartFromBeginning: () => void;
  onOpenDrivingMode: () => void;
  onOpenFullSchedule: () => void;
  refreshSignal: number;
  onPlanMutated: () => void;
}

export function formatShortArabicTime(totalMinutes: number): string {
  const m = Math.max(0, Math.round(totalMinutes));
  if (m < 60) return `${m} د`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `${h} س` : `${h} س ${rem} د`;
}

function getSlotIcon(slotId: DailySlotId) {
  switch (slotId) {
    case 'after_fajr':
      return <Sunrise className="h-4 w-4 text-amber-600" />;
    case 'during_work':
      return <Briefcase className="h-4 w-4 text-emerald-700" />;
    case 'after_dhuhr':
      return <Sun className="h-4 w-4 text-amber-700" />;
    case 'evening':
      return <Moon className="h-4 w-4 text-indigo-700" />;
  }
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  audioSnap,
  memory,
  reminder,
  onUpdateReminder,
  onOpenMushafPage,
  onResumeFromMemory,
  onRestartFromBeginning,
  onOpenDrivingMode,
  onOpenFullSchedule,
  refreshSignal,
  onPlanMutated,
}) => {
  const [plan, setPlan] = useState<ContinuousPlanConfig>(DEFAULT_CONTINUOUS_PLAN);
  const [cards, setCards] = useState<SrsCardRecord[]>([]);
  const [logs, setLogs] = useState<ReviewLogRecord[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [restartDoneNotice, setRestartDoneNotice] = useState(false);
  const [editingReminderSlot, setEditingReminderSlot] = useState<DailySlotId | null>(null);
  const [reminderFeedback, setReminderFeedback] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    supportsBrowserNotifications() ? Notification.permission : 'unsupported',
  );

  const normalizedReminder = useMemo(() => normalizeReminderConfig(reminder), [reminder]);

  const reload = async () => {
    const data = await getAllPlanData();
    setPlan(data.plan);
    setCards(data.cards);
    setLogs(data.logs);
  };

  useEffect(() => {
    void reload();
  }, [refreshSignal]);

  const schedule = useMemo(
    () =>
      buildContinuousSchedule({
        plan,
        cards,
        logs,
        liveSessionListenSec: audioSnap.listeningSecondsThisSession,
      }),
    [plan, cards, logs, audioSnap.listeningSecondsThisSession],
  );

  const nextReminder = useMemo(
    () => getNextUpcomingTaskReminder(normalizedReminder, schedule.dailySlotTasks),
    [normalizedReminder, schedule.dailySlotTasks],
  );

  const flashReminderMsg = (msg: string) => {
    setReminderFeedback(msg);
    setTimeout(() => setReminderFeedback(null), 3500);
  };

  const handleToggleAllTaskReminders = async () => {
    const nextEnabled = !normalizedReminder.enabled;
    if (nextEnabled) {
      const perm = await requestNotificationPermission();
      setNotifPermission(perm);
      onUpdateReminder({ ...normalizedReminder, enabled: true });
      if (normalizedReminder.soundEnabled) playGentleReminderChime();
      if (perm === 'granted') {
        sendLocalNotification(
          'تم تفعيل تنبيهات مهام وِردي التلقائية',
          'بعد الفجر 5:30 ص • أثناء العمل 10:00 ص • بعد الظهر 1:30 م • المساء 8:30 م',
          'wirdi-enabled',
        );
        flashReminderMsg('تم تفعيل التنبيهات التلقائية لجميع المهام الأربعة ✓');
      } else {
        flashReminderMsg('التنبيهات مفعّلة داخل التطبيق ✓ (أو أضفها لتقويم الهاتف لتنبيهات القفل)');
      }
    } else {
      onUpdateReminder({ ...normalizedReminder, enabled: false });
      setEditingReminderSlot(null);
      flashReminderMsg('تم إيقاف تنبيهات المهام مؤقتاً.');
    }
  };

  const handleUpdateSlotReminder = (
    slotId: DailySlotId,
    patch: Partial<{ enabled: boolean; time: string; autoAssigned: boolean }>,
  ) => {
    const currentSlot = normalizedReminder.taskSlots[slotId];
    onUpdateReminder({
      ...normalizedReminder,
      enabled: true,
      taskSlots: {
        ...normalizedReminder.taskSlots,
        [slotId]: { ...currentSlot, ...patch },
      },
    });
  };

  const handlePlayToday = async () => {
    if (audioSnap.isPlaying) {
      audioEngine.pause();
      return;
    }
    onOpenMushafPage(schedule.todaySegment.startPage, false);
    await audioEngine.playHalfHizb(schedule.todaySegment.startHalfHizb, schedule.todaySegment.spanHalfHizbs);
  };

  const handleRecallPause = () => {
    audioEngine.pause();
    onOpenMushafPage(audioSnap.pageNumber || schedule.todaySegment.startPage, true);
  };

  const handleSelectUnit = async (span: DailyHalfHizbSpan) => {
    const updated = await setDailyUnitPace(plan, span);
    setPlan(updated);
    onPlanMutated();
  };

  const handlePlaySlot = async (task: DailySlotTask) => {
    onOpenMushafPage(task.startPage, task.listeningStyle === 'recall');
    await audioEngine.playHalfHizb(task.startHalfHizb, task.spanHalfHizbs);
  };

  const handleToggleSlotDone = async (task: DailySlotTask) => {
    if (task.completed) return;
    setBusyId(task.id);
    try {
      const updated = await markDailySlotCompleted(plan, task, audioSnap.reciter.id);
      setPlan(updated);
      await reload();
      onPlanMutated();
    } finally {
      setBusyId(null);
    }
  };

  const handleNextSegment = async () => {
    const updated = await advanceToNextHalfHizbDay(plan);
    setPlan(updated);
    onPlanMutated();
  };

  const handlePrevSegment = async () => {
    const updated = await stepBackToPreviousHalfHizbDay(plan);
    setPlan(updated);
    onPlanMutated();
  };

  const handleRestartAll = async () => {
    const updated = await resetPlanToBeginning(plan, new Date(), true);
    setPlan(updated);
    onRestartFromBeginning();
    setConfirmRestart(false);
    setRestartDoneNotice(true);
    setTimeout(() => setRestartDoneNotice(false), 3200);
    onPlanMutated();
  };

  return (
    <section className="mx-auto mb-5 max-w-3xl space-y-4">
      {/* 1. Flagship Focal Hero Card — Restrained Luxury Hierarchy (Primary + Secondary CTA + Quiet Utility Row) */}
      <div className="wirdi-hero-surface rounded-[24px] p-4 text-white sm:p-6">
        {/* Top Control Row: Segmented Daily Pace + Remaining Time */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex rounded-full bg-black/25 p-1 ring-1 ring-white/10">
            {DAILY_UNIT_OPTIONS.map((opt) => {
              const active = plan.dailyHalfHizbs === opt.spanHalfHizbs;
              return (
                <button
                  key={opt.spanHalfHizbs}
                  type="button"
                  onClick={() => void handleSelectUnit(opt.spanHalfHizbs)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-all duration-150 ${
                    active ? 'bg-[#d9ae4e] text-[#081c16] shadow-xs' : 'text-emerald-100/80 hover:text-white'
                  }`}
                >
                  {opt.labelAr}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <span
              className="tabular-nums inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-[#f3dc9b]"
              title="سلسلة الأيام المتواصلة"
            >
              <Flame className="h-3.5 w-3.5 text-amber-300" />
              <span>{schedule.streakDays > 0 ? `${schedule.streakDays} يوم` : 'ابدأ سلسلتك'}</span>
            </span>
            <span className="tabular-nums inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-100/90">
              <Clock className="h-3.5 w-3.5 text-[#f3dc9b]" />
              <span>{formatShortArabicTime(schedule.dailyRemainingMin)}</span>
            </span>
          </div>
        </div>

        {/* Focal Center: Golden Progress Ring + Clear Typographic Hierarchy */}
        <div className="mt-5 flex items-center gap-4">
          {(() => {
            const total = Math.max(1, schedule.dailySlotTasks.length);
            const done = schedule.dailyCompletedCount;
            const pct = Math.min(1, done / total);
            const r = 24;
            const circ = 2 * Math.PI * r;
            const offset = circ * (1 - pct);
            return (
              <div
                className="relative flex h-16 w-16 shrink-0 items-center justify-center"
                title={`إنجاز اليوم: ${done} من ${total}`}
              >
                <svg className="h-16 w-16 -rotate-90" viewBox="0 0 60 60" aria-hidden="true">
                  <circle cx="30" cy="30" r={r} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="4.5" />
                  <circle
                    cx="30"
                    cy="30"
                    r={r}
                    fill="none"
                    stroke="#d9ae4e"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={offset}
                    className="transition-all duration-500"
                  />
                </svg>
                <span className="tabular-nums absolute text-xs font-bold text-[#f3dc9b]">
                  {done}/{total}
                </span>
              </div>
            );
          })()}

          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              ورد اليوم: {schedule.todaySegment.shortCodeAr}
            </h2>
            <p className="tabular-nums mt-1 text-xs font-medium text-emerald-100/80 sm:text-sm">
              {schedule.todaySegment.surahRangeAr} • ص {schedule.todaySegment.startPage}–{schedule.todaySegment.endPage}{' '}
              • الشيخ {audioSnap.reciter.nameAr}
            </p>
          </div>
        </div>

        {/* Clean 2-Button Primary CTA Row */}
        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void handlePlayToday()}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-[#d9ae4e] px-5 text-sm font-bold text-[#081c16] shadow-md transition-all duration-150 hover:bg-[#e5be62] active:scale-98"
          >
            {audioSnap.isPlaying ? (
              <>
                <Pause className="h-4 w-4 fill-current" />
                <span>إيقاف التلاوة</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" />
                <span>شغّل التلاوة الآن</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onOpenMushafPage(schedule.todaySegment.startPage, false)}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-5 text-sm font-semibold text-white transition-all duration-150 hover:bg-white/16 active:scale-98"
          >
            <BookOpen className="h-4 w-4 text-[#f3dc9b]" />
            <span>افتح المصحف (ص {schedule.todaySegment.startPage})</span>
          </button>
        </div>

        {/* Quiet Single-Row Utility Strip below subtle hairline */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleRecallPause}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-3 py-1.5 text-xs font-medium text-emerald-100 transition hover:bg-white/15 hover:text-white"
              title="أوقف القارئ وحاول إكمال الآية بنفسك"
            >
              <EyeOff className="h-3.5 w-3.5 text-[#f3dc9b]" />
              <span>استرجاع</span>
            </button>

            <button
              type="button"
              onClick={() => void audioEngine.playSurah(schedule.todaySegment.firstSurah, { mode: 'continuous' })}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-3 py-1.5 text-xs font-medium text-emerald-100 transition hover:bg-white/15 hover:text-white"
              title="تشغيل متواصل للقرآن أثناء العمل"
            >
              <Radio className="h-3.5 w-3.5 text-[#f3dc9b]" />
              <span>للعمل</span>
            </button>

            <button
              type="button"
              onClick={onOpenDrivingMode}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/8 px-3 py-1.5 text-xs font-medium text-emerald-100 transition hover:bg-white/15 hover:text-white"
              title="وضع القيادة والمشي بأزرار ضخمة بلا قراءة"
            >
              <Car className="h-3.5 w-3.5 text-[#f3dc9b]" />
              <span>قيادة</span>
            </button>
          </div>

          {!confirmRestart ? (
            <button
              type="button"
              onClick={() => setConfirmRestart(true)}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium text-emerald-200/80 transition hover:bg-white/10 hover:text-white"
              title="إعادة التعيين والبدء من أول سورة البقرة (اليوم الأول — صفحة 2)"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>ابدأ من البداية</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/60 bg-black/35 px-3 py-1 text-xs">
              <span className="font-semibold text-[#f3dc9b]">البدء من أول البقرة؟</span>
              <button
                type="button"
                onClick={() => void handleRestartAll()}
                className="rounded-full bg-[#d9ae4e] px-2.5 py-0.5 font-bold text-[#081c16] hover:bg-[#e8bf63]"
              >
                نعم، ابدأ
              </button>
              <button
                type="button"
                onClick={() => setConfirmRestart(false)}
                className="rounded-full bg-white/15 px-2 py-0.5 font-semibold text-white hover:bg-white/25"
              >
                إلغاء
              </button>
            </div>
          )}
        </div>

        {restartDoneNotice ? (
          <div className="mt-3 rounded-xl bg-emerald-400/20 px-3 py-2 text-xs font-semibold text-emerald-100">
            تمت إعادة البدء من أول سورة البقرة (نصف حزب 1 • ص 2) ✓
          </div>
        ) : null}
      </div>

      {/* 2. Saved Memory Strip ("ذاكرة آخر موضع وصلت إليه") */}
      <div className="wirdi-card flex flex-wrap items-center justify-between gap-2.5 rounded-2xl px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--wirdi-surface-subtle)] text-[var(--wirdi-gold)]">
            <BookmarkCheck className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-[var(--wirdi-ink-muted)]">آخر موضع وصلت إليه</div>
            <div className="tabular-nums truncate text-xs font-bold text-[var(--wirdi-ink)] sm:text-sm">
              {formatMemorySummaryAr(memory)}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onResumeFromMemory}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0d2b22] px-3.5 text-xs font-semibold text-[#f3dc9b] transition hover:bg-[#164436] dark:bg-[#d9ae4e] dark:text-[#081c16]"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>أكمل من هنا</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenMushafPage(memory.lastPage, false)}
            className="tabular-nums inline-flex h-9 items-center gap-1 rounded-xl border border-[var(--wirdi-hairline)] bg-[var(--wirdi-surface-subtle)] px-3 text-xs font-semibold text-[var(--wirdi-ink)] transition hover:border-[var(--wirdi-gold)]/50"
          >
            <BookOpen className="h-3.5 w-3.5 text-[var(--wirdi-ink-muted)]" />
            <span>ص {memory.lastPage}</span>
          </button>
        </div>
      </div>

      {/* 3. Editorial Daily Checklist (Things-3 inspired clean rows + Automatic Per-Task Reminders) */}
      <div className="wirdi-card rounded-[22px] p-4 sm:p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-extrabold text-[#0f2e25]">
              مهام اليوم ({schedule.dailyCompletedCount}/{schedule.dailySlotTasks.length})
            </h3>
            <button
              type="button"
              onClick={() => void handleToggleAllTaskReminders()}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                normalizedReminder.enabled
                  ? 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-600/25 hover:bg-emerald-100'
                  : 'bg-[#f8f3e6] text-[#5c6d66] ring-1 ring-[#d9c59a] hover:text-[#0f2e25]'
              }`}
              title="تفعيل أو إيقاف التنبيه التلقائي لكل مهمة في وقتها المناسب"
            >
              {normalizedReminder.enabled ? (
                <>
                  <Bell className="h-3 w-3 text-emerald-700" />
                  <span>تنبيهات تلقائية ✓</span>
                </>
              ) : (
                <>
                  <BellOff className="h-3 w-3" />
                  <span>تفعيل التنبيهات</span>
                </>
              )}
            </button>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-bold">
            {schedule.dayIndex > 0 ? (
              <button
                type="button"
                onClick={() => void handlePrevSegment()}
                className="text-[#5c6d66] hover:text-[#0f2e25] hover:underline"
              >
                → السابق
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => void handleNextSegment()}
              className="text-[#7a560f] hover:underline"
            >
              التالي ←
            </button>
          </div>
        </div>

        {/* Smart Automatic Reminder Status Strip */}
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#d9c59a]/70 bg-[#fdfaf2] px-3 py-1.5 text-[11px]">
          <div className="flex min-w-0 items-center gap-1.5 text-[#2a3b34]">
            <Bell className="h-3.5 w-3.5 shrink-0 text-[#b88a2d]" />
            {normalizedReminder.enabled && nextReminder ? (
              <span className="truncate">
                <strong>التنبيه القادم:</strong> {nextReminder.slotLabelAr} ({nextReminder.formattedTimeAr}) •{' '}
                <span className="font-extrabold text-[#7a560f]">{nextReminder.countdownAr}</span>
              </span>
            ) : (
              <span>اضغط على أي ساعة بجانب المهمة لتعديل وقت التنبيه أو فعّل التنبيهات التلقائية.</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              downloadDailyTasksIcs(normalizedReminder);
              flashReminderMsg('تم تنزيل ملف تنبيهات التقويم (.ics) — افتحه لإضافة تنبيهات يومية على قفل شاشة الهاتف ✓');
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0f2e25] px-2 py-1 text-[10px] font-bold text-[#f6de9b] hover:bg-[#194a3c]"
            title="تصدير تنبيهات المهام لتقويم iPhone وAndroid لتعمل حتى عند إغلاق التطبيق"
          >
            <CalendarPlus className="h-3 w-3" />
            <span>أضف لتقويم الهاتف</span>
          </button>
        </div>

        {reminderFeedback ? (
          <div className="mb-2 rounded-xl bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-900">
            {reminderFeedback}
            {notifPermission === 'denied' ? ' (فعّل إذن الإشعارات من إعدادات المتصفح إذا رغبت بإشعارات النظام)' : ''}
          </div>
        ) : null}

        <div className="divide-y divide-[#f2ead8]">
          {schedule.dailySlotTasks.map((task) => {
            const slotRem = normalizedReminder.taskSlots[task.slotId];
            const preset = SMART_DEFAULT_TASK_TIMES[task.slotId];
            const isSlotActive = normalizedReminder.enabled && slotRem.enabled;
            const isEditing = editingReminderSlot === task.slotId;
            const isNextDue = nextReminder?.slotId === task.slotId && !nextReminder.isTomorrow;

            return (
              <div key={task.id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <button
                      type="button"
                      disabled={task.completed || busyId === task.id}
                      onClick={() => void handleToggleSlotDone(task)}
                      aria-label={`إنجاز ${task.title}`}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition ${
                        task.completed
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-[#c8a863] bg-[#fdfaf2] text-transparent hover:border-[#0f2e25]'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5 stroke-[3]" />
                    </button>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {getSlotIcon(task.slotId)}
                        <span className="text-xs font-extrabold text-[#0f2e25]">{task.slotLabelAr}:</span>
                        <span
                          className={`truncate text-xs ${
                            task.completed ? 'text-[#7c8c85] line-through' : 'font-semibold text-[#23332d]'
                          }`}
                        >
                          {task.title}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {/* Per-Task Automatic Reminder Time Pill */}
                    <button
                      type="button"
                      onClick={() => setEditingReminderSlot(isEditing ? null : task.slotId)}
                      title={`وقت تنبيه ${task.slotLabelAr}: ${formatTime12hAr(slotRem.time)} (${slotRem.autoAssigned ? 'تلقائي' : 'مخصص'}) — اضغط للتعديل`}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold transition ${
                        isSlotActive
                          ? isNextDue
                            ? 'bg-amber-100 text-amber-950 ring-1 ring-amber-400/70'
                            : 'bg-[#f8f3e6] text-[#0f2e25] ring-1 ring-[#d9c59a]/70 hover:bg-[#f2e8d0]'
                          : 'bg-[#f6f1e6] text-[#7c8c85] line-through'
                      }`}
                    >
                      {isSlotActive ? (
                        <Bell className="h-3 w-3 text-[#b88a2d]" />
                      ) : (
                        <BellOff className="h-3 w-3" />
                      )}
                      <span>{formatTime12hAr(slotRem.time)}</span>
                    </button>

                    <span className="hidden text-[11px] font-bold text-[#7a560f] sm:inline">
                      {formatShortArabicTime(task.estimatedMin)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handlePlaySlot(task)}
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0f2e25] text-[#f6de9b] transition hover:bg-[#194a3c]"
                      title="تشغيل"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                    </button>
                  </div>
                </div>

                {/* Inline Compact Per-Task Reminder Customizer */}
                {isEditing ? (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-2.5 py-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 font-bold text-[#0f2e25]">
                        <input
                          type="checkbox"
                          checked={slotRem.enabled}
                          onChange={(e) => handleUpdateSlotReminder(task.slotId, { enabled: e.target.checked })}
                          className="accent-[#0f2e25]"
                        />
                        <span>تنبيه {task.slotLabelAr}</span>
                      </label>
                      <input
                        type="time"
                        value={slotRem.time}
                        onChange={(e) =>
                          handleUpdateSlotReminder(task.slotId, {
                            time: e.target.value,
                            autoAssigned: e.target.value === preset.time,
                          })
                        }
                        aria-label={`وقت تنبيه ${task.slotLabelAr}`}
                        className="rounded-lg border border-[#d9c59a] bg-white px-2 py-0.5 font-mono text-xs font-bold text-[#0f2e25]"
                      />
                      {!slotRem.autoAssigned ? (
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateSlotReminder(task.slotId, {
                              time: preset.time,
                              autoAssigned: true,
                              enabled: true,
                            })
                          }
                          className="rounded-lg bg-[#f2e8d0] px-2 py-0.5 font-bold text-[#0f2e25] hover:bg-[#e8d9b4]"
                        >
                          تلقائي ({formatTime12hAr(preset.time)})
                        </button>
                      ) : (
                        <span className="text-[10px] text-[#5c6d66]">وقت مقترح تلقائياً: {preset.reasonAr}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingReminderSlot(null)}
                      className="rounded-lg bg-[#0f2e25] px-2.5 py-0.5 font-bold text-[#f6de9b]"
                    >
                      تم
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Clean 1-line Weekly & Monthly Overview Strip */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#f8f3e6] px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-[#2a3b34]">
            <span>
              <strong>الأسبوع:</strong> {formatShortArabicTime(schedule.weeklyRemainingMin)}
            </span>
            <span className="text-[#c5a463]">•</span>
            <span>
              <strong>الشهر:</strong> {formatShortArabicTime(schedule.monthlyRemainingMin)}
            </span>
            <span className="text-[#c5a463]">•</span>
            <span>
              <strong>الختمة #{schedule.khatmaCycle}:</strong> {schedule.khatmaPercent}%
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenFullSchedule}
            className="inline-flex items-center gap-1 font-extrabold text-[#0f2e25] hover:underline"
          >
            <span>جدول الأسبوع والشهر</span>
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
};
