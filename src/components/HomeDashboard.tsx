import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  BookmarkCheck,
  Briefcase,
  Check,
  Clock,
  EyeOff,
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

interface HomeDashboardProps {
  audioSnap: AudioEngineSnapshot;
  memory: WirdiMemoryState;
  onOpenMushafPage: (page: number, enableRecitationMode?: boolean) => void;
  onResumeFromMemory: () => void;
  onRestartFromBeginning: () => void;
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
  onOpenMushafPage,
  onResumeFromMemory,
  onRestartFromBeginning,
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
    <section className="mx-auto mb-4 max-w-3xl space-y-3">
      {/* 0. Saved Memory Strip ("ذاكرة آخر موضع وصلت إليه") */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#c8a863]/70 bg-[#fdf8ea] px-3.5 py-2.5 shadow-2xs">
        <div className="flex min-w-0 items-center gap-2">
          <BookmarkCheck className="h-4 w-4 shrink-0 text-[#0f2e25]" />
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-[#7a560f]">ذاكرة آخر موضع وصلت إليه (محفوظة تلقائياً):</div>
            <div className="truncate text-xs font-extrabold text-[#0f2e25]">
              {formatMemorySummaryAr(memory)}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onResumeFromMemory}
            className="inline-flex items-center gap-1 rounded-xl bg-[#0f2e25] px-3 py-1.5 text-[11px] font-bold text-[#f6de9b] hover:bg-[#194a3c]"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>أكمل من هنا</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenMushafPage(memory.lastPage, false)}
            className="inline-flex items-center gap-1 rounded-xl border border-[#d9c59a] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#0f2e25] hover:bg-[#f2e8d0]"
          >
            <BookOpen className="h-3 w-3" />
            <span>ص {memory.lastPage}</span>
          </button>
        </div>
      </div>

      {/* 1. Ultra-Simple Hero Card */}
      <div className="rounded-3xl border border-[#c8a863]/70 bg-gradient-to-l from-[#0f2e25] to-[#194a3c] p-4 text-white shadow-md sm:p-5">
        {/* Clean 1-row Daily Pace Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl bg-black/20 p-1">
            {DAILY_UNIT_OPTIONS.map((opt) => {
              const active = plan.dailyHalfHizbs === opt.spanHalfHizbs;
              return (
                <button
                  key={opt.spanHalfHizbs}
                  type="button"
                  onClick={() => void handleSelectUnit(opt.spanHalfHizbs)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                    active ? 'bg-[#d9ae4e] text-[#0d2820]' : 'text-emerald-100 hover:text-white'
                  }`}
                >
                  {opt.labelAr}
                </button>
              );
            })}
          </div>

          <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-bold text-[#f6de9b]">
            <Clock className="h-3.5 w-3.5" />
            <span>متبقي اليوم: {formatShortArabicTime(schedule.dailyRemainingMin)}</span>
          </span>
        </div>

        {/* Today's Title + Single Giant Play Button */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-white sm:text-xl">
              ورد اليوم: {schedule.todaySegment.shortCodeAr}
            </h2>
            <p className="mt-0.5 text-xs text-emerald-100/85">
              {schedule.todaySegment.surahRangeAr} • ص {schedule.todaySegment.startPage}–{schedule.todaySegment.endPage}{' '}
              • الشيخ {audioSnap.reciter.nameAr}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handlePlayToday()}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#d9ae4e] px-5 py-2.5 text-sm font-extrabold text-[#0d2820] shadow-md transition hover:bg-[#e8bf63] active:scale-98"
            >
              {audioSnap.isPlaying ? (
                <>
                  <Pause className="h-4 w-4 fill-current" />
                  <span>إيقاف مؤقت</span>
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
              className="inline-flex items-center gap-1 rounded-2xl bg-white/12 px-3 py-2.5 text-xs font-bold text-white hover:bg-white/20"
              title="فتح صفحة القرآن مباشرة"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>المصحف</span>
            </button>

            <button
              type="button"
              onClick={handleRecallPause}
              className="inline-flex items-center gap-1 rounded-2xl bg-white/12 px-3 py-2.5 text-xs font-bold text-[#f6de9b] hover:bg-white/20"
              title="أوقف القارئ وحاول إكمال الآية بنفسك"
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span>استرجاع</span>
            </button>

            <button
              type="button"
              onClick={() => void audioEngine.playSurah(schedule.todaySegment.firstSurah, { mode: 'continuous' })}
              className="inline-flex items-center gap-1 rounded-2xl bg-white/12 px-3 py-2.5 text-xs font-bold text-white hover:bg-white/20"
              title="تشغيل متواصل للقرآن أثناء العمل"
            >
              <Radio className="h-3.5 w-3.5" />
              <span>للعمل</span>
            </button>

            {!confirmRestart ? (
              <button
                type="button"
                onClick={() => setConfirmRestart(true)}
                className="inline-flex items-center gap-1 rounded-2xl border border-white/20 bg-white/8 px-3 py-2.5 text-xs font-bold text-emerald-100 hover:bg-white/20 hover:text-white"
                title="إعادة التعيين والبدء من أول سورة البقرة (اليوم الأول — صفحة 2)"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>ابدأ من البداية</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 rounded-2xl border border-amber-300/70 bg-black/30 px-2.5 py-1.5 text-xs">
                <span className="font-bold text-[#f6de9b]">البدء من أول البقرة؟</span>
                <button
                  type="button"
                  onClick={() => void handleRestartAll()}
                  className="rounded-xl bg-[#d9ae4e] px-2.5 py-1 font-extrabold text-[#0d2820] hover:bg-[#e8bf63]"
                >
                  نعم، ابدأ
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRestart(false)}
                  className="rounded-xl bg-white/15 px-2 py-1 font-bold text-white hover:bg-white/25"
                >
                  إلغاء
                </button>
              </div>
            )}
          </div>
        </div>

        {restartDoneNotice ? (
          <div className="mt-2.5 rounded-xl bg-emerald-400/20 px-3 py-1.5 text-xs font-bold text-emerald-100">
            تمت إعادة البدء من أول سورة البقرة (نصف حزب 1 • ص 2) ✓
          </div>
        ) : null}
      </div>

      {/* 2. Ultra-Clean Daily Checklist (Compact 1-line rows) */}
      <div className="rounded-3xl border border-[#d9c59a] bg-white p-3.5 shadow-xs sm:p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-[#0f2e25]">
            مهام اليوم ({schedule.dailyCompletedCount}/{schedule.dailySlotTasks.length})
          </h3>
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

        <div className="divide-y divide-[#f2ead8]">
          {schedule.dailySlotTasks.map((task) => (
            <div key={task.id} className="flex items-center justify-between gap-2.5 py-2.5 first:pt-0 last:pb-0">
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

              <div className="flex shrink-0 items-center gap-2">
                <span className="text-[11px] font-bold text-[#7a560f]">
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
          ))}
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
