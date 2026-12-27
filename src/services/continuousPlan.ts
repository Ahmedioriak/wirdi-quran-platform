import { db, getKV, setKV, type ReviewLogRecord, type SrsCardRecord } from '../db/wirdiDb';
import { readPlanMirrorSync, savePlanMirrorSync } from './memoryService';
import {
  getHalfHizbRangeMeta,
  TOTAL_HALF_HIZBS,
  TOTAL_PAGES,
  type DailyHalfHizbSpan,
  type SegmentRangeMeta,
} from '../data/quranMeta';
import { recordPageReview } from './spacedRepetition';

export interface SpacedListenStage {
  dayNumber: 1 | 2 | 4 | 7 | 14 | 30;
  offsetDays: number;
  listensRequired: number;
  labelAr: string;
}

export const HALF_HIZB_REPEAT_SCHEDULE: readonly SpacedListenStage[] = [
  { dayNumber: 1, offsetDays: 0, listensRequired: 2, labelAr: 'اليوم الأول (مرتان)' },
  { dayNumber: 2, offsetDays: 1, listensRequired: 1, labelAr: 'اليوم الثاني (مرة)' },
  { dayNumber: 4, offsetDays: 3, listensRequired: 1, labelAr: 'اليوم الرابع (مرة)' },
  { dayNumber: 7, offsetDays: 6, listensRequired: 1, labelAr: 'اليوم السابع (مرة)' },
  { dayNumber: 14, offsetDays: 13, listensRequired: 1, labelAr: 'اليوم الرابع عشر (مرة)' },
  { dayNumber: 30, offsetDays: 29, listensRequired: 1, labelAr: 'اليوم الثلاثون (مرة)' },
] as const;

export interface DailyUnitOption {
  spanHalfHizbs: DailyHalfHizbSpan;
  labelAr: string;
  approxPagesLabel: string;
  khatmaDays: number;
  estimatedMinPerListen: number;
}

export const DAILY_UNIT_OPTIONS: readonly DailyUnitOption[] = [
  {
    spanHalfHizbs: 1,
    labelAr: 'نصف حزب',
    approxPagesLabel: '5 صفحات تقريباً',
    khatmaDays: 120,
    estimatedMinPerListen: 14,
  },
  {
    spanHalfHizbs: 2,
    labelAr: 'حزب',
    approxPagesLabel: '10 صفحات تقريباً',
    khatmaDays: 60,
    estimatedMinPerListen: 28,
  },
  {
    spanHalfHizbs: 3,
    labelAr: 'حزب ونصف',
    approxPagesLabel: '15 صفحة تقريباً',
    khatmaDays: 40,
    estimatedMinPerListen: 42,
  },
  {
    spanHalfHizbs: 4,
    labelAr: 'حزبين (جزء)',
    approxPagesLabel: '20 صفحة تقريباً',
    khatmaDays: 30,
    estimatedMinPerListen: 56,
  },
] as const;

export interface DailyUnitTimeProjection {
  /** Day 1: 2 listens of the new segment */
  afterDayMin: number;
  /** After 1 week (Day 7): 2 new + 3 spaced reviews = 5 listens/day */
  afterWeekMin: number;
  /** After 1 month (Day 30+ steady state): 2 new + 5 spaced reviews = 7 listens/day */
  afterMonthMin: number;
}

export function getDailyUnitTimeProjection(option: DailyUnitOption): DailyUnitTimeProjection {
  return {
    afterDayMin: option.estimatedMinPerListen * 2,
    afterWeekMin: option.estimatedMinPerListen * 5,
    afterMonthMin: option.estimatedMinPerListen * 7,
  };
}

export function getDailyUnitOption(span: DailyHalfHizbSpan): DailyUnitOption {
  return DAILY_UNIT_OPTIONS.find((o) => o.spanHalfHizbs === span) ?? DAILY_UNIT_OPTIONS[0];
}

export type DailySlotId = 'after_fajr' | 'during_work' | 'after_dhuhr' | 'evening';
export type ListeningStyleId = 'background' | 'focused' | 'recall';

export interface ContinuousPlanConfig {
  startDateKey: string;
  manualDayOffset: number;
  startingHalfHizb: number;
  /** Daily pace chosen by user: 1 = نصف حزب, 2 = حزب, 3 = حزب ونصف, 4 = جزء */
  dailyHalfHizbs: DailyHalfHizbSpan;
  completedTaskIds: string[];
  updatedAt: number;
}

export function getDayKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function parseDayKeyUtcMs(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

export function diffDaysBetweenKeys(fromKey: string, toKey: string): number {
  const ms = parseDayKeyUtcMs(toKey) - parseDayKeyUtcMs(fromKey);
  return Math.max(0, Math.floor(ms / 86_400_000));
}

export function createDefaultContinuousPlan(now = new Date()): ContinuousPlanConfig {
  return {
    startDateKey: getDayKey(now),
    manualDayOffset: 0,
    startingHalfHizb: 1,
    dailyHalfHizbs: 1,
    completedTaskIds: [],
    updatedAt: now.getTime(),
  };
}

export const DEFAULT_CONTINUOUS_PLAN: ContinuousPlanConfig = createDefaultContinuousPlan();

export function getIsoWeekKey(now = new Date()): string {
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getMonthKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Pure deterministic mapping: given 0-based journey dayIndex and chosen daily unit (1, 2, 3, or 4 half-hizbs),
 * returns that day's exact SegmentRangeMeta and Khatma cycle — rolls seamlessly from 120 -> 1 so tasks NEVER stop!
 */
export function getSegmentForDayIndex(
  dayIndex: number,
  dailyHalfHizbs: DailyHalfHizbSpan = 1,
  startingHalfHizb = 1,
): { segment: SegmentRangeMeta; khatmaCycle: number; unitsPerKhatma: number } {
  const safeDay = Math.max(0, Math.trunc(dayIndex));
  const totalOffsetHalfHizbs = (startingHalfHizb - 1) + safeDay * dailyHalfHizbs;
  const startHalfHizb = (totalOffsetHalfHizbs % TOTAL_HALF_HIZBS) + 1;
  const khatmaCycle = Math.floor(totalOffsetHalfHizbs / TOTAL_HALF_HIZBS) + 1;
  return {
    segment: getHalfHizbRangeMeta(startHalfHizb, dailyHalfHizbs),
    khatmaCycle,
    unitsPerKhatma: Math.ceil(TOTAL_HALF_HIZBS / dailyHalfHizbs),
  };
}

export interface DueReviewSegment {
  segment: SegmentRangeMeta;
  startedDayIndex: number;
  stageDayNumber: 2 | 4 | 7 | 14 | 30;
  stageLabelAr: string;
}

export function getDueReviewSegmentsForDay(
  dayIndex: number,
  dailyHalfHizbs: DailyHalfHizbSpan = 1,
  startingHalfHizb = 1,
): DueReviewSegment[] {
  const reviews: DueReviewSegment[] = [];
  const stageMap: Array<{ offset: number; dayNumber: 2 | 4 | 7 | 14 | 30; label: string }> = [
    { offset: 1, dayNumber: 2, label: 'مراجعة اليوم الثاني' },
    { offset: 3, dayNumber: 4, label: 'مراجعة اليوم الرابع' },
    { offset: 6, dayNumber: 7, label: 'مراجعة اليوم السابع' },
    { offset: 13, dayNumber: 14, label: 'مراجعة اليوم الرابع عشر' },
    { offset: 29, dayNumber: 30, label: 'مراجعة اليوم الثلاثين (الاستماع 7/7)' },
  ];

  for (const st of stageMap) {
    const startedDay = dayIndex - st.offset;
    if (startedDay >= 0) {
      const { segment } = getSegmentForDayIndex(startedDay, dailyHalfHizbs, startingHalfHizb);
      reviews.push({
        segment,
        startedDayIndex: startedDay,
        stageDayNumber: st.dayNumber,
        stageLabelAr: st.label,
      });
    }
  }
  return reviews;
}

export interface DailySlotTask {
  id: string;
  slotId: DailySlotId;
  slotLabelAr: string;
  title: string;
  subtitle: string;
  listeningStyle: ListeningStyleId;
  listeningStyleAr: string;
  startHalfHizb: number;
  spanHalfHizbs: DailyHalfHizbSpan;
  startPage: number;
  endPage: number;
  estimatedMin: number;
  /** Actual minutes listened on this station's pages today (including repeated listens 2×, 3×...) */
  listenedMinToday: number;
  /** Real completed listen passes on this station's pages today (0, 1, 2, 3...) */
  listenPassesToday: number;
  completed: boolean;
  stageBadgeAr: string;
}

export interface WeeklyDayRow {
  dayIndex: number;
  dayNameAr: string;
  dateShortAr: string;
  isToday: boolean;
  newSegment: SegmentRangeMeta;
  reviews: DueReviewSegment[];
  estimatedMin: number;
}

export interface PeriodTaskItem {
  id: string;
  period: 'weekly' | 'monthly';
  title: string;
  subtitle: string;
  estimatedMin: number;
  completed: boolean;
  progressCurrent?: number;
  progressTarget?: number;
  progressUnit?: string;
  startHalfHizb?: number;
  spanHalfHizbs?: DailyHalfHizbSpan;
  surahNumber?: number;
  startPage?: number;
}

export interface ContinuousScheduleSummary {
  dayIndex: number;
  journeyDayNumber: number;
  dateLabelAr: string;
  unitOption: DailyUnitOption;
  khatmaCycle: number;
  khatmaPercent: number;
  todaySegment: SegmentRangeMeta;
  todayDueReviews: DueReviewSegment[];
  dailySlotTasks: DailySlotTask[];
  weeklyTable: WeeklyDayRow[];
  weeklyTasks: PeriodTaskItem[];
  monthlyTasks: PeriodTaskItem[];
  dailyTotalMin: number;
  dailyRemainingMin: number;
  /** Bonus minutes listened today beyond today's planned target (e.g., repeating a station 2× or 3×) */
  dailyExtraMin: number;
  dailyCompletedCount: number;
  weeklyTotalMin: number;
  weeklyRemainingMin: number;
  monthlyTotalMin: number;
  monthlyRemainingMin: number;
  todayListenedMin: number;
  weekListenedMin: number;
  monthListenedMin: number;
  completedFull7ListenCount: number;
  streakDays: number;
}

export async function loadContinuousPlan(): Promise<ContinuousPlanConfig> {
  const mirror = readPlanMirrorSync<Partial<ContinuousPlanConfig>>();
  const saved = await getKV<Partial<ContinuousPlanConfig>>('continuousPlanV2');
  const chosen =
    mirror && (!saved || (mirror.updatedAt ?? 0) > (saved.updatedAt ?? 0)) ? mirror : saved;
  if (!chosen || !chosen.startDateKey) {
    const fresh = createDefaultContinuousPlan();
    savePlanMirrorSync(fresh);
    await setKV('continuousPlanV2', fresh);
    return fresh;
  }
  const span = chosen.dailyHalfHizbs;
  const validSpan: DailyHalfHizbSpan = span === 1 || span === 2 || span === 3 || span === 4 ? span : 1;
  const normalized = { ...createDefaultContinuousPlan(), ...chosen, dailyHalfHizbs: validSpan };
  savePlanMirrorSync(normalized);
  return normalized;
}

export async function saveContinuousPlan(plan: ContinuousPlanConfig): Promise<void> {
  const stamped = { ...plan, updatedAt: Date.now() };
  savePlanMirrorSync(stamped);
  await setKV('continuousPlanV2', stamped);
}

export function buildContinuousSchedule(params: {
  plan: ContinuousPlanConfig;
  cards: SrsCardRecord[];
  logs: ReviewLogRecord[];
  liveSessionListenSec: number;
  liveListeningPage?: number;
  now?: Date;
}): ContinuousScheduleSummary {
  const now = params.now ?? new Date();
  const todayKey = getDayKey(now);
  const weekKey = getIsoWeekKey(now);
  const monthKey = getMonthKey(now);
  const completedSet = new Set(params.plan.completedTaskIds);

  const span = params.plan.dailyHalfHizbs;
  const unitOption = getDailyUnitOption(span);
  const minPerListen = unitOption.estimatedMinPerListen;

  const elapsedCalendarDays = diffDaysBetweenKeys(params.plan.startDateKey, todayKey);
  const dayIndex = Math.max(0, elapsedCalendarDays + params.plan.manualDayOffset);
  const { segment: todaySegment, khatmaCycle } = getSegmentForDayIndex(
    dayIndex,
    span,
    params.plan.startingHalfHizb,
  );
  const todayDueReviews = getDueReviewSegmentsForDay(dayIndex, span, params.plan.startingHalfHizb);

  const startOfDayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfWeekMs = startOfDayMs - ((now.getDay() + 1) % 7) * 86_400_000;
  const startOfMonthMs = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

  const liveSec = Math.max(0, Math.round(params.liveSessionListenSec));
  let todaySec = liveSec;
  let weekSec = liveSec;
  let monthSec = liveSec;

  // Track actual seconds listened per Mushaf page today so repeating a station 2× or 3× is measured accurately
  const todaySecByPage = new Map<number, number>();
  if (liveSec > 0 && params.liveListeningPage) {
    todaySecByPage.set(params.liveListeningPage, liveSec);
  }
  for (const l of params.logs) {
    if (l.timestamp >= startOfDayMs) {
      todaySec += l.durationSec;
      todaySecByPage.set(l.pageNumber, (todaySecByPage.get(l.pageNumber) ?? 0) + l.durationSec);
    }
    if (l.timestamp >= startOfWeekMs) weekSec += l.durationSec;
    if (l.timestamp >= startOfMonthMs) monthSec += l.durationSec;
  }
  const todayListenedMin = Math.round(todaySec / 60);
  const weekListenedMin = Math.round(weekSec / 60);
  const monthListenedMin = Math.round(monthSec / 60);

  const getSegmentListeningToday = (startPage: number, endPage: number, targetMin: number) => {
    let sec = 0;
    for (const [pg, s] of todaySecByPage.entries()) {
      if (pg >= startPage && pg <= endPage) sec += s;
    }
    const mins = Math.round(sec / 60);
    const fullPassSec = Math.max(60, targetMin * 60);
    // Count completed listen passes: >= 80% of target counts as 1×, repeated cycles count as 2×, 3×...
    const passes = sec >= fullPassSec * 0.8 ? Math.max(1, Math.floor((sec + fullPassSec * 0.2) / fullPassSec)) : 0;
    return { listenedMinToday: mins, listenPassesToday: passes };
  };

  // ---- 4 DAILY TIME SLOTS ----
  const dailySlotTasks: DailySlotTask[] = [];

  const fajrId = `day:${dayIndex}:s${span}:fajr:hh${todaySegment.startHalfHizb}`;
  dailySlotTasks.push({
    id: fajrId,
    slotId: 'after_fajr',
    slotLabelAr: 'بعد الفجر',
    title: `المقطع الجديد: ${todaySegment.labelAr}`,
    subtitle: `${todaySegment.surahRangeAr} • ص ${todaySegment.startPage}–${todaySegment.endPage} (${todaySegment.pageCount} صفحات) — الاستماع الأول من 2`,
    listeningStyle: 'focused',
    listeningStyleAr: 'استماع مركّز مع القارئ',
    startHalfHizb: todaySegment.startHalfHizb,
    spanHalfHizbs: span,
    startPage: todaySegment.startPage,
    endPage: todaySegment.endPage,
    estimatedMin: minPerListen,
    ...getSegmentListeningToday(todaySegment.startPage, todaySegment.endPage, minPerListen),
    completed: completedSet.has(fajrId),
    stageBadgeAr: 'اليوم الأول (1/2)',
  });

  const workId = `day:${dayIndex}:s${span}:work:hh${todaySegment.startHalfHizb}`;
  dailySlotTasks.push({
    id: workId,
    slotId: 'during_work',
    slotLabelAr: 'أثناء العمل',
    title: `إعادة المقطع الجديد: ${todaySegment.labelAr}`,
    subtitle: `نفس المقطع (ص ${todaySegment.startPage}–${todaySegment.endPage}) — الاستماع الثاني لإتمام مرتي اليوم الأول`,
    listeningStyle: 'background',
    listeningStyleAr: 'استماع خلفي أثناء العمل',
    startHalfHizb: todaySegment.startHalfHizb,
    spanHalfHizbs: span,
    startPage: todaySegment.startPage,
    endPage: todaySegment.endPage,
    estimatedMin: minPerListen,
    ...getSegmentListeningToday(todaySegment.startPage, todaySegment.endPage, minPerListen),
    completed: completedSet.has(workId),
    stageBadgeAr: 'اليوم الأول (2/2)',
  });

  const dhuhrReviews = todayDueReviews.filter((_, i) => i % 2 === 0);
  const eveningReviews = todayDueReviews.filter((_, i) => i % 2 === 1);

  if (dhuhrReviews.length > 0) {
    for (const rev of dhuhrReviews) {
      const id = `day:${dayIndex}:s${span}:dhuhr:hh${rev.segment.startHalfHizb}:d${rev.stageDayNumber}`;
      dailySlotTasks.push({
        id,
        slotId: 'after_dhuhr',
        slotLabelAr: 'بعد الظهر',
        title: `${rev.stageLabelAr}: ${rev.segment.shortCodeAr}`,
        subtitle: `${rev.segment.surahRangeAr} • ص ${rev.segment.startPage}–${rev.segment.endPage}`,
        listeningStyle: 'focused',
        listeningStyleAr: 'استماع مركّز للمراجعة',
        startHalfHizb: rev.segment.startHalfHizb,
        spanHalfHizbs: span,
        startPage: rev.segment.startPage,
        endPage: rev.segment.endPage,
        estimatedMin: minPerListen,
        ...getSegmentListeningToday(rev.segment.startPage, rev.segment.endPage, minPerListen),
        completed: completedSet.has(id),
        stageBadgeAr: `اليوم ${rev.stageDayNumber}`,
      });
    }
  } else {
    const dhuhrPrepId = `day:${dayIndex}:s${span}:dhuhr:prep`;
    dailySlotTasks.push({
      id: dhuhrPrepId,
      slotId: 'after_dhuhr',
      slotLabelAr: 'بعد الظهر',
      title: `متابعة مركّزة لآيات ${todaySegment.shortCodeAr}`,
      subtitle: `بما أن هذا يومك الأول فلا توجد مقاطع سابقة بعد؛ غداً تبدأ مراجعة ${todaySegment.shortCodeAr} تلقائياً`,
      listeningStyle: 'focused',
      listeningStyleAr: 'استماع مركّز (5 دقائق)',
      startHalfHizb: todaySegment.startHalfHizb,
      spanHalfHizbs: span,
      startPage: todaySegment.startPage,
      endPage: todaySegment.endPage,
      estimatedMin: 5,
      ...getSegmentListeningToday(todaySegment.startPage, todaySegment.endPage, 5),
      completed: completedSet.has(dhuhrPrepId),
      stageBadgeAr: 'تهيئة المراجعة',
    });
  }

  if (eveningReviews.length > 0) {
    for (const rev of eveningReviews) {
      const id = `day:${dayIndex}:s${span}:evening:hh${rev.segment.startHalfHizb}:d${rev.stageDayNumber}`;
      dailySlotTasks.push({
        id,
        slotId: 'evening',
        slotLabelAr: 'أثناء المساء',
        title: `${rev.stageLabelAr}: ${rev.segment.shortCodeAr}`,
        subtitle: `${rev.segment.surahRangeAr} • ص ${rev.segment.startPage}–${rev.segment.endPage} (مع توقف للاسترجاع)`,
        listeningStyle: 'recall',
        listeningStyleAr: 'استرجاع: أوقف القارئ وأكمل الآية',
        startHalfHizb: rev.segment.startHalfHizb,
        spanHalfHizbs: span,
        startPage: rev.segment.startPage,
        endPage: rev.segment.endPage,
        estimatedMin: minPerListen,
        ...getSegmentListeningToday(rev.segment.startPage, rev.segment.endPage, minPerListen),
        completed: completedSet.has(id),
        stageBadgeAr: `اليوم ${rev.stageDayNumber}`,
      });
    }
  }

  const eveningRecallId = `day:${dayIndex}:s${span}:evening:recall:hh${todaySegment.startHalfHizb}`;
  dailySlotTasks.push({
    id: eveningRecallId,
    slotId: 'evening',
    slotLabelAr: 'أثناء المساء',
    title: `جلسة استرجاع قصيرة: أوقف القارئ وأكمل الآية بنفسك`,
    subtitle: `5 دقائق استرجاع على ص ${todaySegment.startPage}–${todaySegment.endPage} (${todaySegment.surahRangeAr}) لتعميق التذكر`,
    listeningStyle: 'recall',
    listeningStyleAr: 'استرجاع ذاتي (5 دقائق)',
    startHalfHizb: todaySegment.startHalfHizb,
    spanHalfHizbs: span,
    startPage: todaySegment.startPage,
    endPage: todaySegment.endPage,
    estimatedMin: 5,
    ...getSegmentListeningToday(todaySegment.startPage, todaySegment.endPage, 5),
    completed: completedSet.has(eveningRecallId),
    stageBadgeAr: 'استرجاع يومي',
  });

  // ---- 7-DAY WEEKLY ROLLING TABLE ----
  const weeklyTable: WeeklyDayRow[] = Array.from({ length: 7 }, (_, offset) => {
    const dIdx = dayIndex + offset;
    const dateObj = new Date(now.getTime() + offset * 86_400_000);
    const { segment } = getSegmentForDayIndex(dIdx, span, params.plan.startingHalfHizb);
    const revs = getDueReviewSegmentsForDay(dIdx, span, params.plan.startingHalfHizb);
    const estMin = 2 * minPerListen + revs.length * minPerListen + 5;
    return {
      dayIndex: dIdx,
      dayNameAr: dateObj.toLocaleDateString('ar-SA', { weekday: 'long' }),
      dateShortAr: dateObj.toLocaleDateString('ar-SA', { day: 'numeric', month: 'short' }),
      isToday: offset === 0,
      newSegment: segment,
      reviews: revs,
      estimatedMin: estMin,
    };
  });

  const weeklyTotalMin = weeklyTable.reduce((acc, r) => acc + r.estimatedMin, 0);
  const weekCompletedUnits = Math.min(7, (dayIndex % 7) + (dailySlotTasks[0].completed ? 1 : 0));
  const approxWeekPages = span * 5 * 7;

  const weeklyTasks: PeriodTaskItem[] = [
    {
      id: `weekly:${weekKey}:s${span}:units`,
      period: 'weekly',
      title: `إتمام 7 مقاطع (${unitOption.labelAr} يومياً ≈ ${approxWeekPages} صفحة هذا الأسبوع)`,
      subtitle: `معدل مستمر لا يتوقف — المنجز ${weekCompletedUnits} من 7 أيام`,
      estimatedMin: Math.max(minPerListen, (7 - weekCompletedUnits) * 2 * minPerListen),
      completed: completedSet.has(`weekly:${weekKey}:s${span}:units`) || weekCompletedUnits >= 7,
      progressCurrent: weekCompletedUnits,
      progressTarget: 7,
      progressUnit: 'يوم',
      startHalfHizb: todaySegment.startHalfHizb,
      spanHalfHizbs: span,
      startPage: todaySegment.startPage,
    },
    {
      id: `weekly:${weekKey}:s${span}:reviews`,
      period: 'weekly',
      title: `الالتزام بمراجعات اليوم 2 و4 و7 لهذا الأسبوع`,
      subtitle: `توزيع الاستماعات يبني الألفة مع الآيات بعد أسبوع واحد`,
      estimatedMin: Math.max(minPerListen * 2, weeklyTable.reduce((a, r) => a + r.reviews.length * minPerListen, 0)),
      completed: completedSet.has(`weekly:${weekKey}:s${span}:reviews`),
      startHalfHizb: todayDueReviews[0]?.segment.startHalfHizb ?? todaySegment.startHalfHizb,
      spanHalfHizbs: span,
      startPage: todayDueReviews[0]?.segment.startPage ?? todaySegment.startPage,
    },
    {
      id: `weekly:${weekKey}:kahf`,
      period: 'weekly',
      title: `سورة الكهف الأسبوعية (ورد الجمعة — ص 293–304)`,
      subtitle: `تتجدد كل أسبوع تلقائياً بصوت قارئك المختار`,
      estimatedMin: 25,
      completed: completedSet.has(`weekly:${weekKey}:kahf`),
      surahNumber: 18,
      startPage: 293,
    },
  ];

  // ---- MONTHLY CONTINUOUS TASKS ----
  const monthCompletedDays = Math.min(30, (dayIndex % 30) + (dailySlotTasks[0].completed ? 1 : 0));
  const completedFull7ListenCount = Math.max(0, dayIndex - 29);
  const monthlyJuzApprox = Number(((30 * span) / 4).toFixed(1));

  const monthlyTasks: PeriodTaskItem[] = [
    {
      id: `monthly:${monthKey}:s${span}:units`,
      period: 'monthly',
      title: `إنجاز 30 يوماً بمعدل ${unitOption.labelAr} يومياً (${monthlyJuzApprox} جزء شهرياً)`,
      subtitle: `ختم القرآن كاملاً كل ${unitOption.khatmaDays} يوماً ثم تبدأ الدورة التالية تلقائياً`,
      estimatedMin: Math.max(30, (30 - monthCompletedDays) * 2 * minPerListen),
      completed: completedSet.has(`monthly:${monthKey}:s${span}:units`) || monthCompletedDays >= 30,
      progressCurrent: monthCompletedDays,
      progressTarget: 30,
      progressUnit: 'يوم',
      startHalfHizb: todaySegment.startHalfHizb,
      spanHalfHizbs: span,
      startPage: todaySegment.startPage,
    },
    {
      id: `monthly:${monthKey}:day30-milestones`,
      period: 'monthly',
      title: `إتمام دورة الـ 7 استماعات (محطتا اليوم 14 واليوم 30)`,
      subtitle: `المقاطع التي أتمت 7 استماعات موزعة على شهر: ${completedFull7ListenCount} مقطع`,
      estimatedMin: 60,
      completed: completedSet.has(`monthly:${monthKey}:day30-milestones`),
      progressCurrent: Math.min(30, completedFull7ListenCount),
      progressTarget: 30,
      progressUnit: 'مقطع',
      startHalfHizb: todaySegment.startHalfHizb,
      spanHalfHizbs: span,
      startPage: todaySegment.startPage,
    },
    {
      id: `monthly:${monthKey}:khatma-cycle`,
      period: 'monthly',
      title: `مسار الختمة المستمرة #${khatmaCycle} (ص ${todaySegment.startPage}–${todaySegment.endPage} / ${TOTAL_PAGES})`,
      subtitle: `تقدّمك: نصف الحزب ${todaySegment.endHalfHizb} من ${TOTAL_HALF_HIZBS} — تبدأ الختمة #${khatmaCycle + 1} تلقائياً دون توقف`,
      estimatedMin: 30,
      completed: false,
      progressCurrent: todaySegment.endHalfHizb,
      progressTarget: TOTAL_HALF_HIZBS,
      progressUnit: 'نصف حزب',
      startHalfHizb: todaySegment.startHalfHizb,
      spanHalfHizbs: span,
      startPage: todaySegment.startPage,
    },
  ];

  const dailyTotalMin = dailySlotTasks.reduce((acc, t) => acc + t.estimatedMin, 0);
  const uncheckedTasksMin = dailySlotTasks.reduce((acc, t) => acc + (t.completed ? 0 : t.estimatedMin), 0);
  // Real audio listening immediately counts toward today's remaining time even before checking boxes,
  // and repeating the same station 2× or 3× counts as real listening + extra mastery minutes!
  const dailyRemainingMin = Math.max(0, Math.min(uncheckedTasksMin, dailyTotalMin - todayListenedMin));
  const dailyExtraMin = Math.max(0, todayListenedMin - dailyTotalMin);
  const weeklyRemainingMin = Math.max(0, weeklyTotalMin - weekListenedMin);
  const monthlyTotalMin = 30 * (2 * minPerListen + 3 * minPerListen);
  const monthlyRemainingMin = Math.max(0, monthlyTotalMin - monthListenedMin);

  const dateLabelAr = now.toLocaleDateString('ar-SA', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  // Compute consecutive active days streak from review logs + completed daily tasks
  const activeDayKeys = new Set<string>();
  for (const log of params.logs) {
    activeDayKeys.add(getDayKey(new Date(log.timestamp)));
  }
  for (const tid of params.plan.completedTaskIds) {
    const m = /^day:(\d+):/.exec(tid);
    if (m) {
      const idx = Number(m[1]);
      if (Number.isFinite(idx)) {
        const dMs = parseDayKeyUtcMs(params.plan.startDateKey) + idx * 86_400_000;
        activeDayKeys.add(getDayKey(new Date(dMs)));
      }
    }
  }
  let streakDays = 0;
  const cursor = new Date(now);
  if (!activeDayKeys.has(getDayKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeDayKeys.has(getDayKey(cursor))) {
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return {
    dayIndex,
    journeyDayNumber: dayIndex + 1,
    dateLabelAr,
    unitOption,
    khatmaCycle,
    khatmaPercent: Math.round((todaySegment.endHalfHizb / TOTAL_HALF_HIZBS) * 100),
    todaySegment,
    todayDueReviews,
    dailySlotTasks,
    weeklyTable,
    weeklyTasks,
    monthlyTasks,
    dailyTotalMin,
    dailyRemainingMin,
    dailyExtraMin,
    dailyCompletedCount: dailySlotTasks.filter((t) => t.completed).length,
    weeklyTotalMin,
    weeklyRemainingMin,
    monthlyTotalMin,
    monthlyRemainingMin,
    todayListenedMin,
    weekListenedMin,
    monthListenedMin,
    completedFull7ListenCount,
    streakDays,
  };
}

export async function markDailySlotCompleted(
  plan: ContinuousPlanConfig,
  task: DailySlotTask,
  reciterId: string,
): Promise<ContinuousPlanConfig> {
  const nextCompleted = new Set(plan.completedTaskIds);
  nextCompleted.add(task.id);

  const modeMap = {
    background: 'background_listen',
    focused: 'mushaf_follow',
    recall: 'active_recall',
  } as const;

  // Avoid double-counting minutes if the user already listened to this station via the audio player today
  const now = new Date();
  const startOfDayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const alreadyLoggedSec = (
    await db.reviewLogs
      .where('timestamp')
      .aboveOrEqual(startOfDayMs)
      .filter((l) => l.pageNumber >= task.startPage && l.pageNumber <= task.endPage)
      .toArray()
  ).reduce((acc, l) => acc + l.durationSec, 0);
  const targetSec = task.estimatedMin * 60;
  const remainingCreditSec = alreadyLoggedSec >= targetSec ? 0 : targetSec - alreadyLoggedSec;

  await recordPageReview({
    pageNumber: task.startPage,
    mode: modeMap[task.listeningStyle],
    grade: 'good',
    durationSec: remainingCreditSec,
    reciterId,
  });

  const updated: ContinuousPlanConfig = {
    ...plan,
    completedTaskIds: Array.from(nextCompleted).slice(-400),
    updatedAt: Date.now(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

export async function markPeriodTaskCompleted(
  plan: ContinuousPlanConfig,
  taskId: string,
): Promise<ContinuousPlanConfig> {
  const nextCompleted = new Set(plan.completedTaskIds);
  nextCompleted.add(taskId);
  const updated: ContinuousPlanConfig = {
    ...plan,
    completedTaskIds: Array.from(nextCompleted).slice(-400),
    updatedAt: Date.now(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

export async function advanceToNextHalfHizbDay(
  plan: ContinuousPlanConfig,
): Promise<ContinuousPlanConfig> {
  const updated: ContinuousPlanConfig = {
    ...plan,
    manualDayOffset: plan.manualDayOffset + 1,
    updatedAt: Date.now(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

export async function stepBackToPreviousHalfHizbDay(
  plan: ContinuousPlanConfig,
  now = new Date(),
): Promise<ContinuousPlanConfig> {
  const elapsed = diffDaysBetweenKeys(plan.startDateKey, getDayKey(now));
  const currentDayIndex = elapsed + plan.manualDayOffset;
  if (currentDayIndex <= 0) {
    return resetPlanToBeginning(plan, now);
  }
  const updated: ContinuousPlanConfig = {
    ...plan,
    manualDayOffset: plan.manualDayOffset - 1,
    updatedAt: Date.now(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

export async function resetPlanToBeginning(
  plan: ContinuousPlanConfig,
  now = new Date(),
  clearCompletedTasks = true,
): Promise<ContinuousPlanConfig> {
  const updated: ContinuousPlanConfig = {
    ...plan,
    startDateKey: getDayKey(now),
    manualDayOffset: 0,
    startingHalfHizb: 1,
    completedTaskIds: clearCompletedTasks ? [] : plan.completedTaskIds,
    updatedAt: now.getTime(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

export async function setDailyUnitPace(
  plan: ContinuousPlanConfig,
  dailyHalfHizbs: DailyHalfHizbSpan,
): Promise<ContinuousPlanConfig> {
  const updated: ContinuousPlanConfig = {
    ...plan,
    dailyHalfHizbs,
    updatedAt: Date.now(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

export async function getAllPlanData(): Promise<{
  plan: ContinuousPlanConfig;
  cards: SrsCardRecord[];
  logs: ReviewLogRecord[];
}> {
  const [plan, cards, logs] = await Promise.all([
    loadContinuousPlan(),
    db.srsCards.toArray(),
    db.reviewLogs.orderBy('timestamp').reverse().limit(1000).toArray(),
  ]);
  return { plan, cards, logs };
}
