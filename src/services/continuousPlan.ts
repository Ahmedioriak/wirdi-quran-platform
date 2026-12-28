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

export type DailyRepeatCount = 2 | 3 | 4 | 5;
export type ReviewRepeatCount = 1 | 2;
export type ReviewCadence = 'gradual' | 'intensive';

export const REVIEW_CADENCE_OPTIONS: readonly {
  cadence: ReviewCadence;
  labelAr: string;
  stagesLabelAr: string;
  hintAr: string;
}[] = [
  {
    cadence: 'gradual',
    labelAr: 'متدرج مريح (الافتراضي)',
    stagesLabelAr: 'اليوم 1، 2، 7، 14، 30',
    hintAr: 'اليوم 1 (جديد فقط)، أيام 2–6 (+1 مراجعة)، ثم تزيد بعد أسبوع وأسبوعين وشهر',
  },
  {
    cadence: 'intensive',
    labelAr: 'مكثّف (+ مراجعة اليوم 4)',
    stagesLabelAr: 'اليوم 1، 2، 4، 7، 14، 30',
    hintAr: 'يضيف مراجعة إضافية في اليوم الرابع لمن يريد تثبيتاً أسرع',
  },
] as const;

export function normalizeReviewCadence(value: unknown): ReviewCadence {
  return value === 'intensive' ? 'intensive' : 'gradual';
}

export interface DailyRepeatOption {
  count: DailyRepeatCount;
  labelAr: string;
  shortLabelAr: string;
  monthTotalListens: number;
  hintAr: string;
}

export const DAILY_REPEAT_OPTIONS: readonly DailyRepeatOption[] = [
  { count: 2, labelAr: 'مرتان يومياً', shortLabelAr: 'مرتان', monthTotalListens: 7, hintAr: 'الأساسي (7/شهر)' },
  { count: 3, labelAr: '3 مرات يومياً', shortLabelAr: '3 مرات', monthTotalListens: 8, hintAr: 'تثبيت أعلى (8/شهر)' },
  { count: 4, labelAr: '4 مرات يومياً', shortLabelAr: '4 مرات', monthTotalListens: 9, hintAr: 'تثبيت قوي (9/شهر)' },
  { count: 5, labelAr: '5 مرات يومياً', shortLabelAr: '5 مرات', monthTotalListens: 10, hintAr: 'تثبيت مكثف (10/شهر)' },
] as const;

export const REVIEW_REPEAT_OPTIONS: readonly { count: ReviewRepeatCount; labelAr: string; hintAr: string }[] = [
  { count: 1, labelAr: 'مرة واحدة لكل مراجعة', hintAr: 'الأساسي (مثلاً 5 جديد + مراجعة = 6)' },
  { count: 2, labelAr: 'مرتان لكل مراجعة', hintAr: 'تثبيت مضاعف (مثلاً 5 جديد + 2 = 7)' },
] as const;

export function normalizeDailyRepeatCount(value: unknown): DailyRepeatCount {
  return value === 2 || value === 3 || value === 4 || value === 5 ? value : 2;
}

export function normalizeReviewRepeatCount(value: unknown): ReviewRepeatCount {
  return value === 2 ? 2 : 1;
}

export function getSpacedRepeatSchedule(
  dayOneRepeats: DailyRepeatCount = 2,
  reviewRepeats: ReviewRepeatCount = 1,
  cadence: ReviewCadence = 'gradual',
): readonly SpacedListenStage[] {
  const safeDayOne = normalizeDailyRepeatCount(dayOneRepeats);
  const safeRev = normalizeReviewRepeatCount(reviewRepeats);
  const safeCadence = normalizeReviewCadence(cadence);
  const dayOneLabel = safeDayOne === 2 ? 'اليوم الأول (مرتان)' : `اليوم الأول (${safeDayOne} مرات)`;
  const revUnit = safeRev === 2 ? 'مرتان' : 'مرة';
  const all: SpacedListenStage[] = [
    { dayNumber: 1, offsetDays: 0, listensRequired: safeDayOne, labelAr: dayOneLabel },
    { dayNumber: 2, offsetDays: 1, listensRequired: safeRev, labelAr: `اليوم الثاني (${revUnit})` },
    ...(safeCadence === 'intensive'
      ? [{ dayNumber: 4 as const, offsetDays: 3, listensRequired: safeRev, labelAr: `اليوم الرابع (${revUnit})` }]
      : []),
    { dayNumber: 7, offsetDays: 6, listensRequired: safeRev, labelAr: `اليوم السابع (${revUnit})` },
    { dayNumber: 14, offsetDays: 13, listensRequired: safeRev, labelAr: `اليوم الرابع عشر (${revUnit})` },
    { dayNumber: 30, offsetDays: 29, listensRequired: safeRev, labelAr: `اليوم الثلاثون (${revUnit})` },
  ];
  return all;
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

export interface DailyUnitListenCounts {
  afterDayListens: number;
  afterWeekListens: number;
  afterMonthListens: number;
  afterWeekReviewListens: number;
  afterMonthReviewListens: number;
}

export function getDailyUnitListenCounts(
  dayOneRepeats: DailyRepeatCount = 2,
  reviewRepeats: ReviewRepeatCount = 1,
  cadence: ReviewCadence = 'gradual',
): DailyUnitListenCounts {
  const safeNew = normalizeDailyRepeatCount(dayOneRepeats);
  const safeRev = normalizeReviewRepeatCount(reviewRepeats);
  const safeCadence = normalizeReviewCadence(cadence);
  // Gradual (1,2,7,14,30): Day 1 = N, Days 2..6 = N+R, Day 7 = N+2R, Day 14 = N+3R, Day 30 = N+4R
  // Intensive (1,2,4,7,14,30): Day 1 = N, Day 4 = N+2R, Day 7 = N+3R, Day 14 = N+4R, Day 30 = N+5R
  const afterWeekReviewStages = safeCadence === 'intensive' ? 3 : 2;
  const afterMonthReviewStages = safeCadence === 'intensive' ? 5 : 4;
  const afterWeekReviewListens = afterWeekReviewStages * safeRev;
  const afterMonthReviewListens = afterMonthReviewStages * safeRev;
  return {
    afterDayListens: safeNew,
    afterWeekListens: safeNew + afterWeekReviewListens,
    afterMonthListens: safeNew + afterMonthReviewListens,
    afterWeekReviewListens,
    afterMonthReviewListens,
  };
}

export function getDailyUnitTimeProjection(
  option: DailyUnitOption,
  reciterMinPerHalfHizb?: number,
  dayOneRepeats: DailyRepeatCount = 2,
  reviewRepeats: ReviewRepeatCount = 1,
  cadence: ReviewCadence = 'gradual',
): DailyUnitTimeProjection {
  const counts = getDailyUnitListenCounts(dayOneRepeats, reviewRepeats, cadence);
  const unitMin =
    typeof reciterMinPerHalfHizb === 'number' && reciterMinPerHalfHizb > 0
      ? Math.round(reciterMinPerHalfHizb * option.spanHalfHizbs)
      : option.estimatedMinPerListen;
  return {
    afterDayMin: unitMin * counts.afterDayListens,
    afterWeekMin: unitMin * counts.afterWeekListens,
    afterMonthMin: unitMin * counts.afterMonthListens,
  };
}

export function getDailyUnitOption(span: DailyHalfHizbSpan): DailyUnitOption {
  return DAILY_UNIT_OPTIONS.find((o) => o.spanHalfHizbs === span) ?? DAILY_UNIT_OPTIONS[0];
}

export type DailySlotId = 'after_fajr' | 'during_work' | 'after_dhuhr' | 'evening';
export type ListeningStyleId = 'background' | 'focused' | 'recall';

export interface CompletedHalfHizbEntry {
  halfHizbNumber: number; // 1..120
  khatmaCycle: number; // 1, 2, ...
  completedOnDayKey: string; // "YYYY-MM-DD"
  /** 0-based active journey day on which this half-hizb was completed (keeps SRS immune to calendar pauses) */
  completedOnJourneyDay?: number;
  completedAt: number;
  source: 'station' | 'audio' | 'manual';
}

export interface ProgressLedgerSummary {
  currentKhatmaCycle: number;
  allEntries: CompletedHalfHizbEntry[];
  completedInCycle: number[];
  completedToday: number[];
  completedBeforeToday: number[];
  nextHalfHizb: number; // 1..120 — exact next uncompleted half-hizb
  highestCompleted: number;
  gapHalfHizbs: number[]; // any skipped/uncompleted half-hizbs before highestCompleted
  isContiguous: boolean;
  percentComplete: number;
  hasLedgerHistory: boolean;
}

export interface ContinuousPlanConfig {
  startDateKey: string;
  manualDayOffset: number;
  startingHalfHizb: number;
  /** Daily pace chosen by user: 1 = نصف حزب, 2 = حزب, 3 = حزب ونصف, 4 = جزء */
  dailyHalfHizbs: DailyHalfHizbSpan;
  /** Number of times to repeat today's new segment on Day 1 (2 = baseline, or 3 / 4 / 5) */
  dayOneRepeats?: DailyRepeatCount;
  /** Number of listens per due spaced-repetition review lesson (1 = baseline, or 2) */
  reviewRepeats?: ReviewRepeatCount;
  /** Review stage cadence: 'gradual' (Day 1,2,7,14,30) or 'intensive' (Day 1,2,4,7,14,30) */
  reviewCadence?: ReviewCadence;
  completedTaskIds: string[];
  /** Task IDs explicitly unchecked by the user (overrides audio/ledger auto-check cleanly) */
  uncheckedTaskIds?: string[];
  /** Internal authoritative completion ledger preventing skipped or repeated half-hizbs across pace changes */
  completedHalfHizbs?: CompletedHalfHizbEntry[];
  /** Strict daily-completion gate: number of journey days where ALL daily tasks were completed */
  completedDaysCount?: number;
  /** Calendar date ("YYYY-MM-DD") when the most recent journey day was 100% completed */
  lastCompletedCalendarKey?: string | null;
  /** Calendar date when the current unfinished day began */
  activeDayStartedOnKey?: string;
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
  const todayKey = getDayKey(now);
  return {
    startDateKey: todayKey,
    manualDayOffset: 0,
    startingHalfHizb: 1,
    dailyHalfHizbs: 1,
    dayOneRepeats: 2,
    reviewRepeats: 1,
    reviewCadence: 'gradual',
    completedTaskIds: [],
    uncheckedTaskIds: [],
    completedHalfHizbs: [],
    completedDaysCount: 0,
    lastCompletedCalendarKey: null,
    activeDayStartedOnKey: todayKey,
    updatedAt: now.getTime(),
  };
}

/**
 * Strict completion-gated day index:
 * - Never advances by calendar time alone if today's tasks are unfinished.
 * - Stays on the same day until ALL daily tasks are completed; once 100% completed,
 *   the next day's tasks automatically unlock on the following calendar day.
 */
export function computeActiveDayIndex(plan: ContinuousPlanConfig, todayKey: string): number {
  const completedDays = Math.max(0, Math.trunc(plan.completedDaysCount ?? 0));
  const finishedToday = Boolean(plan.lastCompletedCalendarKey && plan.lastCompletedCalendarKey === todayKey);
  let baseDay = finishedToday ? Math.max(0, completedDays - 1) : completedDays;

  if (!finishedToday && plan.completedHalfHizbs && plan.completedHalfHizbs.length > 0) {
    const span = plan.dailyHalfHizbs || 1;
    const priorJourneyDays = new Set<number>();
    for (const e of plan.completedHalfHizbs) {
      if (e.source === 'manual' || e.completedOnDayKey < todayKey) {
        const jDay =
          typeof e.completedOnJourneyDay === 'number'
            ? Math.max(0, Math.trunc(e.completedOnJourneyDay))
            : Math.floor((Math.max(1, Math.trunc(e.halfHizbNumber)) - 1) / span);
        priorJourneyDays.add(jDay);
      }
    }
    if (priorJourneyDays.size > baseDay) {
      baseDay = priorJourneyDays.size;
    }
  }

  return Math.max(0, baseDay + (plan.manualDayOffset ?? 0));
}

/**
 * Reconciles the internal completion ledger:
 * - Deduplicates any repeated half-hizb entries
 * - Finds the exact next uncompleted half-hizb (wrapping 120 -> 1 into Khatma +1)
 * - Detects any skipped/missing half-hizb gaps so no error or lost page ever occurs
 */
export function reconcileProgressLedger(
  rawEntries: CompletedHalfHizbEntry[] | undefined,
  todayKey: string,
): ProgressLedgerSummary {
  const dedupMap = new Map<string, CompletedHalfHizbEntry>();
  for (const e of rawEntries ?? []) {
    if (!e || typeof e.halfHizbNumber !== 'number') continue;
    const hh = Math.trunc(e.halfHizbNumber);
    if (hh < 1 || hh > TOTAL_HALF_HIZBS) continue;
    const cycle = Math.max(1, Math.trunc(e.khatmaCycle || 1));
    const key = `${cycle}:${hh}`;
    const existing = dedupMap.get(key);
    if (!existing || e.completedOnDayKey < existing.completedOnDayKey) {
      dedupMap.set(key, {
        halfHizbNumber: hh,
        khatmaCycle: cycle,
        completedOnDayKey: e.completedOnDayKey || todayKey,
        completedOnJourneyDay:
          typeof e.completedOnJourneyDay === 'number' ? Math.max(0, Math.trunc(e.completedOnJourneyDay)) : undefined,
        completedAt: e.completedAt || Date.now(),
        source: e.source || 'station',
      });
    }
  }

  const allEntries = Array.from(dedupMap.values()).sort(
    (a, b) => a.khatmaCycle - b.khatmaCycle || a.halfHizbNumber - b.halfHizbNumber,
  );

  let currentKhatmaCycle = 1;
  for (const e of allEntries) {
    if (e.khatmaCycle > currentKhatmaCycle) currentKhatmaCycle = e.khatmaCycle;
  }

  let cycleEntries = allEntries.filter((e) => e.khatmaCycle === currentKhatmaCycle);
  if (cycleEntries.length >= TOTAL_HALF_HIZBS) {
    currentKhatmaCycle += 1;
    cycleEntries = [];
  }

  const completedSet = new Set(cycleEntries.map((e) => e.halfHizbNumber));
  const completedInCycle = Array.from(completedSet).sort((a, b) => a - b);
  const completedToday = cycleEntries
    .filter((e) => e.completedOnDayKey === todayKey)
    .map((e) => e.halfHizbNumber)
    .sort((a, b) => a - b);
  const completedBeforeToday = cycleEntries
    .filter((e) => e.completedOnDayKey < todayKey)
    .map((e) => e.halfHizbNumber)
    .sort((a, b) => a - b);

  let nextHalfHizb = 1;
  while (nextHalfHizb <= TOTAL_HALF_HIZBS && completedSet.has(nextHalfHizb)) {
    nextHalfHizb += 1;
  }
  if (nextHalfHizb > TOTAL_HALF_HIZBS) nextHalfHizb = 1;

  const highestCompleted = completedInCycle.length ? completedInCycle[completedInCycle.length - 1] : 0;
  const gapHalfHizbs: number[] = [];
  for (let h = 1; h < highestCompleted; h++) {
    if (!completedSet.has(h)) gapHalfHizbs.push(h);
  }

  return {
    currentKhatmaCycle,
    allEntries,
    completedInCycle,
    completedToday,
    completedBeforeToday,
    nextHalfHizb,
    highestCompleted,
    gapHalfHizbs,
    isContiguous: gapHalfHizbs.length === 0,
    percentComplete: Math.round((completedInCycle.length / TOTAL_HALF_HIZBS) * 100),
    hasLedgerHistory: allEntries.length > 0,
  };
}

function getReviewStagesForCadence(
  cadence: ReviewCadence = 'gradual',
): Array<{ offset: number; dayNumber: 2 | 4 | 7 | 14 | 30; label: string }> {
  const safe = normalizeReviewCadence(cadence);
  return [
    { offset: 1, dayNumber: 2, label: 'مراجعة درس الأمس (اليوم 2)' },
    ...(safe === 'intensive'
      ? [{ offset: 3, dayNumber: 4 as const, label: 'مراجعة اليوم الرابع' }]
      : []),
    { offset: 6, dayNumber: 7, label: 'مراجعة بعد أسبوع (اليوم 7)' },
    { offset: 13, dayNumber: 14, label: 'مراجعة بعد أسبوعين (اليوم 14)' },
    { offset: 29, dayNumber: 30, label: 'مراجعة بعد شهر (اليوم 30)' },
  ];
}

/**
 * Computes Spaced Repetition reviews due today directly from actual completed Half-Hizb ledger entries,
 * grouping contiguous completed ranges cleanly so pace changes never lose past reviews.
 */
function getLedgerDueReviewsForDay(
  allEntries: CompletedHalfHizbEntry[],
  todayKey: string,
  dayIndex: number,
  currentSpan: DailyHalfHizbSpan = 1,
  isMidDayUpgrade = false,
  cadence: ReviewCadence = 'gradual',
): DueReviewSegment[] {
  const stageMap = getReviewStagesForCadence(cadence);

  // Exclude half-hizbs completed earlier today while still finishing an upgraded mid-day pace (e.g., 5p -> Juz 20p)
  const eligible = isMidDayUpgrade
    ? allEntries.filter((e) => e.completedOnDayKey < todayKey)
    : allEntries;

  const resolveEntryJourneyDay = (e: CompletedHalfHizbEntry): number => {
    if (typeof e.completedOnJourneyDay === 'number') return e.completedOnJourneyDay;
    const calDiff = diffDaysBetweenKeys(e.completedOnDayKey, todayKey);
    if (calDiff > 0) return Math.max(0, dayIndex - calDiff);
    // Manual ledger entries marked today represent previously completed segments in sequence
    return Math.floor((e.halfHizbNumber - 1) / currentSpan);
  };

  const out: DueReviewSegment[] = [];
  for (const st of stageMap) {
    const matching = eligible
      .filter((e) => dayIndex - resolveEntryJourneyDay(e) === st.offset)
      .map((e) => e.halfHizbNumber)
      .sort((a, b) => a - b);
    if (matching.length === 0) continue;

    // Group into contiguous chunks (max 4 half-hizbs per segment)
    let i = 0;
    while (i < matching.length) {
      const start = matching[i];
      let len = 1;
      while (len < 4 && i + len < matching.length && matching[i + len] === start + len) {
        len += 1;
      }
      const segment = getHalfHizbRangeMeta(start, len as DailyHalfHizbSpan);
      out.push({
        segment,
        startedDayIndex: Math.max(0, dayIndex - st.offset),
        stageDayNumber: st.dayNumber,
        stageLabelAr: st.label,
      });
      i += len;
    }
  }
  return out;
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
  cadence: ReviewCadence = 'gradual',
): DueReviewSegment[] {
  const reviews: DueReviewSegment[] = [];
  const stageMap = getReviewStagesForCadence(cadence);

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
  /** Total stations/listens on this day: dayOneRepeats + reviews.length * reviewRepeats */
  totalListens: number;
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
  dayOneRepeats: DailyRepeatCount;
  reviewRepeats: ReviewRepeatCount;
  reviewCadence: ReviewCadence;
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
  ledger: ProgressLedgerSummary;
  /** Helpful Arabic status line when continuing mid-day after switching daily pace (e.g. 5p -> Juz remaining 15p) */
  continuationNoticeAr: string | null;
  todayTargetSatisfiedByLedger: boolean;
  /** Strict daily-completion gate status */
  dayGateStatus: 'in_progress' | 'carried_over' | 'completed_waiting_tomorrow';
  dayGateMessageAr: string | null;
}

/**
 * Migrates plans saved before strict completion gating (`completedDaysCount`) existed,
 * or where the user completed past days via checkboxes/ledger before today.
 * Ensures completing Half-Hizb 1 yesterday ALWAYS advances to Half-Hizb 2 today!
 */
export function migrateLegacyCompletedPlan(
  plan: ContinuousPlanConfig,
  now = new Date(),
): ContinuousPlanConfig {
  const todayKey = getDayKey(now);
  const ledger = reconcileProgressLedger(plan.completedHalfHizbs, todayKey);
  const nextEntries = [...ledger.allEntries];
  let mutated = false;

  // 1) Backfill completedHalfHizbs ONLY for legacy plans saved before strict gating (`completedDaysCount === undefined`)
  if (plan.completedDaysCount === undefined) {
    const completedSet = new Set(plan.completedTaskIds ?? []);
    const fajrMatches: Array<{ dayIdx: number; span: DailyHalfHizbSpan; startHh: number }> = [];
    for (const tid of completedSet) {
      const m = /^day:(\d+):s([1-4]):fajr:hh(\d+)$/.exec(tid);
      if (!m) continue;
      const dayIdx = Number(m[1]);
      const span = Number(m[2]) as DailyHalfHizbSpan;
      const startHh = Number(m[3]);
      const workId = `day:${dayIdx}:s${span}:work:hh${startHh}`;
      if (completedSet.has(workId)) {
        fajrMatches.push({ dayIdx, span, startHh });
      }
    }

    for (const fm of fajrMatches) {
      const estDateMs = parseDayKeyUtcMs(plan.startDateKey) + fm.dayIdx * 86_400_000;
      const estDayKey = getDayKey(new Date(estDateMs));
      const safeDayKey = estDayKey <= todayKey ? estDayKey : todayKey;
      for (let off = 0; off < fm.span; off++) {
        const hh = fm.startHh + off;
        if (hh < 1 || hh > TOTAL_HALF_HIZBS) continue;
        const alreadyExists = nextEntries.some(
          (e) => e.khatmaCycle === ledger.currentKhatmaCycle && e.halfHizbNumber === hh,
        );
        if (!alreadyExists) {
          nextEntries.push({
            halfHizbNumber: hh,
            khatmaCycle: ledger.currentKhatmaCycle,
            completedOnDayKey: safeDayKey,
            completedOnJourneyDay: fm.dayIdx,
            completedAt: plan.updatedAt || now.getTime(),
            source: 'station',
          });
          mutated = true;
        }
      }
    }
  }

  const reconciled = reconcileProgressLedger(nextEntries, todayKey);

  // 2) Ensure completedDaysCount reflects all distinct past days completed before today
  const pastDayKeys = new Set(
    reconciled.allEntries
      .filter((e) => e.completedOnDayKey < todayKey)
      .map((e) => e.completedOnDayKey),
  );
  const pastCompletedDays = pastDayKeys.size;
  let completedDaysCount = Math.max(0, Math.trunc(plan.completedDaysCount ?? 0));
  let lastCompletedCalendarKey = plan.lastCompletedCalendarKey ?? null;

  if (pastCompletedDays > completedDaysCount) {
    completedDaysCount = pastCompletedDays;
    const sortedPast = Array.from(pastDayKeys).sort();
    if (!lastCompletedCalendarKey) {
      lastCompletedCalendarKey = sortedPast[sortedPast.length - 1] ?? null;
    }
    mutated = true;
  }

  if (!mutated && plan.completedDaysCount !== undefined) {
    return plan;
  }

  return {
    ...plan,
    completedHalfHizbs: reconciled.allEntries,
    completedDaysCount,
    lastCompletedCalendarKey,
    activeDayStartedOnKey: plan.activeDayStartedOnKey || plan.startDateKey,
  };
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
  const validRepeats = normalizeDailyRepeatCount(chosen.dayOneRepeats);
  const validReviewRepeats = normalizeReviewRepeatCount(chosen.reviewRepeats);
  const validCadence = normalizeReviewCadence(chosen.reviewCadence);
  const normalized = migrateLegacyCompletedPlan({
    ...createDefaultContinuousPlan(),
    ...chosen,
    dailyHalfHizbs: validSpan,
    dayOneRepeats: validRepeats,
    reviewRepeats: validReviewRepeats,
    reviewCadence: validCadence,
  });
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
  reciterMinPerHalfHizb?: number;
  now?: Date;
}): ContinuousScheduleSummary {
  const now = params.now ?? new Date();
  const todayKey = getDayKey(now);
  const weekKey = getIsoWeekKey(now);
  const monthKey = getMonthKey(now);
  const plan = migrateLegacyCompletedPlan(params.plan, now);
  const completedSet = new Set(plan.completedTaskIds);
  const uncheckedSet = new Set(plan.uncheckedTaskIds ?? []);

  const span = plan.dailyHalfHizbs;
  const dayOneRepeats = normalizeDailyRepeatCount(plan.dayOneRepeats);
  const reviewRepeats = normalizeReviewRepeatCount(plan.reviewRepeats);
  const reviewCadence = normalizeReviewCadence(plan.reviewCadence);
  const unitOption = getDailyUnitOption(span);
  const baseMinPerHalfHizb =
    typeof params.reciterMinPerHalfHizb === 'number' && params.reciterMinPerHalfHizb > 0
      ? params.reciterMinPerHalfHizb
      : unitOption.estimatedMinPerListen / span;

  let dayIndex = computeActiveDayIndex(plan, todayKey);

  const ledger = reconcileProgressLedger(plan.completedHalfHizbs, todayKey);

  let todaySegment: SegmentRangeMeta;
  let khatmaCycle: number;
  let todayDueReviews: DueReviewSegment[];
  let continuationNoticeAr: string | null = null;
  let todayTargetSatisfiedByLedger = false;

  if (ledger.hasLedgerHistory) {
    khatmaCycle = ledger.currentKhatmaCycle;
    const doneTodayCount = ledger.completedToday.length;
    const remainingTodaySpan = Math.max(0, span - doneTodayCount);
    const allDoneTodayManual =
      doneTodayCount > 0 &&
      ledger.completedToday.every((hh) =>
        ledger.allEntries.some(
          (e) => e.khatmaCycle === ledger.currentKhatmaCycle && e.halfHizbNumber === hh && e.source === 'manual',
        ),
      );
    let isMidDayUpgrade = false;

    if (
      remainingTodaySpan === 0 &&
      doneTodayCount > 0 &&
      !allDoneTodayManual &&
      plan.lastCompletedCalendarKey === todayKey
    ) {
      // User already completed >= today's chosen daily pace today via stations/audio!
      todayTargetSatisfiedByLedger = true;
      const firstDoneToday = ledger.completedToday[0];
      const shownSpan = Math.max(1, Math.min(4, doneTodayCount)) as DailyHalfHizbSpan;
      todaySegment = getHalfHizbRangeMeta(firstDoneToday, shownSpan);
      continuationNoticeAr = `أكملت ${doneTodayCount} ${doneTodayCount === 1 ? 'نصف حزب' : doneTodayCount === 2 ? 'نصفي حزب' : 'أنصاف أحزاب'} اليوم — غداً تكمل تلقائياً من نصف حزب ${ledger.nextHalfHizb}.`;
    } else if (doneTodayCount > 0 && remainingTodaySpan > 0) {
      // Seamless mid-day continuation! E.g. completed 1 half-hizb (5p) -> switched to Juz (4) -> remaining 3 half-hizbs (15p)!
      isMidDayUpgrade = true;
      const clampedSpan = Math.min(remainingTodaySpan, TOTAL_HALF_HIZBS - ledger.nextHalfHizb + 1) as DailyHalfHizbSpan;
      todaySegment = getHalfHizbRangeMeta(ledger.nextHalfHizb, Math.max(1, clampedSpan) as DailyHalfHizbSpan);
      continuationNoticeAr = `أكملت اليوم ${doneTodayCount} ${doneTodayCount === 1 ? 'نصف حزب' : doneTodayCount === 2 ? 'نصفي حزب' : 'أنصاف أحزاب'} — تكمل الآن الباقي (${todaySegment.spanHalfHizbs} ${todaySegment.spanHalfHizbs === 1 ? 'نصف حزب' : todaySegment.spanHalfHizbs === 2 ? 'نصفي حزب' : 'أنصاف أحزاب'} • ص ${todaySegment.startPage}–${todaySegment.endPage}) لإتمام ${unitOption.labelAr}.`;
    } else {
      // Fresh day OR manual ledger advance: continue right from the exact next uncompleted half-hizb!
      const shiftedStart =
        ((((ledger.nextHalfHizb - 1 + (plan.manualDayOffset ?? 0) * span) % TOTAL_HALF_HIZBS) + TOTAL_HALF_HIZBS) %
          TOTAL_HALF_HIZBS) +
        1;
      const clampedSpan = Math.min(span, TOTAL_HALF_HIZBS - shiftedStart + 1) as DailyHalfHizbSpan;
      todaySegment = getHalfHizbRangeMeta(shiftedStart, Math.max(1, clampedSpan) as DailyHalfHizbSpan);
    }

    todayDueReviews = getLedgerDueReviewsForDay(
      ledger.allEntries,
      todayKey,
      dayIndex,
      span,
      isMidDayUpgrade,
      reviewCadence,
    );
    // Guarantee Day 2+ spaced reviews never disappear even if entries were skipped or offset via arrows
    if (todayDueReviews.length === 0 && !isMidDayUpgrade && dayIndex >= 1) {
      todayDueReviews = getDueReviewSegmentsForDay(dayIndex, span, plan.startingHalfHizb, reviewCadence);
    }
  } else {
    const segInfo = getSegmentForDayIndex(dayIndex, span, plan.startingHalfHizb);
    todaySegment = segInfo.segment;
    khatmaCycle = segInfo.khatmaCycle;
    todayDueReviews = getDueReviewSegmentsForDay(dayIndex, span, plan.startingHalfHizb, reviewCadence);
  }

  const minPerListen = Math.max(4, Math.round(baseMinPerHalfHizb * todaySegment.spanHalfHizbs));
  const fullUnitMinPerListen = Math.max(4, Math.round(baseMinPerHalfHizb * span));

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

  // ---- DAILY TIME SLOTS (with selectable 2..5 repeats of today's new segment) ----
  const dailySlotTasks: DailySlotTask[] = [];
  const allTodayEntriesManual =
    todayTargetSatisfiedByLedger &&
    ledger.completedToday.length > 0 &&
    ledger.completedToday.every((hh) =>
      ledger.allEntries.some(
        (e) => e.khatmaCycle === ledger.currentKhatmaCycle && e.halfHizbNumber === hh && e.source === 'manual',
      ),
    );
  const newSegAudio = getSegmentListeningToday(todaySegment.startPage, todaySegment.endPage, minPerListen);

  const fajrId = `day:${dayIndex}:s${todaySegment.spanHalfHizbs}:fajr:hh${todaySegment.startHalfHizb}`;
  dailySlotTasks.push({
    id: fajrId,
    slotId: 'after_fajr',
    slotLabelAr: 'بعد الفجر',
    title: `المقطع الجديد: ${todaySegment.labelAr}`,
    subtitle: `${todaySegment.surahRangeAr} • ص ${todaySegment.startPage}–${todaySegment.endPage} (${todaySegment.pageCount} صفحات) — الاستماع 1 من ${dayOneRepeats}`,
    listeningStyle: 'focused',
    listeningStyleAr: 'استماع مركّز مع القارئ',
    startHalfHizb: todaySegment.startHalfHizb,
    spanHalfHizbs: todaySegment.spanHalfHizbs,
    startPage: todaySegment.startPage,
    endPage: todaySegment.endPage,
    estimatedMin: minPerListen,
    ...newSegAudio,
    completed: !uncheckedSet.has(fajrId) && (allTodayEntriesManual || completedSet.has(fajrId) || newSegAudio.listenPassesToday >= 1),
    stageBadgeAr: `اليوم الأول (1/${dayOneRepeats})`,
  });

  const workId = `day:${dayIndex}:s${todaySegment.spanHalfHizbs}:work:hh${todaySegment.startHalfHizb}`;
  dailySlotTasks.push({
    id: workId,
    slotId: 'during_work',
    slotLabelAr: 'أثناء العمل',
    title: `إعادة المقطع الجديد (2/${dayOneRepeats}): ${todaySegment.labelAr}`,
    subtitle: `نفس المقطع (ص ${todaySegment.startPage}–${todaySegment.endPage}) — الاستماع 2 من ${dayOneRepeats}`,
    listeningStyle: 'background',
    listeningStyleAr: 'استماع خلفي أثناء العمل',
    startHalfHizb: todaySegment.startHalfHizb,
    spanHalfHizbs: todaySegment.spanHalfHizbs,
    startPage: todaySegment.startPage,
    endPage: todaySegment.endPage,
    estimatedMin: minPerListen,
    ...newSegAudio,
    completed: !uncheckedSet.has(workId) && (allTodayEntriesManual || completedSet.has(workId) || newSegAudio.listenPassesToday >= 2),
    stageBadgeAr: `اليوم الأول (2/${dayOneRepeats})`,
  });

  if (dayOneRepeats >= 3) {
    const rep3Id = `day:${dayIndex}:s${todaySegment.spanHalfHizbs}:new:rep3:hh${todaySegment.startHalfHizb}`;
    dailySlotTasks.push({
      id: rep3Id,
      slotId: 'after_dhuhr',
      slotLabelAr: 'بعد الظهر',
      title: `إعادة المقطع الجديد (3/${dayOneRepeats}): ${todaySegment.shortCodeAr}`,
      subtitle: `تكرار ثالث لنفس المقطع (ص ${todaySegment.startPage}–${todaySegment.endPage}) لترسيخ الآيات`,
      listeningStyle: 'focused',
      listeningStyleAr: 'استماع مركّز للتثبيت',
      startHalfHizb: todaySegment.startHalfHizb,
      spanHalfHizbs: todaySegment.spanHalfHizbs,
      startPage: todaySegment.startPage,
      endPage: todaySegment.endPage,
      estimatedMin: minPerListen,
      ...newSegAudio,
      completed: !uncheckedSet.has(rep3Id) && (allTodayEntriesManual || completedSet.has(rep3Id) || newSegAudio.listenPassesToday >= 3),
      stageBadgeAr: `اليوم الأول (3/${dayOneRepeats})`,
    });
  }

  if (dayOneRepeats >= 4) {
    const rep4Id = `day:${dayIndex}:s${todaySegment.spanHalfHizbs}:new:rep4:hh${todaySegment.startHalfHizb}`;
    dailySlotTasks.push({
      id: rep4Id,
      slotId: 'evening',
      slotLabelAr: 'أثناء المساء',
      title: `إعادة المقطع الجديد (4/${dayOneRepeats}): ${todaySegment.shortCodeAr}`,
      subtitle: `تكرار رابع لنفس المقطع (ص ${todaySegment.startPage}–${todaySegment.endPage}) مع تركيز`,
      listeningStyle: 'focused',
      listeningStyleAr: 'استماع مركّز للتثبيت',
      startHalfHizb: todaySegment.startHalfHizb,
      spanHalfHizbs: todaySegment.spanHalfHizbs,
      startPage: todaySegment.startPage,
      endPage: todaySegment.endPage,
      estimatedMin: minPerListen,
      ...newSegAudio,
      completed: !uncheckedSet.has(rep4Id) && (allTodayEntriesManual || completedSet.has(rep4Id) || newSegAudio.listenPassesToday >= 4),
      stageBadgeAr: `اليوم الأول (4/${dayOneRepeats})`,
    });
  }

  if (dayOneRepeats >= 5) {
    const rep5Id = `day:${dayIndex}:s${todaySegment.spanHalfHizbs}:new:rep5:hh${todaySegment.startHalfHizb}`;
    dailySlotTasks.push({
      id: rep5Id,
      slotId: 'evening',
      slotLabelAr: 'أثناء المساء',
      title: `إعادة المقطع الجديد (5/${dayOneRepeats}): ${todaySegment.shortCodeAr}`,
      subtitle: `تكرار خامس وأخير مع استرجاع (أوقف القارئ وأكمل الآية — ص ${todaySegment.startPage}–${todaySegment.endPage})`,
      listeningStyle: 'recall',
      listeningStyleAr: 'استرجاع: أوقف القارئ وأكمل الآية',
      startHalfHizb: todaySegment.startHalfHizb,
      spanHalfHizbs: todaySegment.spanHalfHizbs,
      startPage: todaySegment.startPage,
      endPage: todaySegment.endPage,
      estimatedMin: minPerListen,
      ...newSegAudio,
      completed: !uncheckedSet.has(rep5Id) && (allTodayEntriesManual || completedSet.has(rep5Id) || newSegAudio.listenPassesToday >= 5),
      stageBadgeAr: `اليوم الأول (5/${dayOneRepeats})`,
    });
  }

  const dhuhrReviews = todayDueReviews.filter((_, i) => i % 2 === 0);
  const eveningReviews = todayDueReviews.filter((_, i) => i % 2 === 1);

  for (const rev of dhuhrReviews) {
    const revMin = Math.max(4, Math.round(baseMinPerHalfHizb * rev.segment.spanHalfHizbs));
    const revAudio = getSegmentListeningToday(rev.segment.startPage, rev.segment.endPage, revMin);
    for (let pass = 1; pass <= reviewRepeats; pass++) {
      const id =
        pass === 1
          ? `day:${dayIndex}:s${rev.segment.spanHalfHizbs}:dhuhr:hh${rev.segment.startHalfHizb}:d${rev.stageDayNumber}`
          : `day:${dayIndex}:s${rev.segment.spanHalfHizbs}:dhuhr:hh${rev.segment.startHalfHizb}:d${rev.stageDayNumber}:r${pass}`;
      dailySlotTasks.push({
        id,
        slotId: 'after_dhuhr',
        slotLabelAr: 'بعد الظهر',
        title:
          reviewRepeats === 1
            ? `${rev.stageLabelAr}: ${rev.segment.shortCodeAr}`
            : `${rev.stageLabelAr} (${pass}/${reviewRepeats}): ${rev.segment.shortCodeAr}`,
        subtitle: `${rev.segment.surahRangeAr} • ص ${rev.segment.startPage}–${rev.segment.endPage}`,
        listeningStyle: 'focused',
        listeningStyleAr: 'استماع مركّز للمراجعة',
        startHalfHizb: rev.segment.startHalfHizb,
        spanHalfHizbs: rev.segment.spanHalfHizbs,
        startPage: rev.segment.startPage,
        endPage: rev.segment.endPage,
        estimatedMin: revMin,
        ...revAudio,
        completed: !uncheckedSet.has(id) && (completedSet.has(id) || revAudio.listenPassesToday >= pass),
        stageBadgeAr: reviewRepeats === 1 ? `اليوم ${rev.stageDayNumber}` : `اليوم ${rev.stageDayNumber} (${pass}/${reviewRepeats})`,
      });
    }
  }

  for (const rev of eveningReviews) {
    const revMin = Math.max(4, Math.round(baseMinPerHalfHizb * rev.segment.spanHalfHizbs));
    const revAudio = getSegmentListeningToday(rev.segment.startPage, rev.segment.endPage, revMin);
    for (let pass = 1; pass <= reviewRepeats; pass++) {
      const id =
        pass === 1
          ? `day:${dayIndex}:s${rev.segment.spanHalfHizbs}:evening:hh${rev.segment.startHalfHizb}:d${rev.stageDayNumber}`
          : `day:${dayIndex}:s${rev.segment.spanHalfHizbs}:evening:hh${rev.segment.startHalfHizb}:d${rev.stageDayNumber}:r${pass}`;
      dailySlotTasks.push({
        id,
        slotId: 'evening',
        slotLabelAr: 'أثناء المساء',
        title:
          reviewRepeats === 1
            ? `${rev.stageLabelAr}: ${rev.segment.shortCodeAr}`
            : `${rev.stageLabelAr} (${pass}/${reviewRepeats}): ${rev.segment.shortCodeAr}`,
        subtitle: `${rev.segment.surahRangeAr} • ص ${rev.segment.startPage}–${rev.segment.endPage} (مع توقف للاسترجاع)`,
        listeningStyle: 'recall',
        listeningStyleAr: 'استرجاع: أوقف القارئ وأكمل الآية',
        startHalfHizb: rev.segment.startHalfHizb,
        spanHalfHizbs: rev.segment.spanHalfHizbs,
        startPage: rev.segment.startPage,
        endPage: rev.segment.endPage,
        estimatedMin: revMin,
        ...revAudio,
        completed: !uncheckedSet.has(id) && (completedSet.has(id) || revAudio.listenPassesToday >= pass),
        stageBadgeAr: reviewRepeats === 1 ? `اليوم ${rev.stageDayNumber}` : `اليوم ${rev.stageDayNumber} (${pass}/${reviewRepeats})`,
      });
    }
  }

  // Keep daily stations in strict chronological time-slot order (الفجر -> العمل -> الظهر -> المساء)
  const slotRank: Record<DailySlotId, number> = {
    after_fajr: 0,
    during_work: 1,
    after_dhuhr: 2,
    evening: 3,
  };
  dailySlotTasks.sort((a, b) => slotRank[a.slotId] - slotRank[b.slotId]);

  // ---- 7-DAY WEEKLY ROLLING TABLE ----
  const weeklyTable: WeeklyDayRow[] = Array.from({ length: 7 }, (_, offset) => {
    const dIdx = dayIndex + offset;
    const dateObj = new Date(now.getTime() + offset * 86_400_000);
    const segment =
      offset === 0
        ? todaySegment
        : ledger.hasLedgerHistory
          ? getHalfHizbRangeMeta(
              ((((ledger.nextHalfHizb - 1 + (todayTargetSatisfiedByLedger ? (offset - 1) * span : todaySegment.spanHalfHizbs + (offset - 1) * span)) % TOTAL_HALF_HIZBS) + TOTAL_HALF_HIZBS) % TOTAL_HALF_HIZBS) + 1,
              span,
            )
          : getSegmentForDayIndex(dIdx, span, plan.startingHalfHizb).segment;
    const revs = offset === 0 ? todayDueReviews : getDueReviewSegmentsForDay(dIdx, span, plan.startingHalfHizb, reviewCadence);
    const totalListens = dayOneRepeats + revs.length * reviewRepeats;
    const estMin =
      offset === 0
        ? dayOneRepeats * minPerListen +
          revs.reduce((s, r) => s + Math.round(baseMinPerHalfHizb * r.segment.spanHalfHizbs) * reviewRepeats, 0)
        : dayOneRepeats * fullUnitMinPerListen + revs.length * reviewRepeats * fullUnitMinPerListen;
    return {
      dayIndex: dIdx,
      dayNameAr: dateObj.toLocaleDateString('ar-SA', { weekday: 'long' }),
      dateShortAr: dateObj.toLocaleDateString('ar-SA', { day: 'numeric', month: 'short' }),
      isToday: offset === 0,
      newSegment: segment,
      reviews: revs,
      totalListens,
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
      estimatedMin: Math.max(minPerListen, (7 - weekCompletedUnits) * dayOneRepeats * minPerListen),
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
      estimatedMin: Math.max(30, (30 - monthCompletedDays) * dayOneRepeats * minPerListen),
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
      title: `إتمام دورة الـ ${dayOneRepeats + 5 * reviewRepeats} استماعات (محطتا اليوم 14 واليوم 30)`,
      subtitle: `المقاطع التي أتمت ${dayOneRepeats + 5 * reviewRepeats} استماعات موزعة على شهر: ${completedFull7ListenCount} مقطع`,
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
  const countsForCadence = getDailyUnitListenCounts(dayOneRepeats, reviewRepeats, reviewCadence);
  const monthlyTotalMin = 30 * countsForCadence.afterMonthListens * fullUnitMinPerListen;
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

  const dailyCompletedCount = dailySlotTasks.filter((t) => t.completed).length;
  const allTasksCompletedToday = dailySlotTasks.length > 0 && dailyCompletedCount === dailySlotTasks.length;
  const remainingTaskCount = Math.max(0, dailySlotTasks.length - dailyCompletedCount);

  let dayGateStatus: ContinuousScheduleSummary['dayGateStatus'] = 'in_progress';
  let dayGateMessageAr: string | null = null;

  if (allTasksCompletedToday || (plan.lastCompletedCalendarKey === todayKey && !continuationNoticeAr)) {
    dayGateStatus = 'completed_waiting_tomorrow';
    dayGateMessageAr = 'أتممت جميع مهام اليوم بحمد الله — ستفتح مهام اليوم التالي تلقائياً غداً.';
  } else {
    const isCarriedOver = plan.lastCompletedCalendarKey
      ? diffDaysBetweenKeys(plan.lastCompletedCalendarKey, todayKey) >= 2
      : diffDaysBetweenKeys(plan.activeDayStartedOnKey || plan.startDateKey, todayKey) >= 1;
    if (isCarriedOver) {
      dayGateStatus = 'carried_over';
      const remLabel =
        remainingTaskCount === 1
          ? 'بقيت محطة واحدة'
          : remainingTaskCount === 2
            ? 'بقيت محطتان'
            : `بقي ${remainingTaskCount} محطات`;
      dayGateMessageAr = `ما زلت في مكانك لحين إتمام مهام هذا اليوم (${remLabel}) — لن تنتقل لليوم التالي حتى تكملها.`;
    }
  }

  return {
    dayIndex,
    journeyDayNumber: dayIndex + 1,
    dateLabelAr,
    unitOption,
    dayOneRepeats,
    reviewRepeats,
    reviewCadence,
    khatmaCycle,
    khatmaPercent: ledger.hasLedgerHistory
      ? ledger.percentComplete
      : Math.round((todaySegment.endHalfHizb / TOTAL_HALF_HIZBS) * 100),
    todaySegment,
    todayDueReviews,
    dailySlotTasks,
    weeklyTable,
    weeklyTasks,
    monthlyTasks,
    dailyTotalMin,
    dailyRemainingMin,
    dailyExtraMin,
    dailyCompletedCount,
    weeklyTotalMin,
    weeklyRemainingMin,
    monthlyTotalMin,
    monthlyRemainingMin,
    todayListenedMin,
    weekListenedMin,
    monthListenedMin,
    completedFull7ListenCount,
    streakDays,
    ledger,
    continuationNoticeAr,
    todayTargetSatisfiedByLedger,
    dayGateStatus,
    dayGateMessageAr,
  };
}

/**
 * Pure helper: records a contiguous range of half-hizbs into the completion ledger
 * (used when completing today's new station or manually marking passages done).
 */
export function recordHalfHizbRangeInPlan(
  plan: ContinuousPlanConfig,
  startHalfHizb: number,
  spanHalfHizbs: number,
  source: CompletedHalfHizbEntry['source'] = 'station',
  now = new Date(),
  journeyDay?: number,
): ContinuousPlanConfig {
  const todayKey = getDayKey(now);
  const resolvedJourneyDay = typeof journeyDay === 'number' ? journeyDay : computeActiveDayIndex(plan, todayKey);
  const ledger = reconcileProgressLedger(plan.completedHalfHizbs, todayKey);
  const nextEntries = [...ledger.allEntries];
  for (let offset = 0; offset < spanHalfHizbs; offset++) {
    const hh = startHalfHizb + offset;
    if (hh < 1 || hh > TOTAL_HALF_HIZBS) continue;
    nextEntries.push({
      halfHizbNumber: hh,
      khatmaCycle: ledger.currentKhatmaCycle,
      completedOnDayKey: todayKey,
      completedOnJourneyDay: resolvedJourneyDay,
      completedAt: now.getTime(),
      source,
    });
  }
  const reconciled = reconcileProgressLedger(nextEntries, todayKey);
  return {
    ...plan,
    completedHalfHizbs: reconciled.allEntries,
    updatedAt: now.getTime(),
  };
}

/**
 * Pure strict-gate transition:
 * - Marks `task.id` completed.
 * - ONLY when ALL tasks of today are completed does it commit today's half-hizb(s)
 *   to the ledger and mark today finished so the next day unlocks tomorrow.
 * - If any task remains incomplete, the user stays on the exact same day until finished.
 */
export function applyTaskCompletionToPlan(
  plan: ContinuousPlanConfig,
  task: DailySlotTask,
  allTodayTasks: DailySlotTask[],
  now = new Date(),
): { plan: ContinuousPlanConfig; dayCompletedNow: boolean } {
  const todayKey = getDayKey(now);
  const activeDayIndex = computeActiveDayIndex(plan, todayKey);
  const nextCompleted = new Set(plan.completedTaskIds);
  nextCompleted.add(task.id);
  const nextUnchecked = new Set(plan.uncheckedTaskIds ?? []);
  nextUnchecked.delete(task.id);

  let nextPlan: ContinuousPlanConfig = {
    ...plan,
    completedTaskIds: Array.from(nextCompleted).slice(-400),
    uncheckedTaskIds: Array.from(nextUnchecked).slice(-400),
    updatedAt: now.getTime(),
  };

  const tasksToCheck = allTodayTasks.length > 0 ? allTodayTasks : [task];
  const allDoneNow = tasksToCheck.every(
    (t) => !nextUnchecked.has(t.id) && (nextCompleted.has(t.id) || (t.id !== task.id && t.completed)),
  );

  let dayCompletedNow = false;
  if (allDoneNow) {
    const newSegTask = tasksToCheck.find((t) => t.slotId === 'after_fajr') ?? task;
    nextPlan = recordHalfHizbRangeInPlan(
      nextPlan,
      newSegTask.startHalfHizb,
      newSegTask.spanHalfHizbs,
      'station',
      now,
      activeDayIndex,
    );
    if (plan.lastCompletedCalendarKey !== todayKey) {
      const baseDayBeforeOffset = Math.max(0, activeDayIndex - (plan.manualDayOffset ?? 0));
      nextPlan = {
        ...nextPlan,
        completedDaysCount: Math.max(Math.max(0, Math.trunc(plan.completedDaysCount ?? 0)), baseDayBeforeOffset) + 1,
        lastCompletedCalendarKey: todayKey,
        activeDayStartedOnKey: todayKey,
      };
      dayCompletedNow = true;
    }
  }

  return { plan: nextPlan, dayCompletedNow };
}

/**
 * Pure reverse transition: lets the user cleanly UNCHECK any completed station/round
 * (and reopens today's gate if today had just been marked finished).
 */
export function applyTaskUncheckToPlan(
  plan: ContinuousPlanConfig,
  task: DailySlotTask,
  now = new Date(),
): ContinuousPlanConfig {
  const todayKey = getDayKey(now);
  const nextCompleted = new Set(plan.completedTaskIds);
  nextCompleted.delete(task.id);
  const nextUnchecked = new Set(plan.uncheckedTaskIds ?? []);
  nextUnchecked.add(task.id);

  let completedDaysCount = Math.max(0, Math.trunc(plan.completedDaysCount ?? 0));
  let lastCompletedCalendarKey = plan.lastCompletedCalendarKey ?? null;
  let completedHalfHizbs = plan.completedHalfHizbs ?? [];

  if (lastCompletedCalendarKey === todayKey) {
    completedDaysCount = Math.max(0, completedDaysCount - 1);
    lastCompletedCalendarKey = null;
    completedHalfHizbs = completedHalfHizbs.filter(
      (e) =>
        !(
          e.completedOnDayKey === todayKey &&
          e.source !== 'manual' &&
          e.halfHizbNumber >= task.startHalfHizb &&
          e.halfHizbNumber < task.startHalfHizb + task.spanHalfHizbs
        ),
    );
  }

  return {
    ...plan,
    completedTaskIds: Array.from(nextCompleted).slice(-400),
    uncheckedTaskIds: Array.from(nextUnchecked).slice(-400),
    completedHalfHizbs,
    completedDaysCount,
    lastCompletedCalendarKey,
    updatedAt: now.getTime(),
  };
}

export async function toggleHalfHizbInLedger(
  plan: ContinuousPlanConfig,
  halfHizbNumber: number,
  now = new Date(),
): Promise<ContinuousPlanConfig> {
  const todayKey = getDayKey(now);
  const ledger = reconcileProgressLedger(plan.completedHalfHizbs, todayKey);
  const exists = ledger.completedInCycle.includes(halfHizbNumber);
  let nextEntries: CompletedHalfHizbEntry[];
  if (exists) {
    nextEntries = ledger.allEntries.filter(
      (e) => !(e.khatmaCycle === ledger.currentKhatmaCycle && e.halfHizbNumber === halfHizbNumber),
    );
  } else {
    const span = plan.dailyHalfHizbs || 1;
    nextEntries = [
      ...ledger.allEntries,
      {
        halfHizbNumber,
        khatmaCycle: ledger.currentKhatmaCycle,
        completedOnDayKey: todayKey,
        completedOnJourneyDay: Math.floor((halfHizbNumber - 1) / span),
        completedAt: now.getTime(),
        source: 'manual',
      },
    ];
  }
  const reconciled = reconcileProgressLedger(nextEntries, todayKey);
  const updated: ContinuousPlanConfig = {
    ...plan,
    completedHalfHizbs: reconciled.allEntries,
    lastCompletedCalendarKey: exists ? plan.lastCompletedCalendarKey : null,
    updatedAt: now.getTime(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

/**
 * Automatically reconciles ledger gaps/duplicates and aligns the cursor so no mistake or skipped page remains.
 */
export async function autoReconcilePlanLedger(
  plan: ContinuousPlanConfig,
  fillGapsUpToHighest = false,
  now = new Date(),
): Promise<ContinuousPlanConfig> {
  const todayKey = getDayKey(now);
  const ledger = reconcileProgressLedger(plan.completedHalfHizbs, todayKey);
  const nextEntries = [...ledger.allEntries];
  if (fillGapsUpToHighest && ledger.gapHalfHizbs.length > 0) {
    for (const gapHh of ledger.gapHalfHizbs) {
      nextEntries.push({
        halfHizbNumber: gapHh,
        khatmaCycle: ledger.currentKhatmaCycle,
        completedOnDayKey: todayKey,
        completedAt: now.getTime(),
        source: 'manual',
      });
    }
  }
  const reconciled = reconcileProgressLedger(nextEntries, todayKey);
  const updated: ContinuousPlanConfig = {
    ...plan,
    completedHalfHizbs: reconciled.allEntries,
    startingHalfHizb: 1,
    manualDayOffset: 0,
    updatedAt: now.getTime(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

export async function markDailySlotCompleted(
  plan: ContinuousPlanConfig,
  task: DailySlotTask,
  reciterId: string,
  allTodayTasks: DailySlotTask[] = [],
): Promise<{ plan: ContinuousPlanConfig; dayCompletedNow: boolean }> {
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

  const result = applyTaskCompletionToPlan(plan, task, allTodayTasks, now);
  await saveContinuousPlan(result.plan);
  return result;
}

export async function toggleDailySlotCompleted(
  plan: ContinuousPlanConfig,
  task: DailySlotTask,
  reciterId: string,
  allTodayTasks: DailySlotTask[] = [],
): Promise<{ plan: ContinuousPlanConfig; completedNow: boolean; dayCompletedNow: boolean }> {
  if (task.completed) {
    const uncheckedPlan = applyTaskUncheckToPlan(plan, task, new Date());
    await saveContinuousPlan(uncheckedPlan);
    return { plan: uncheckedPlan, completedNow: false, dayCompletedNow: false };
  }
  const res = await markDailySlotCompleted(plan, task, reciterId, allTodayTasks);
  return { plan: res.plan, completedNow: true, dayCompletedNow: res.dayCompletedNow };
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

export interface RemainingRoundsSummary {
  totalPlannedTasks: number;
  completedTasks: number;
  remainingTasks: DailySlotTask[];
  remainingNewSegmentRounds: number;
  totalNewSegmentRounds: number;
  remainingReviewTasks: DailySlotTask[];
  remainingMinutes: number;
  allCompleted: boolean;
  remainingLabelAr: string;
}

function formatRoundsCountAr(n: number): string {
  if (n <= 0) return '0 جولات';
  if (n === 1) return 'جولة واحدة';
  if (n === 2) return 'جولتان';
  if (n <= 10) return `${n} جولات`;
  return `${n} جولة`;
}

function formatReviewsCountAr(n: number): string {
  if (n <= 0) return '';
  if (n === 1) return 'مراجعة واحدة';
  if (n === 2) return 'مراجعتان';
  if (n <= 10) return `${n} مراجعات`;
  return `${n} مراجعة`;
}

/**
 * Computes the exact remaining listening rounds for today based on the user's chosen daily plan
 * (new-segment repeats + any due spaced-repetition reviews).
 */
export function getRemainingTodayRoundsSummary(
  schedule: Pick<ContinuousScheduleSummary, 'dailySlotTasks' | 'dayOneRepeats'>,
): RemainingRoundsSummary {
  const newSegmentTasks = schedule.dailySlotTasks.filter((t) => t.stageBadgeAr.startsWith('اليوم الأول'));
  const reviewTasks = schedule.dailySlotTasks.filter((t) => !t.stageBadgeAr.startsWith('اليوم الأول'));

  const remainingNewTasks = newSegmentTasks.filter((t) => !t.completed);
  const remainingReviewTasks = reviewTasks.filter((t) => !t.completed);
  const remainingTasks = schedule.dailySlotTasks.filter((t) => !t.completed);
  const completedTasks = schedule.dailySlotTasks.length - remainingTasks.length;
  const remainingMinutes = remainingTasks.reduce((acc, t) => acc + t.estimatedMin, 0);
  const allCompleted = schedule.dailySlotTasks.length > 0 && remainingTasks.length === 0;

  let remainingLabelAr: string;
  if (allCompleted) {
    remainingLabelAr = 'أتممت جميع جولات اليوم';
  } else if (remainingNewTasks.length > 0 && remainingReviewTasks.length > 0) {
    const totalRem = remainingNewTasks.length + remainingReviewTasks.length;
    remainingLabelAr = `بقي ${totalRem} محطات (${remainingNewTasks.length} جديد + ${remainingReviewTasks.length} مراجعة)`;
  } else if (remainingNewTasks.length > 0) {
    remainingLabelAr =
      remainingNewTasks.length === 1
        ? `بقيت جولة واحدة من ${schedule.dayOneRepeats}`
        : remainingNewTasks.length === 2
          ? `بقيت جولتان من ${schedule.dayOneRepeats}`
          : `بقي ${remainingNewTasks.length} جولات من ${schedule.dayOneRepeats}`;
  } else {
    remainingLabelAr = `بقي ${formatReviewsCountAr(remainingReviewTasks.length)} للمراجعة`;
  }

  return {
    totalPlannedTasks: schedule.dailySlotTasks.length,
    completedTasks,
    remainingTasks,
    remainingNewSegmentRounds: remainingNewTasks.length,
    totalNewSegmentRounds: schedule.dayOneRepeats,
    remainingReviewTasks,
    remainingMinutes,
    allCompleted,
    remainingLabelAr,
  };
}

/**
 * Explicitly advances to the next journey day right now (when the user clicks "اليوم"
 * and confirms moving forward to the next day, either after completing today or choosing to continue).
 */
export function buildNextDayPlanTransition(
  plan: ContinuousPlanConfig,
  todaySegment: SegmentRangeMeta,
  allCompletedToday: boolean,
  now = new Date(),
): ContinuousPlanConfig {
  const todayKey = getDayKey(now);
  const currentDayIdx = computeActiveDayIndex(plan, todayKey);
  const ledger = reconcileProgressLedger(plan.completedHalfHizbs, todayKey);

  // Case 1: Today was already 100% finished — simply unlock tomorrow's day now without double-counting!
  if (allCompletedToday || plan.lastCompletedCalendarKey === todayKey) {
    return {
      ...plan,
      lastCompletedCalendarKey: null,
      activeDayStartedOnKey: todayKey,
      updatedAt: now.getTime(),
    };
  }

  // Case 2: User explicitly chose to move on ("المتابعة لليوم التالي") before finishing all of today's tasks
  let nextPlan: ContinuousPlanConfig = {
    ...plan,
    completedDaysCount: Math.max(0, Math.trunc(plan.completedDaysCount ?? 0)) + 1,
    lastCompletedCalendarKey: null,
    activeDayStartedOnKey: todayKey,
    updatedAt: now.getTime(),
  };

  if (ledger.hasLedgerHistory) {
    nextPlan = recordHalfHizbRangeInPlan(
      nextPlan,
      todaySegment.startHalfHizb,
      todaySegment.spanHalfHizbs,
      'manual',
      now,
      currentDayIdx,
    );
  }

  return nextPlan;
}

export async function startNextDayNow(
  plan: ContinuousPlanConfig,
  todaySegment: SegmentRangeMeta,
  allCompletedToday: boolean,
  now = new Date(),
): Promise<ContinuousPlanConfig> {
  const updated = buildNextDayPlanTransition(plan, todaySegment, allCompletedToday, now);
  await saveContinuousPlan(updated);
  return updated;
}

/**
 * Directly moves the user's active plan position to ANY Half-Hizb (1..120),
 * cleanly aligning prior completed Half-Hizbs (1..target-1) so spaced reviews
 * fire accurately with zero gaps or offset drift!
 */
export function jumpToHalfHizbInPlan(
  plan: ContinuousPlanConfig,
  targetHalfHizb: number,
  now = new Date(),
): ContinuousPlanConfig {
  const clamped = Math.max(1, Math.min(TOTAL_HALF_HIZBS, Math.trunc(targetHalfHizb || 1)));
  const todayKey = getDayKey(now);
  const span = plan.dailyHalfHizbs || 1;
  const completedCountBefore = clamped - 1;
  const priorDays = Math.ceil(completedCountBefore / span);
  const prevCalendarKey = getDayKey(new Date(now.getTime() - 86_400_000));

  const entries: CompletedHalfHizbEntry[] = [];
  for (let hh = 1; hh < clamped; hh++) {
    const jDay = Math.floor((hh - 1) / span);
    const daysAgo = Math.max(1, priorDays - jDay);
    const entryDayKey = getDayKey(new Date(now.getTime() - daysAgo * 86_400_000));
    entries.push({
      halfHizbNumber: hh,
      khatmaCycle: 1,
      completedOnDayKey: entryDayKey <= prevCalendarKey ? entryDayKey : prevCalendarKey,
      completedOnJourneyDay: jDay,
      completedAt: now.getTime(),
      source: 'manual',
    });
  }

  return {
    ...plan,
    startingHalfHizb: 1,
    manualDayOffset: 0,
    completedHalfHizbs: entries,
    completedDaysCount: priorDays,
    lastCompletedCalendarKey: null,
    activeDayStartedOnKey: todayKey,
    completedTaskIds: [],
    uncheckedTaskIds: [],
    updatedAt: now.getTime(),
  };
}

export async function setPlanHalfHizbPosition(
  plan: ContinuousPlanConfig,
  targetHalfHizb: number,
  now = new Date(),
): Promise<ContinuousPlanConfig> {
  const updated = jumpToHalfHizbInPlan(plan, targetHalfHizb, now);
  await saveContinuousPlan(updated);
  return updated;
}

export async function setReviewCadence(
  plan: ContinuousPlanConfig,
  reviewCadence: ReviewCadence,
  now = new Date(),
): Promise<ContinuousPlanConfig> {
  const safe = normalizeReviewCadence(reviewCadence);
  const updated: ContinuousPlanConfig = {
    ...plan,
    reviewCadence: safe,
    updatedAt: now.getTime(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

export async function advanceToNextHalfHizbDay(
  plan: ContinuousPlanConfig,
): Promise<ContinuousPlanConfig> {
  const todayKey = getDayKey(new Date());
  const ledger = reconcileProgressLedger(plan.completedHalfHizbs, todayKey);
  const span = plan.dailyHalfHizbs || 1;
  const currentStart = ledger.hasLedgerHistory
    ? ledger.nextHalfHizb
    : getSegmentForDayIndex(computeActiveDayIndex(plan, todayKey), span, plan.startingHalfHizb).segment.startHalfHizb;
  const nextStart = currentStart + span > TOTAL_HALF_HIZBS ? 1 : currentStart + span;
  return setPlanHalfHizbPosition(plan, nextStart);
}

export async function stepBackToPreviousHalfHizbDay(
  plan: ContinuousPlanConfig,
  now = new Date(),
): Promise<ContinuousPlanConfig> {
  const todayKey = getDayKey(now);
  const ledger = reconcileProgressLedger(plan.completedHalfHizbs, todayKey);
  const span = plan.dailyHalfHizbs || 1;
  const currentStart = ledger.hasLedgerHistory
    ? ledger.nextHalfHizb
    : getSegmentForDayIndex(computeActiveDayIndex(plan, todayKey), span, plan.startingHalfHizb).segment.startHalfHizb;
  const prevStart = Math.max(1, currentStart - span);
  return setPlanHalfHizbPosition(plan, prevStart, now);
}

export async function resetPlanToBeginning(
  plan: ContinuousPlanConfig,
  now = new Date(),
  clearCompletedTasks = true,
): Promise<ContinuousPlanConfig> {
  const todayKey = getDayKey(now);
  const updated: ContinuousPlanConfig = {
    ...plan,
    startDateKey: todayKey,
    manualDayOffset: 0,
    startingHalfHizb: 1,
    completedTaskIds: clearCompletedTasks ? [] : plan.completedTaskIds,
    uncheckedTaskIds: clearCompletedTasks ? [] : (plan.uncheckedTaskIds ?? []),
    completedHalfHizbs: clearCompletedTasks ? [] : plan.completedHalfHizbs,
    completedDaysCount: clearCompletedTasks ? 0 : (plan.completedDaysCount ?? 0),
    lastCompletedCalendarKey: clearCompletedTasks ? null : (plan.lastCompletedCalendarKey ?? null),
    activeDayStartedOnKey: todayKey,
    updatedAt: now.getTime(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

export async function setDailyUnitPace(
  plan: ContinuousPlanConfig,
  dailyHalfHizbs: DailyHalfHizbSpan,
  now = new Date(),
): Promise<ContinuousPlanConfig> {
  const todayKey = getDayKey(now);
  const ledger = reconcileProgressLedger(plan.completedHalfHizbs, todayKey);
  let completedDaysCount = Math.max(0, Math.trunc(plan.completedDaysCount ?? 0));
  let lastCompletedCalendarKey = plan.lastCompletedCalendarKey ?? null;

  // If the user already finished today on a smaller pace (e.g., 5 pages) and upgrades to Juz (20 pages),
  // reopen today's gate so they finish the remaining 15 pages before tomorrow unlocks the next day.
  if (lastCompletedCalendarKey === todayKey && ledger.completedToday.length < dailyHalfHizbs) {
    completedDaysCount = Math.max(0, completedDaysCount - 1);
    lastCompletedCalendarKey = null;
  }

  const updated: ContinuousPlanConfig = {
    ...plan,
    dailyHalfHizbs,
    completedDaysCount,
    lastCompletedCalendarKey,
    updatedAt: now.getTime(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

export async function setDailyRepeatCount(
  plan: ContinuousPlanConfig,
  dayOneRepeats: DailyRepeatCount,
  now = new Date(),
): Promise<ContinuousPlanConfig> {
  const todayKey = getDayKey(now);
  const safeNext = normalizeDailyRepeatCount(dayOneRepeats);
  const prev = normalizeDailyRepeatCount(plan.dayOneRepeats);
  let completedDaysCount = Math.max(0, Math.trunc(plan.completedDaysCount ?? 0));
  let lastCompletedCalendarKey = plan.lastCompletedCalendarKey ?? null;

  // If user increases today's repeat count after finishing fewer repeats today, reopen today's gate
  if (lastCompletedCalendarKey === todayKey && safeNext > prev) {
    completedDaysCount = Math.max(0, completedDaysCount - 1);
    lastCompletedCalendarKey = null;
  }

  const updated: ContinuousPlanConfig = {
    ...plan,
    dayOneRepeats: safeNext,
    completedDaysCount,
    lastCompletedCalendarKey,
    updatedAt: now.getTime(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

export async function setReviewRepeatCount(
  plan: ContinuousPlanConfig,
  reviewRepeats: ReviewRepeatCount,
  now = new Date(),
): Promise<ContinuousPlanConfig> {
  const todayKey = getDayKey(now);
  const safeNext = normalizeReviewRepeatCount(reviewRepeats);
  const prev = normalizeReviewRepeatCount(plan.reviewRepeats);
  let completedDaysCount = Math.max(0, Math.trunc(plan.completedDaysCount ?? 0));
  let lastCompletedCalendarKey = plan.lastCompletedCalendarKey ?? null;

  if (lastCompletedCalendarKey === todayKey && safeNext > prev) {
    completedDaysCount = Math.max(0, completedDaysCount - 1);
    lastCompletedCalendarKey = null;
  }

  const updated: ContinuousPlanConfig = {
    ...plan,
    reviewRepeats: safeNext,
    completedDaysCount,
    lastCompletedCalendarKey,
    updatedAt: now.getTime(),
  };
  await saveContinuousPlan(updated);
  return updated;
}

/**
 * Automatically commits today's completed day into the progress ledger when all stations
 * became completed via real audio listening (even if the user never tapped the checkboxes).
 */
export async function commitCompletedDayIfAllDone(
  plan: ContinuousPlanConfig,
  schedule: Pick<ContinuousScheduleSummary, 'dailySlotTasks' | 'dailyCompletedCount' | 'todaySegment' | 'dayIndex'>,
  now = new Date(),
): Promise<ContinuousPlanConfig | null> {
  const todayKey = getDayKey(now);
  if (schedule.dailySlotTasks.length === 0) return null;
  if (schedule.dailyCompletedCount < schedule.dailySlotTasks.length) return null;
  if (plan.lastCompletedCalendarKey === todayKey) return null;

  const nextCompleted = new Set(plan.completedTaskIds);
  for (const t of schedule.dailySlotTasks) nextCompleted.add(t.id);

  let updated: ContinuousPlanConfig = {
    ...plan,
    completedTaskIds: Array.from(nextCompleted).slice(-400),
    updatedAt: now.getTime(),
  };
  updated = recordHalfHizbRangeInPlan(
    updated,
    schedule.todaySegment.startHalfHizb,
    schedule.todaySegment.spanHalfHizbs,
    'audio',
    now,
    schedule.dayIndex,
  );
  const baseDayBeforeOffset = Math.max(0, schedule.dayIndex - (plan.manualDayOffset ?? 0));
  updated = {
    ...updated,
    completedDaysCount: Math.max(Math.max(0, Math.trunc(plan.completedDaysCount ?? 0)), baseDayBeforeOffset) + 1,
    lastCompletedCalendarKey: todayKey,
    activeDayStartedOnKey: todayKey,
  };
  await saveContinuousPlan(updated);
  return updated;
}

export async function getAllPlanData(): Promise<{
  plan: ContinuousPlanConfig;
  cards: SrsCardRecord[];
  logs: ReviewLogRecord[];
}> {
  const [loadedPlan, cards, logs] = await Promise.all([
    loadContinuousPlan(),
    db.srsCards.toArray(),
    db.reviewLogs.orderBy('timestamp').reverse().limit(1000).toArray(),
  ]);

  // Also credit a past day automatically if the user completed its required listening via real audio yesterday
  const now = new Date();
  const todayKey = getDayKey(now);
  let plan = loadedPlan;
  const currentSched = buildContinuousSchedule({ plan, cards, logs, liveSessionListenSec: 0, now });
  if (currentSched.dayGateStatus === 'carried_over') {
    const seg = currentSched.todaySegment;
    const minPerListen = Math.max(4, Math.round(currentSched.unitOption.estimatedMinPerListen));
    const requiredSec = currentSched.dayOneRepeats * minPerListen * 60 * 0.75;
    const secByPastDay = new Map<string, number>();
    for (const l of logs) {
      const k = getDayKey(new Date(l.timestamp));
      if (k < todayKey && l.pageNumber >= seg.startPage && l.pageNumber <= seg.endPage) {
        secByPastDay.set(k, (secByPastDay.get(k) ?? 0) + l.durationSec);
      }
    }
    const qualifyingPastDays = Array.from(secByPastDay.entries())
      .filter(([, sec]) => sec >= requiredSec)
      .map(([k]) => k)
      .sort();
    const lastQualifyingDay = qualifyingPastDays[qualifyingPastDays.length - 1];
    if (lastQualifyingDay && (!plan.lastCompletedCalendarKey || lastQualifyingDay > plan.lastCompletedCalendarKey)) {
      let credited = recordHalfHizbRangeInPlan(
        plan,
        seg.startHalfHizb,
        seg.spanHalfHizbs,
        'audio',
        new Date(parseDayKeyUtcMs(lastQualifyingDay)),
        currentSched.dayIndex,
      );
      credited = {
        ...credited,
        completedDaysCount: Math.max(0, Math.trunc(plan.completedDaysCount ?? 0)) + 1,
        lastCompletedCalendarKey: lastQualifyingDay,
        activeDayStartedOnKey: todayKey,
        updatedAt: now.getTime(),
      };
      await saveContinuousPlan(credited);
      plan = credited;
    }
  }

  return { plan, cards, logs };
}
