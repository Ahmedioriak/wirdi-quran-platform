import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RECITER_ID,
  getAyahAudioUrl,
  getFallbackSurahAudioUrl,
  getPrimarySurahAudioUrl,
  getReciterById,
  RECITERS,
} from '../src/data/reciters';
import {
  ALL_SURAHS,
  getAyahKeysForPage,
  getPageStructuralMeta,
  normalizeArabicForSearch,
  TOTAL_PAGES,
  TOTAL_SURAHS,
} from '../src/data/quranMeta';
import { verifyMushafPageData, wasComparedWithReference } from '../src/services/mushafVerifier';
import { countAr, DAYS, formatDuration, plain, surahName } from '../src/lib/format';
import {
  audioEngine,
  computeHifzRepeatDurationMs,
  formatCompletedRoundsAr,
  formatWirdLoopStatusAr,
} from '../src/services/audioEngine';
import { buildSpokenExplanationScript, getAuthenticStoryForAyah } from '../src/data/asbabAlNuzul';
import { buildGoogleTtsUrl, splitArabicIntoSpeechChunks } from '../src/services/tafsirNarrator';
import {
  getGlobalAyahIndex,
  getKhatmaProgressPercent,
  getNextAyah,
  getPrevAyah,
  khatmaService,
  TOTAL_QURAN_AYAHS,
} from '../src/services/khatmaService';
import {
  buildRecitationTargets,
  normalizeQuranWord,
  RecitationSessionAligner,
} from '../src/services/quranRecitationMatcher';
import {
  calculatePeriodStats,
  computeNextReview,
  CORE_MILESTONE_DAYS,
  createInitialSrsCard,
  STUDY_MODES,
} from '../src/services/spacedRepetition';
import {
  applyTaskCompletionToPlan,
  applyTaskUncheckToPlan,
  buildContinuousSchedule,
  buildNextDayPlanTransition,
  createDefaultContinuousPlan,
  DAILY_REPEAT_OPTIONS,
  DAILY_UNIT_OPTIONS,
  getDailyUnitListenCounts,
  getDailyUnitTimeProjection,
  getDayKey,
  getDueReviewSegmentsForDay,
  getRemainingTodayRoundsSummary,
  getSegmentForDayIndex,
  getSpacedRepeatSchedule,
  HALF_HIZB_REPEAT_SCHEDULE,
  jumpToHalfHizbInPlan,
  reconcileProgressLedger,
  recordHalfHizbRangeInPlan,
  type ContinuousPlanConfig,
} from '../src/services/continuousPlan';
import {
  buildDailyTasksIcsCalendar,
  DEFAULT_REMINDER_CONFIG,
  formatTime12hAr,
  getDueTaskReminders,
  getNextUpcomingTaskReminder,
  markSlotsNotifiedToday,
  SMART_DEFAULT_TASK_TIMES,
} from '../src/services/reminderService';
import type { MushafPageRecord } from '../src/db/wirdiDb';

describe('Reciters Catalog & Smart Audio URLs', () => {
  it('defaults to Sheikh Mishary Rashid Alafasy and includes all 10 required reciters', () => {
    expect(DEFAULT_RECITER_ID).toBe('alafasy');
    expect(RECITERS).toHaveLength(10);
    const defaultReciter = getReciterById(DEFAULT_RECITER_ID);
    expect(defaultReciter.nameAr).toContain('مشاري');
    expect(defaultReciter.qdcRecitationId).toBe(7);
  });

  it('constructs valid primary, fallback, and EveryAyah URLs for every reciter', () => {
    for (const r of RECITERS) {
      const primary = getPrimarySurahAudioUrl(r, 1);
      const fallback = getFallbackSurahAudioUrl(r, 114);
      const ayah = getAyahAudioUrl(r, 2, 255);
      expect(primary).toMatch(/^https:\/\/.*\.mp3$/);
      expect(fallback).toMatch(/^https:\/\/cdn\.mp3quran\.net\/audio\/.*\/114\.mp3$/);
      expect(ayah).toMatch(/^https:\/\/everyayah\.com\/data\/.*\/002255\.mp3$/);
    }
  });
});

describe('Madani Mushaf Structural Metadata (quran-meta/hafs)', () => {
  it('covers all 114 surahs and 604 pages accurately', () => {
    expect(ALL_SURAHS).toHaveLength(TOTAL_SURAHS);
    expect(TOTAL_PAGES).toBe(604);

    const p1 = getPageStructuralMeta(1);
    expect(p1.firstVerseKey).toBe('1:1');
    expect(p1.lastVerseKey).toBe('1:7');
    expect(p1.expectedAyahCount).toBe(7);

    const p604 = getPageStructuralMeta(604);
    expect(p604.firstVerseKey).toBe('112:1');
    expect(p604.lastVerseKey).toBe('114:6');
    expect(p604.juzNumber).toBe(30);
    expect(getAyahKeysForPage(1)).toHaveLength(7);
  });

  it('normalizes Arabic text properly for search', () => {
    expect(normalizeArabicForSearch('بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ')).toBe('بسم الله الرحمن الرحيم');
  });
});

describe('Internal Mushaf Text & Page Verification Engine (Publish Gate)', () => {
  const validPage1: MushafPageRecord = {
    pageNumber: 1,
    juzNumber: 1,
    hizbNumber: 1,
    rubElHizbNumber: 1,
    lineCount: 7,
    fetchedAt: Date.now(),
    source: 'quran.com-v4',
    verses: [
      { verseKey: '1:1', surahNumber: 1, ayahNumber: 1, pageNumber: 1, juzNumber: 1, hizbNumber: 1, rubElHizbNumber: 1, textUthmani: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ', words: [
        { id: 1, position: 1, charTypeName: 'word', textUthmani: 'بِسْمِ', codeV1: '', codeV2: '', lineNumber: 2, pageNumber: 1 },
        { id: 2, position: 2, charTypeName: 'word', textUthmani: 'ٱللَّهِ', codeV1: '', codeV2: '', lineNumber: 2, pageNumber: 1 },
        { id: 3, position: 3, charTypeName: 'word', textUthmani: 'ٱلرَّحْمَـٰنِ', codeV1: '', codeV2: '', lineNumber: 2, pageNumber: 1 },
        { id: 4, position: 4, charTypeName: 'word', textUthmani: 'ٱلرَّحِيمِ', codeV1: '', codeV2: '', lineNumber: 2, pageNumber: 1 },
        { id: 5, position: 5, charTypeName: 'end', textUthmani: '١', codeV1: '', codeV2: '', lineNumber: 2, pageNumber: 1 },
      ] },
      ...Array.from({ length: 6 }, (_, i) => ({
        verseKey: `1:${i + 2}`,
        surahNumber: 1,
        ayahNumber: i + 2,
        pageNumber: 1,
        juzNumber: 1,
        hizbNumber: 1,
        rubElHizbNumber: 1,
        textUthmani: 'ٱلْحَمْدُ لِلَّهِ',
        words: [
          { id: 10 + i * 3, position: 1, charTypeName: 'word', textUthmani: 'ٱلْحَمْدُ', codeV1: '', codeV2: '', lineNumber: 3 + i, pageNumber: 1 },
          { id: 11 + i * 3, position: 2, charTypeName: 'word', textUthmani: 'لِلَّهِ', codeV1: '', codeV2: '', lineNumber: 3 + i, pageNumber: 1 },
          { id: 12 + i * 3, position: 3, charTypeName: 'end', textUthmani: String(i + 2), codeV1: '', codeV2: '', lineNumber: 3 + i, pageNumber: 1 },
        ],
      })),
    ],
  };

  it('passes publish gate when boundaries, line count, word order, and end markers match', () => {
    const report = verifyMushafPageData(validPage1, null);
    expect(report.publishGatePassed).toBe(true);
    expect(report.issues.filter((i) => i.severity === 'critical')).toHaveLength(0);
  });

  it('BLOCKS publishing when a word is altered or a verse is missing', () => {
    const corrupted: MushafPageRecord = {
      ...validPage1,
      verses: validPage1.verses.slice(0, 6), // missing 1:7
    };
    const report = verifyMushafPageData(corrupted, null);
    expect(report.publishGatePassed).toBe(false);
    expect(report.issues.some((i) => i.category === 'page_boundaries' && i.severity === 'critical')).toBe(true);
  });
});

describe('Hybrid Spaced Repetition Engine (ts-fsrs + 1-2-4-7-14-30 + 5 Modes)', () => {
  it('supports all 5 required learning modes and core milestone backbone', () => {
    expect(STUDY_MODES).toHaveLength(5);
    expect([...CORE_MILESTONE_DAYS]).toEqual([1, 2, 4, 7, 14, 30]);
  });

  it('advances active recitation along 1 -> 2 -> 4 -> 7 -> 14 -> 30 while keeping background listening conservative', () => {
    const baseDate = new Date('2026-12-26T10:00:00Z');
    let card = createInitialSrsCard(1, baseDate);

    // Background listening should NOT skip milestones on its own
    const afterBg = computeNextReview(card, 'background_listen', 'good', baseDate);
    expect(afterBg.milestoneIndex).toBe(0);

    // Mushaf follow / actual recitation with 'good' advances through core milestones
    const seenIntervals: number[] = [];
    for (let step = 0; step < 5; step++) {
      card = computeNextReview(card, 'mushaf_follow', 'good', new Date(baseDate.getTime() + step * 86_400_000));
      seenIntervals.push(card.nextIntervalDays);
    }
    expect(seenIntervals).toEqual([2, 4, 7, 14, 30]);
  });

  it('flags weak passages on lapse and computes weekly/monthly statistics', () => {
    const now = new Date('2026-12-26T10:00:00Z');
    const card = createInitialSrsCard(42, now);
    const lapsed = computeNextReview(card, 'actual_recitation', 'again', now);
    expect(lapsed.weakScore).toBeGreaterThanOrEqual(30);
    expect(lapsed.nextIntervalDays).toBe(1);
    expect(lapsed.lapses).toBe(1);

    const stats = calculatePeriodStats(
      [
        { pageNumber: 1, surahNumber: 1, mode: 'actual_recitation', grade: 'good', durationSec: 300, reciterId: 'alafasy', timestamp: now.getTime() },
        { pageNumber: 2, surahNumber: 2, mode: 'background_listen', grade: 'good', durationSec: 600, reciterId: 'alafasy', timestamp: now.getTime() - 86_400_000 },
      ],
      7,
      now,
    );
    expect(stats.totalSessions).toBe(2);
    expect(stats.totalMinutes).toBe(15);
    expect(stats.uniquePagesReviewed).toBe(2);
    expect(stats.recitationSessions).toBe(1);
    expect(stats.listeningSessions).toBe(1);
  });
});

describe('Continuous 7-Listen Plan with 4 Selectable Daily Units (نصف حزب / حزب / حزب ونصف / جزء)', () => {
  it('distributes exactly 7 listens over 30 days and matches the 7-day review pattern', () => {
    const totalListens = HALF_HIZB_REPEAT_SCHEDULE.reduce((sum, s) => sum + s.listensRequired, 0);
    expect(totalListens).toBe(7);
    expect(DAILY_UNIT_OPTIONS.map((o) => o.spanHalfHizbs)).toEqual([1, 2, 3, 4]);
    expect(DAILY_UNIT_OPTIONS[3].labelAr).toBe('حزبين (جزء)');
    // Default gradual cadence (Day 1, 2, 7, 14, 30): Day 1 = 2, Week = 4, Month = 6
    expect(getDailyUnitTimeProjection(DAILY_UNIT_OPTIONS[0])).toEqual({
      afterDayMin: 28,
      afterWeekMin: 56,
      afterMonthMin: 84,
    });
    // Intensive cadence (Day 1, 2, 4, 7, 14, 30): Day 1 = 2, Week = 5, Month = 7
    expect(getDailyUnitTimeProjection(DAILY_UNIT_OPTIONS[0], undefined, 2, 1, 'intensive')).toEqual({
      afterDayMin: 28,
      afterWeekMin: 70,
      afterMonthMin: 98,
    });
    expect(getDailyUnitTimeProjection(DAILY_UNIT_OPTIONS[3], undefined, 2, 1, 'intensive')).toEqual({
      afterDayMin: 112,
      afterWeekMin: 280,
      afterMonthMin: 392,
    });

    // Day 1 (index 0): no prior reviews
    expect(getDueReviewSegmentsForDay(0, 1)).toHaveLength(0);
    // Day 2 (index 1): segment A (hh 1) due on Day 2
    expect(getDueReviewSegmentsForDay(1, 1).map((r) => r.segment.startHalfHizb)).toEqual([1]);
    // Day 7 (index 6) gradual: F (hh 6, Day 2) and A (hh 1, Day 7)
    expect(getDueReviewSegmentsForDay(6, 1, 1, 'gradual').map((r) => [r.segment.startHalfHizb, r.stageDayNumber])).toEqual([
      [6, 2],
      [1, 7],
    ]);
    // Day 7 (index 6) intensive: F (hh 6, Day 2), D (hh 4, Day 4), A (hh 1, Day 7)
    expect(getDueReviewSegmentsForDay(6, 1, 1, 'intensive').map((r) => [r.segment.startHalfHizb, r.stageDayNumber])).toEqual([
      [6, 2],
      [4, 4],
      [1, 7],
    ]);
    // Day 30 (index 29): segment A reaches Day 30 (7th listen!)
    expect(
      getDueReviewSegmentsForDay(29, 1).some((r) => r.segment.startHalfHizb === 1 && r.stageDayNumber === 30),
    ).toBe(true);
  });

  it('supports نصف حزب (1), حزب (2), حزب ونصف (3), and جزء (4) per day and wraps Khatma seamlessly', () => {
    const now = new Date('2026-12-26T10:00:00Z');
    // 1 Juz per day (4 half-hizbs): Day 0 -> Juz 1 (pages 1..21), Day 30 -> Khatma #2 starts at Juz 1!
    const juzPlan = { ...createDefaultContinuousPlan(now), dailyHalfHizbs: 4 as const };
    const juzSched = buildContinuousSchedule({
      plan: juzPlan,
      cards: [],
      logs: [],
      liveSessionListenSec: 0,
      now,
    });
    expect(juzSched.todaySegment.startPage).toBe(2);
    expect(juzSched.todaySegment.endPage).toBe(21);
    expect(juzSched.todaySegment.firstSurah).toBe(2);
    expect(juzSched.todaySegment.shortCodeAr).toBe('جزء 1');
    expect(juzSched.dailySlotTasks.map((t) => t.slotId)).toEqual([
      'after_fajr',
      'during_work',
    ]);

    const juzCycle2 = getSegmentForDayIndex(30, 4, 1);
    expect(juzCycle2.khatmaCycle).toBe(2);
    expect(juzCycle2.segment.startHalfHizb).toBe(1);

    // 1 Hizb per day (2 half-hizbs): Day 60 -> Khatma #2
    expect(getSegmentForDayIndex(60, 2, 1).khatmaCycle).toBe(2);
    // 1.5 Hizb per day (3 half-hizbs): Day 40 -> Khatma #2
    expect(getSegmentForDayIndex(40, 3, 1).khatmaCycle).toBe(2);
    // 0.5 Hizb per day (1 half-hizb): Day 120 -> Khatma #2
    expect(getSegmentForDayIndex(120, 1, 1).khatmaCycle).toBe(2);

    // Streak calculation: 3 consecutive days of review logs -> streakDays === 3
    const day0Ms = new Date(2026, 11, 26, 10, 0, 0).getTime();
    const streakSched = buildContinuousSchedule({
      plan: createDefaultContinuousPlan(new Date(day0Ms)),
      cards: [],
      logs: [
        { pageNumber: 2, surahNumber: 2, mode: 'mushaf_follow', grade: 'good', durationSec: 300, reciterId: 'alafasy', timestamp: day0Ms },
        { pageNumber: 2, surahNumber: 2, mode: 'mushaf_follow', grade: 'good', durationSec: 300, reciterId: 'alafasy', timestamp: day0Ms - 86_400_000 },
        { pageNumber: 2, surahNumber: 2, mode: 'mushaf_follow', grade: 'good', durationSec: 300, reciterId: 'alafasy', timestamp: day0Ms - 2 * 86_400_000 },
      ],
      liveSessionListenSec: 0,
      now: new Date(day0Ms),
    });
    expect(streakSched.streakDays).toBe(3);
  });
});

describe('Automatic Per-Task Smart Reminders & Calendar Export', () => {
  it('assigns optimal automatic times to all 4 daily slots and triggers due uncompleted tasks once', () => {
    expect(SMART_DEFAULT_TASK_TIMES.after_fajr.time).toBe('05:30');
    expect(SMART_DEFAULT_TASK_TIMES.during_work.time).toBe('10:00');
    expect(SMART_DEFAULT_TASK_TIMES.after_dhuhr.time).toBe('13:30');
    expect(SMART_DEFAULT_TASK_TIMES.evening.time).toBe('20:30');
    expect(formatTime12hAr('05:30')).toBe('5:30 ص');
    expect(formatTime12hAr('13:30')).toBe('1:30 م');
    expect(formatTime12hAr('20:30')).toBe('8:30 م');

    const nowAtDhuhr = new Date(2026, 11, 27, 13, 35, 0);
    // Use 4 daily repeats so all 4 slots (after_fajr, during_work, after_dhuhr, evening) are scheduled on Day 1
    const plan = { ...createDefaultContinuousPlan(nowAtDhuhr), dayOneRepeats: 4 as const };
    const sched = buildContinuousSchedule({
      plan,
      cards: [],
      logs: [],
      liveSessionListenSec: 0,
      now: nowAtDhuhr,
    });

    // At 13:35, after_dhuhr (13:30) is due within grace window, while after_fajr (05:30) is outside grace window
    const due = getDueTaskReminders(DEFAULT_REMINDER_CONFIG, sched.dailySlotTasks, nowAtDhuhr);
    expect(due.map((d) => d.task.slotId)).toEqual(['after_dhuhr']);

    // Once marked notified today, it does NOT double-fire
    const updatedCfg = markSlotsNotifiedToday(DEFAULT_REMINDER_CONFIG, ['after_dhuhr'], nowAtDhuhr);
    expect(getDueTaskReminders(updatedCfg, sched.dailySlotTasks, nowAtDhuhr)).toHaveLength(0);

    // At 16:50, next upcoming reminder is evening (20:30)
    const afternoon = new Date(2026, 11, 27, 16, 50, 0);
    const next = getNextUpcomingTaskReminder(DEFAULT_REMINDER_CONFIG, sched.dailySlotTasks, afternoon);
    expect(next?.slotId).toBe('evening');
    expect(next?.formattedTimeAr).toBe('8:30 م');
    expect(next?.isTomorrow).toBe(false);

    // ICS export includes valid VCALENDAR with all 4 daily VEVENTs + Friday Al-Kahf VALARM
    const ics = buildDailyTasksIcsCalendar(DEFAULT_REMINDER_CONFIG, afternoon);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('UID:wirdi-daily-after_fajr@wirdi.app');
    expect(ics).toContain('UID:wirdi-daily-evening@wirdi.app');
    expect(ics).toContain('UID:wirdi-weekly-kahf@wirdi.app');
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics).toContain('END:VCALENDAR');
  });
});

describe('Interface text helpers', () => {
  it('removes vowel marks from surah names only', () => {
    expect(surahName(2)).toBe('البقرة');
    expect(plain('إنجاز 30 يوماً من سورة البَقَرَة')).toBe('إنجاز 30 يوماً من سورة البقرة');
  });

  it('counts Arabic nouns correctly', () => {
    expect([1, 2, 3, 10, 11, 120].map((n) => countAr(n, DAYS))).toEqual([
      'يوم واحد', 'يومان', '3 أيام', '10 أيام', '11 يوماً', '120 يوماً',
    ]);
    expect(formatDuration(75)).toBe('1 س 15 د');
  });
});

describe('Mushaf verification honesty', () => {
  it('does not claim a comparison when the reference text was unavailable', () => {
    const page = { pageNumber: 1, verses: [], juzNumber: 1, hizbNumber: 1, rubElHizbNumber: 1, lineCount: 0, fetchedAt: 0, source: 'quran.com-v4' } as MushafPageRecord;
    expect(wasComparedWithReference(verifyMushafPageData(page, null))).toBe(false);
  });
});

describe('Real Audio Listening Minutes & Multi-Repeat Station Learning', () => {
  it('counts live & logged audio playback toward daily remaining minutes even without checking boxes and tracks 3× repeats', () => {
    const now = new Date(2026, 11, 27, 15, 0, 0);
    const plan = createDefaultContinuousPlan(now);

    // 1) User plays 14 minutes of real audio on page 2 without checking any station checkbox
    const afterOneListen = buildContinuousSchedule({
      plan,
      cards: [],
      logs: [
        {
          pageNumber: 2,
          surahNumber: 2,
          mode: 'focused_listen',
          grade: 'good',
          durationSec: 14 * 60,
          reciterId: 'alafasy',
          timestamp: now.getTime() - 60_000,
        },
      ],
      liveSessionListenSec: 0,
      now,
    });
    expect(afterOneListen.dailyTotalMin).toBe(28);
    expect(afterOneListen.todayListenedMin).toBe(14);
    expect(afterOneListen.dailyRemainingMin).toBe(14); // 28 - 14 = 14 min remaining!
    expect(afterOneListen.dailySlotTasks[0].listenedMinToday).toBe(14);
    expect(afterOneListen.dailySlotTasks[0].listenPassesToday).toBe(1);

    // 2) User repeats the SAME station 3 times (3 × 14 = 42 min total)
    const afterThreeRepeats = buildContinuousSchedule({
      plan,
      cards: [],
      logs: [
        { pageNumber: 2, surahNumber: 2, mode: 'focused_listen', grade: 'good', durationSec: 14 * 60, reciterId: 'alafasy', timestamp: now.getTime() - 300_000 },
        { pageNumber: 3, surahNumber: 2, mode: 'focused_listen', grade: 'good', durationSec: 14 * 60, reciterId: 'alafasy', timestamp: now.getTime() - 200_000 },
        { pageNumber: 4, surahNumber: 2, mode: 'focused_listen', grade: 'easy', durationSec: 14 * 60, reciterId: 'alafasy', timestamp: now.getTime() - 100_000 },
      ],
      liveSessionListenSec: 0,
      now,
    });
    expect(afterThreeRepeats.todayListenedMin).toBe(42);
    expect(afterThreeRepeats.dailyRemainingMin).toBe(0);
    expect(afterThreeRepeats.dailyExtraMin).toBe(14); // 42 - 28 = 14 min extra reinforcement!
    expect(afterThreeRepeats.dailySlotTasks[0].listenedMinToday).toBe(42);
    expect(afterThreeRepeats.dailySlotTasks[0].listenPassesToday).toBe(3);
  });
});

describe('Seamless Pace-Switching Continuation, Progress Ledger & Per-Reciter Speeds', () => {
  it('continues the remaining 15 pages of Juz 1 mid-day when upgrading from نصف حزب to جزء, then continues at Hizb 3 the next day when switching back to حزب', () => {
    const day1 = new Date(2026, 11, 27, 9, 0, 0);
    const day2 = new Date(2026, 11, 28, 9, 0, 0);

    // Day 1 morning: starts on نصف حزب (1) and completes Half-Hizb 1 (pages 2..7 — ~5 pages)
    let plan = createDefaultContinuousPlan(day1);
    plan = recordHalfHizbRangeInPlan(plan, 1, 1, 'station', day1);

    // Same day: user upgrades pace to حزبين (جزء) (4 half-hizbs = 20 pages)
    plan = { ...plan, dailyHalfHizbs: 4 };
    const midDayUpgrade = buildContinuousSchedule({
      plan,
      cards: [],
      logs: [],
      liveSessionListenSec: 0,
      now: day1,
    });
    expect(midDayUpgrade.todaySegment.startHalfHizb).toBe(2);
    expect(midDayUpgrade.todaySegment.endHalfHizb).toBe(4);
    expect(midDayUpgrade.todaySegment.spanHalfHizbs).toBe(3);
    expect(midDayUpgrade.todaySegment.startPage).toBe(7);
    expect(midDayUpgrade.todaySegment.endPage).toBe(21);
    expect(midDayUpgrade.continuationNoticeAr).toBeTruthy();

    // User finishes the remaining 3 half-hizbs (2..4) on Day 1 -> full Juz 1 complete & Day 1 marked done!
    plan = {
      ...recordHalfHizbRangeInPlan(plan, 2, 3, 'station', day1, 0),
      completedDaysCount: 1,
      lastCompletedCalendarKey: getDayKey(day1),
    };

    // Day 2: user switches back to حزب (2 half-hizbs = 10 pages)
    plan = { ...plan, dailyHalfHizbs: 2 };
    const day2Sched = buildContinuousSchedule({
      plan,
      cards: [],
      logs: [],
      liveSessionListenSec: 0,
      now: day2,
    });
    expect(day2Sched.todaySegment.startHalfHizb).toBe(5);
    expect(day2Sched.todaySegment.endHalfHizb).toBe(6);
    expect(day2Sched.todaySegment.spanHalfHizbs).toBe(2);
    // Day 2 spaced review preserves the full Juz 1 completed on Day 1!
    expect(day2Sched.todayDueReviews).toHaveLength(1);
    expect(day2Sched.todayDueReviews[0].stageDayNumber).toBe(2);
    expect(day2Sched.todayDueReviews[0].segment.startHalfHizb).toBe(1);
    expect(day2Sched.todayDueReviews[0].segment.endHalfHizb).toBe(4);
  });

  it('detects skipped half-hizb gaps in the internal ledger and computes accurate per-reciter speed projections', () => {
    const now = new Date(2026, 11, 27, 10, 0, 0);
    const todayKey = getDayKey(now);
    const summary = reconcileProgressLedger(
      [
        { halfHizbNumber: 1, khatmaCycle: 1, completedOnDayKey: todayKey, completedAt: now.getTime(), source: 'station' },
        { halfHizbNumber: 2, khatmaCycle: 1, completedOnDayKey: todayKey, completedAt: now.getTime(), source: 'station' },
        { halfHizbNumber: 2, khatmaCycle: 1, completedOnDayKey: todayKey, completedAt: now.getTime(), source: 'manual' }, // duplicate
        { halfHizbNumber: 4, khatmaCycle: 1, completedOnDayKey: todayKey, completedAt: now.getTime(), source: 'manual' }, // skipped 3!
      ],
      todayKey,
    );
    expect(summary.completedInCycle).toEqual([1, 2, 4]);
    expect(summary.isContiguous).toBe(false);
    expect(summary.gapHalfHizbs).toEqual([3]);
    expect(summary.nextHalfHizb).toBe(3);

    const shuraim = getReciterById('shuraim');
    const husary = getReciterById('husary');
    expect(getDailyUnitTimeProjection(DAILY_UNIT_OPTIONS[0], shuraim.avgMinPerHalfHizb)).toEqual({
      afterDayMin: 18,
      afterWeekMin: 36,
      afterMonthMin: 54,
    });
    expect(getDailyUnitTimeProjection(DAILY_UNIT_OPTIONS[0], husary.avgMinPerHalfHizb)).toEqual({
      afterDayMin: 42,
      afterWeekMin: 84,
      afterMonthMin: 126,
    });
  });

  it('supports selectable daily repeat counts (2, 3, 4, 5) updating stations, projections, and 30-day totals', () => {
    expect(DAILY_REPEAT_OPTIONS.map((o) => o.count)).toEqual([2, 3, 4, 5]);
    const now = new Date(2026, 11, 27, 10, 0, 0);

    // 3 repeats/day with Alafasy (13.3 -> 13 min/half-hizb) gradual: Day 1 = 39 (3), Week = 65 (5), Month = 91 (7)
    const alafasy = getReciterById('alafasy');
    expect(getDailyUnitTimeProjection(DAILY_UNIT_OPTIONS[0], alafasy.avgMinPerHalfHizb, 3)).toEqual({
      afterDayMin: 39,
      afterWeekMin: 65,
      afterMonthMin: 91,
    });
    // 5 repeats/day with Alafasy gradual: Day 1 = 65 (5), Week = 91 (7), Month = 117 (9)
    expect(getDailyUnitTimeProjection(DAILY_UNIT_OPTIONS[0], alafasy.avgMinPerHalfHizb, 5)).toEqual({
      afterDayMin: 65,
      afterWeekMin: 91,
      afterMonthMin: 117,
    });

    for (const reps of [2, 3, 4, 5] as const) {
      const s = buildContinuousSchedule({
        plan: { ...createDefaultContinuousPlan(now), dayOneRepeats: reps },
        cards: [],
        logs: [],
        liveSessionListenSec: 0,
        reciterMinPerHalfHizb: alafasy.avgMinPerHalfHizb,
        now,
      });
      // Exact 1-to-1 station count on Day 1: 2 -> 2 stations, 3 -> 3, 4 -> 4, 5 -> 5 (never 6!)
      expect(s.dailySlotTasks).toHaveLength(reps);
    }

    const plan5 = { ...createDefaultContinuousPlan(now), dayOneRepeats: 5 as const };
    const sched5 = buildContinuousSchedule({
      plan: plan5,
      cards: [],
      logs: [],
      liveSessionListenSec: 0,
      reciterMinPerHalfHizb: alafasy.avgMinPerHalfHizb,
      now,
    });
    expect(sched5.dayOneRepeats).toBe(5);
    expect(sched5.dailySlotTasks).toHaveLength(5);
    expect(sched5.dailySlotTasks.map((t) => t.stageBadgeAr)).toEqual([
      'اليوم الأول (1/5)',
      'اليوم الأول (2/5)',
      'اليوم الأول (3/5)',
      'اليوم الأول (4/5)',
      'اليوم الأول (5/5)',
    ]);
    expect(getSpacedRepeatSchedule(5, 1, 'gradual').reduce((s, r) => s + r.listensRequired, 0)).toBe(9);
    expect(getSpacedRepeatSchedule(5, 1, 'intensive').reduce((s, r) => s + r.listensRequired, 0)).toBe(10);
  });

  it('strictly holds the user in place until ALL daily tasks are completed, then unlocks the next day tomorrow without losing reviews', () => {
    const day1 = new Date(2026, 11, 27, 9, 0, 0);
    const day2 = new Date(2026, 11, 28, 9, 0, 0);
    const day5 = new Date(2026, 11, 31, 9, 0, 0);
    const day6 = new Date(2027, 0, 1, 9, 0, 0);

    let plan = createDefaultContinuousPlan(day1);
    const schedDay1 = buildContinuousSchedule({ plan, cards: [], logs: [], liveSessionListenSec: 0, now: day1 });
    expect(schedDay1.dayIndex).toBe(0);
    expect(schedDay1.dailySlotTasks).toHaveLength(2);

    // User completes ONLY 1 of 2 tasks on Day 1
    let res = applyTaskCompletionToPlan(plan, schedDay1.dailySlotTasks[0], schedDay1.dailySlotTasks, day1);
    expect(res.dayCompletedNow).toBe(false);
    plan = res.plan;

    // Next calendar day (day2) and even 4 days later (day5): MUST stay locked on Day 0 (ن1)!
    for (const laterDate of [day2, day5]) {
      const held = buildContinuousSchedule({ plan, cards: [], logs: [], liveSessionListenSec: 0, now: laterDate });
      expect(held.dayIndex).toBe(0);
      expect(held.todaySegment.startHalfHizb).toBe(1);
      expect(held.dailyCompletedCount).toBe(1);
      expect(held.dayGateStatus).toBe('carried_over');
      expect(held.dayGateMessageAr).toBeTruthy();
    }

    // On day5, user completes the remaining 2nd task -> Day 0 is finally 100% completed!
    const heldDay5 = buildContinuousSchedule({ plan, cards: [], logs: [], liveSessionListenSec: 0, now: day5 });
    res = applyTaskCompletionToPlan(plan, heldDay5.dailySlotTasks[1], heldDay5.dailySlotTasks, day5);
    expect(res.dayCompletedNow).toBe(true);
    plan = res.plan;

    // Still on day5 evening: stays on Day 0 showing all done & waiting for tomorrow
    const doneDay5 = buildContinuousSchedule({ plan, cards: [], logs: [], liveSessionListenSec: 0, now: day5 });
    expect(doneDay5.dayIndex).toBe(0);
    expect(doneDay5.dayGateStatus).toBe('completed_waiting_tomorrow');

    // Next calendar day (day6): automatically unlocks Day 1 (ن2) + Day-2 spaced review of ن1!
    const unlockedDay6 = buildContinuousSchedule({ plan, cards: [], logs: [], liveSessionListenSec: 0, now: day6 });
    expect(unlockedDay6.dayIndex).toBe(1);
    expect(unlockedDay6.todaySegment.startHalfHizb).toBe(2);
    expect(unlockedDay6.dayGateStatus).toBe('in_progress');
    expect(unlockedDay6.todayDueReviews).toHaveLength(1);
    expect(unlockedDay6.todayDueReviews[0].segment.startHalfHizb).toBe(1);
    expect(unlockedDay6.todayDueReviews[0].stageDayNumber).toBe(2);
  });

  it('formats daily Wird auto-loop round indicators in clear Arabic across rounds 1, 2, 3, and 4', () => {
    expect(formatCompletedRoundsAr(0)).toBe('الجولة الأولى جارية');
    expect(formatCompletedRoundsAr(1)).toBe('أكملت مرة واحدة');
    expect(formatCompletedRoundsAr(2)).toBe('أكملت مرتين');
    expect(formatCompletedRoundsAr(3)).toBe('أكملت 3 مرات');

    expect(
      formatWirdLoopStatusAr({
        activeWirdLabelAr: 'نصف حزب 1',
        repeatCount: 0,
        currentRepeatIteration: 1,
        completedSegmentRounds: 0,
      }),
    ).toBe('تكرار نصف حزب 1 • الجولة 1');

    expect(
      formatWirdLoopStatusAr({
        activeWirdLabelAr: 'نصف حزب 1',
        repeatCount: 0,
        currentRepeatIteration: 2,
        completedSegmentRounds: 1,
      }),
    ).toBe('يعيد نصف حزب 1 • الجولة 2 (أكملت مرة واحدة)');

    expect(
      formatWirdLoopStatusAr({
        activeWirdLabelAr: 'حزب 1',
        repeatCount: 0,
        currentRepeatIteration: 3,
        completedSegmentRounds: 2,
      }),
    ).toBe('يعيد حزب 1 • الجولة 3 (أكملت مرتين)');

    // Finite remaining-rounds indicator (e.g., 3 remaining rounds from a 5-repeat plan)
    expect(
      formatWirdLoopStatusAr({
        activeWirdLabelAr: 'نصف حزب 1',
        repeatCount: 3,
        currentRepeatIteration: 1,
        completedSegmentRounds: 0,
      }),
    ).toBe('تكرار نصف حزب 1 • الجولة 1 من 3');

    expect(
      formatWirdLoopStatusAr({
        activeWirdLabelAr: 'نصف حزب 1',
        repeatCount: 3,
        currentRepeatIteration: 2,
        completedSegmentRounds: 1,
      }),
    ).toBe('يعيد نصف حزب 1 • الجولة 2 من 3 (أكملت مرة واحدة)');
  });

  it('computes exact remaining listening rounds for the Today button and handles explicit next-day transition', () => {
    const day1 = new Date(2026, 11, 28, 9, 0, 0);
    let plan: ContinuousPlanConfig = { ...createDefaultContinuousPlan(day1), dayOneRepeats: 5 };
    const sched0 = buildContinuousSchedule({ plan, cards: [], logs: [], liveSessionListenSec: 0, now: day1 });

    // Complete 2 of 5 rounds -> exactly 3 rounds remain according to plan
    plan = applyTaskCompletionToPlan(plan, sched0.dailySlotTasks[0], sched0.dailySlotTasks, day1).plan;
    plan = applyTaskCompletionToPlan(plan, sched0.dailySlotTasks[1], sched0.dailySlotTasks, day1).plan;

    const schedPartial = buildContinuousSchedule({ plan, cards: [], logs: [], liveSessionListenSec: 0, now: day1 });
    const rem = getRemainingTodayRoundsSummary(schedPartial);
    expect(rem.allCompleted).toBe(false);
    expect(rem.completedTasks).toBe(2);
    expect(rem.remainingNewSegmentRounds).toBe(3);
    expect(rem.remainingTasks).toHaveLength(3);
    expect(rem.remainingLabelAr).toBe('بقي 3 جولات من 5');

    // User chooses "المتابعة والانتقال لليوم التالي" -> moves immediately to Day 2 (ن2)
    const moved = buildNextDayPlanTransition(plan, schedPartial.todaySegment, false, day1);
    const schedNext = buildContinuousSchedule({ plan: moved, cards: [], logs: [], liveSessionListenSec: 0, now: day1 });
    expect(schedNext.dayIndex).toBe(1);
    expect(schedNext.todaySegment.startHalfHizb).toBe(2);
  });

  it('advances from Half-Hizb 1 to Half-Hizb 2 (الحزب 1 — النصف الثاني) for legacy plans, manual ledger ticks, and real audio passes', () => {
    const yesterday = new Date(2026, 11, 27, 10, 0, 0);
    const today = new Date(2026, 11, 28, 6, 30, 0);

    // 1) Legacy plan saved yesterday (before completedDaysCount existed) with Half-Hizb 1 stations checked
    const legacyPlan: ContinuousPlanConfig = {
      startDateKey: getDayKey(yesterday),
      manualDayOffset: 0,
      startingHalfHizb: 1,
      dailyHalfHizbs: 1,
      dayOneRepeats: 2,
      completedTaskIds: ['day:0:s1:fajr:hh1', 'day:0:s1:work:hh1'],
      completedHalfHizbs: [],
      updatedAt: yesterday.getTime(),
    };
    const migratedSched = buildContinuousSchedule({
      plan: legacyPlan,
      cards: [],
      logs: [],
      liveSessionListenSec: 0,
      now: today,
    });
    expect(migratedSched.dayIndex).toBe(1);
    expect(migratedSched.todaySegment.startHalfHizb).toBe(2);
    expect(migratedSched.todaySegment.startPage).toBe(7);
    expect(migratedSched.todaySegment.endPage).toBe(11);
    expect(migratedSched.todayDueReviews).toHaveLength(1);
    expect(migratedSched.todayDueReviews[0].segment.startHalfHizb).toBe(1);

    // 2) Manual ledger tick of ن1 on نصف حزب immediately moves active Wird to ن2 (الحزب 1 — النصف الثاني)
    const manualTickPlan: ContinuousPlanConfig = {
      ...createDefaultContinuousPlan(today),
      completedHalfHizbs: [
        {
          halfHizbNumber: 1,
          khatmaCycle: 1,
          completedOnDayKey: getDayKey(today),
          completedAt: today.getTime(),
          source: 'manual',
        },
      ],
    };
    const manualSched = buildContinuousSchedule({
      plan: manualTickPlan,
      cards: [],
      logs: [],
      liveSessionListenSec: 0,
      now: today,
    });
    expect(manualSched.todaySegment.startHalfHizb).toBe(2);
    expect(manualSched.todaySegment.startPage).toBe(7);
    expect(manualSched.todaySegment.endPage).toBe(11);

    // 3) Listening 2× via real audio automatically marks both stations completed
    const audioPlan = createDefaultContinuousPlan(today);
    const audioSched = buildContinuousSchedule({
      plan: audioPlan,
      cards: [],
      logs: [
        { pageNumber: 2, surahNumber: 2, mode: 'focused_listen', grade: 'good', durationSec: 14 * 60, reciterId: 'alafasy', timestamp: today.getTime() - 200_000 },
        { pageNumber: 4, surahNumber: 2, mode: 'focused_listen', grade: 'good', durationSec: 14 * 60, reciterId: 'alafasy', timestamp: today.getTime() - 100_000 },
      ],
      liveSessionListenSec: 0,
      now: today,
    });
    expect(audioSched.dailyCompletedCount).toBe(2);
    expect(audioSched.dailySlotTasks.every((t) => t.completed)).toBe(true);
  });

  it('follows the exact gradual plan (Day 1 = 5, Days 2..6 = 6, Day 7 = 7, Day 14 = 8, Day 30 = 9) and supports intensive mode', () => {
    const alafasy = getReciterById('alafasy');

    // 1) Gradual default: 5 daily repeats + 1 listen per due review -> Day 1 = 5, Week = 7, Month = 9
    expect(getDailyUnitListenCounts(5, 1, 'gradual')).toEqual({
      afterDayListens: 5,
      afterWeekListens: 7,
      afterMonthListens: 9,
      afterWeekReviewListens: 2,
      afterMonthReviewListens: 4,
    });
    expect(getDailyUnitTimeProjection(DAILY_UNIT_OPTIONS[0], alafasy.avgMinPerHalfHizb, 5, 1, 'gradual')).toEqual({
      afterDayMin: 65,
      afterWeekMin: 91,
      afterMonthMin: 117,
    });

    // Verify Day 1..Day 7 exact daily totals with 5 repeats + 1 review: 5, 6, 6, 6, 6, 6, 7!
    const baseDate = new Date(2026, 11, 29, 9, 0, 0);
    const expectedByDay = [5, 6, 6, 6, 6, 6, 7];
    for (let dayIdx = 0; dayIdx < expectedByDay.length; dayIdx++) {
      const p: ContinuousPlanConfig = {
        ...createDefaultContinuousPlan(new Date(2026, 11, 1, 9, 0, 0)),
        dayOneRepeats: 5,
        reviewRepeats: 1,
        reviewCadence: 'gradual',
        completedDaysCount: dayIdx,
        lastCompletedCalendarKey: dayIdx > 0 ? '2026-12-28' : null,
      };
      const s = buildContinuousSchedule({ plan: p, cards: [], logs: [], liveSessionListenSec: 0, now: baseDate });
      expect(s.dailySlotTasks).toHaveLength(expectedByDay[dayIdx]);
    }

    // 2) Intensive mode: 5 daily repeats + 2 listens per review
    expect(getDailyUnitListenCounts(5, 2, 'intensive')).toEqual({
      afterDayListens: 5,
      afterWeekListens: 11,
      afterMonthListens: 15,
      afterWeekReviewListens: 6,
      afterMonthReviewListens: 10,
    });

    // Day 2 (1 due review) with 5 repeats + 2 listens per review = 7 stations in chronological order!
    const day2 = new Date(2026, 11, 29, 9, 0, 0);
    const planDay2Rev2: ContinuousPlanConfig = {
      ...createDefaultContinuousPlan(new Date(2026, 11, 28, 9, 0, 0)),
      dayOneRepeats: 5,
      reviewRepeats: 2,
      completedDaysCount: 1,
      lastCompletedCalendarKey: '2026-12-28',
    };
    const schedDay2 = buildContinuousSchedule({
      plan: planDay2Rev2,
      cards: [],
      logs: [],
      liveSessionListenSec: 0,
      reciterMinPerHalfHizb: alafasy.avgMinPerHalfHizb,
      now: day2,
    });
    expect(schedDay2.dailySlotTasks).toHaveLength(7); // 5 new + 2 review listens = 7!
    const slotOrder = { after_fajr: 0, during_work: 1, after_dhuhr: 2, evening: 3 };
    const ranks = schedDay2.dailySlotTasks.map((t) => slotOrder[t.slotId]);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('builds spoken Arabic tafsir + authentic Asbab Al-Nuzul scripts and splits long speech cleanly for TTS', () => {
    const story = getAuthenticStoryForAyah(2, 255);
    expect(story?.titleAr).toContain('آية الكرسي');

    // Ayah WITH verified Asbab Al-Nuzul story
    const withStory = buildSpokenExplanationScript({
      surah: 2,
      ayahs: [{ ayah: 186, tafsirText: 'وإذا سألك عبادي عني فإني قريب أجيب دعوة الداع إذا دعان.' }],
    });
    expect(withStory.hasStory).toBe(true);
    expect(withStory.storyTitleAr).toBeTruthy();
    expect(withStory.text).toContain('تفسير الآية 186');
    expect(withStory.text).toContain('والمعنى:');

    // Chunk of 3 Ayahs WITHOUT specific sabab nuzul
    const chunk = buildSpokenExplanationScript({
      surah: 2,
      ayahs: [
        { ayah: 2, tafsirText: 'ذلك القرآن العظيم لا شك فيه.' },
        { ayah: 3, tafsirText: 'الذين يؤمنون بالغيب ويقيمون الصلاة.' },
        { ayah: 4, tafsirText: 'والذين يؤمنون بما أنزل إليك.' },
      ],
    });
    expect(chunk.hasStory).toBe(false);
    expect(chunk.text).toContain('شرح الآيات من 2 إلى 4');

    // Long Arabic script splits into safe TTS chunks (<= 155 chars each) without dropping words
    const longText = Array.from({ length: 6 }, () => 'هذا شرح واضح وميسر لمعاني الآيات الكريمة في سورة البقرة.').join(' ');
    const chunks = splitArabicIntoSpeechChunks(longText, 120);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(120);
    }
    const ttsUrl = buildGoogleTtsUrl('تفسير الآية 1', 'ar', 'ar-XA-Wavenet-B');
    expect(ttsUrl).toMatch(/^\/api\/tts\?lang=ar&voice=ar-XA-Wavenet-B&q=/);
  });

  it('always schedules spaced repetition review lessons on Day 2, Day 4, Day 7, and Day 30 even after manual ledger ticks', () => {
    const today = new Date(2026, 11, 28, 21, 30, 0);
    const todayKey = getDayKey(today);

    // Manual tick of ن1 in Progress Ledger -> Day 2 (ن2) MUST include Day-2 review of ن1!
    const day2Manual: ContinuousPlanConfig = {
      ...createDefaultContinuousPlan(today),
      completedHalfHizbs: [
        { halfHizbNumber: 1, khatmaCycle: 1, completedOnDayKey: todayKey, completedAt: today.getTime(), source: 'manual' },
      ],
    };
    const sched2 = buildContinuousSchedule({ plan: day2Manual, cards: [], logs: [], liveSessionListenSec: 0, now: today });
    expect(sched2.todaySegment.startHalfHizb).toBe(2);
    expect(sched2.todayDueReviews.map((r) => [r.segment.startHalfHizb, r.stageDayNumber])).toEqual([[1, 2]]);
    expect(sched2.dailySlotTasks.some((t) => t.title.includes('اليوم 2') && t.startHalfHizb === 1)).toBe(true);

    // Manual tick of ن1..ن6 -> Day 7 (ن7) MUST include Day 2 (ن6) and Day 7 (ن1) reviews (gradual default)!
    const day7Manual: ContinuousPlanConfig = {
      ...createDefaultContinuousPlan(today),
      completedHalfHizbs: [1, 2, 3, 4, 5, 6].map((hh) => ({
        halfHizbNumber: hh,
        khatmaCycle: 1,
        completedOnDayKey: todayKey,
        completedAt: today.getTime(),
        source: 'manual' as const,
      })),
    };
    const sched7 = buildContinuousSchedule({ plan: day7Manual, cards: [], logs: [], liveSessionListenSec: 0, now: today });
    expect(sched7.todaySegment.startHalfHizb).toBe(7);
    expect(sched7.todayDueReviews.map((r) => [r.segment.startHalfHizb, r.stageDayNumber])).toEqual([
      [6, 2],
      [1, 7],
    ]);

    // Check + Uncheck toggle AND direct jumpToHalfHizbInPlan(10)
    let p = createDefaultContinuousPlan(today);
    const s1 = buildContinuousSchedule({ plan: p, cards: [], logs: [], liveSessionListenSec: 0, now: today });
    p = applyTaskCompletionToPlan(p, s1.dailySlotTasks[0], s1.dailySlotTasks, today).plan;
    p = applyTaskCompletionToPlan(p, s1.dailySlotTasks[1], s1.dailySlotTasks, today).plan;
    expect(p.lastCompletedCalendarKey).toBe(todayKey);
    // Uncheck round 2 -> removes checkmark AND reopens today's gate!
    p = applyTaskUncheckToPlan(p, s1.dailySlotTasks[1], today);
    expect(p.lastCompletedCalendarKey).toBeNull();
    const sAfterUncheck = buildContinuousSchedule({ plan: p, cards: [], logs: [], liveSessionListenSec: 0, now: today });
    expect(sAfterUncheck.dailyCompletedCount).toBe(1);
    expect(sAfterUncheck.dailySlotTasks[1].completed).toBe(false);

    // Direct jump to Half-Hizb 10 aligns ledger 1..9 cleanly and schedules Day-2 (ن9) + Day-7 (ن4) reviews!
    const jumped = jumpToHalfHizbInPlan(p, 10, today);
    const sJump = buildContinuousSchedule({ plan: jumped, cards: [], logs: [], liveSessionListenSec: 0, now: today });
    expect(sJump.todaySegment.startHalfHizb).toBe(10);
    expect(sJump.todayDueReviews.map((r) => [r.segment.startHalfHizb, r.stageDayNumber])).toEqual([
      [9, 2],
      [4, 7],
    ]);
  });

  it('tracks Full-Quran Khatma position across all 6,236 ayahs with exact prev/next ayah stepping across Surah boundaries', () => {
    expect(TOTAL_QURAN_AYAHS).toBe(6236);
    expect(getGlobalAyahIndex(1, 1)).toBe(1);
    expect(getGlobalAyahIndex(1, 7)).toBe(7);
    expect(getGlobalAyahIndex(2, 1)).toBe(8);
    expect(getGlobalAyahIndex(114, 6)).toBe(6236);
    expect(getKhatmaProgressPercent(1, 1)).toBe(0);
    expect(getKhatmaProgressPercent(114, 6)).toBe(100);

    // Next ayah crosses Al-Fatihah 1:7 -> Al-Baqarah 2:1
    const nextFromFatiha = getNextAyah(1, 7);
    expect(nextFromFatiha.surah).toBe(2);
    expect(nextFromFatiha.ayah).toBe(1);
    expect(nextFromFatiha.page).toBe(2);
    expect(nextFromFatiha.wrappedKhatma).toBe(false);

    // Prev ayah crosses Al-Baqarah 2:1 -> Al-Fatihah 1:7
    const prevFromBaqarah = getPrevAyah(2, 1);
    expect(prevFromBaqarah.surah).toBe(1);
    expect(prevFromBaqarah.ayah).toBe(7);
    expect(prevFromBaqarah.page).toBe(1);
    expect(prevFromBaqarah.atStart).toBe(false);

    // Prev ayah at 1:1 stays safely at start
    const prevAtStart = getPrevAyah(1, 1);
    expect(prevAtStart.surah).toBe(1);
    expect(prevAtStart.ayah).toBe(1);
    expect(prevAtStart.atStart).toBe(true);

    // Next ayah at An-Nas 114:6 wraps to 1:1 and marks Khatma complete!
    const wrapEnd = getNextAyah(114, 6);
    expect(wrapEnd.surah).toBe(1);
    expect(wrapEnd.ayah).toBe(1);
    expect(wrapEnd.wrappedKhatma).toBe(true);

    // Stateful Khatma service saves exact stop position and supports stepNextAyah / stepPrevAyah
    khatmaService.startNewKhatma(false);
    const saved = khatmaService.savePosition(18, 10, { reciterId: 'alafasy' });
    expect(saved.surahNumber).toBe(18);
    expect(saved.ayahNumber).toBe(10);
    expect(saved.pageNumber).toBe(294);

    const steppedFwd = khatmaService.stepNextAyah();
    expect(steppedFwd.state.surahNumber).toBe(18);
    expect(steppedFwd.state.ayahNumber).toBe(11);

    const steppedBack = khatmaService.stepPrevAyah();
    expect(steppedBack.state.surahNumber).toBe(18);
    expect(steppedBack.state.ayahNumber).toBe(10);

    // Completing 114:6 increments completedKhatmas & khatmaNumber cleanly
    khatmaService.savePosition(114, 6);
    const finished = khatmaService.stepNextAyah();
    expect(finished.wrappedKhatma).toBe(true);
    expect(finished.state.surahNumber).toBe(1);
    expect(finished.state.ayahNumber).toBe(1);
    expect(finished.state.completedKhatmas).toBeGreaterThanOrEqual(1);
    expect(finished.state.khatmaNumber).toBeGreaterThanOrEqual(2);
  });

  it('defaults Tafsir priority to without_tafsir and switches cleanly between without_tafsir and with_tafsir', () => {
    audioEngine.setTafsirPriorityMode('without_tafsir');
    let snap = audioEngine.getSnapshot();
    expect(snap.tafsirPriorityMode).toBe('without_tafsir');
    expect(snap.tafsirNarrationEnabled).toBe(false);

    audioEngine.setTafsirPriorityMode('with_tafsir');
    snap = audioEngine.getSnapshot();
    expect(snap.tafsirPriorityMode).toBe('with_tafsir');
    expect(snap.tafsirNarrationEnabled).toBe(true);

    audioEngine.setTafsirPriorityMode('without_tafsir');
    snap = audioEngine.getSnapshot();
    expect(snap.tafsirPriorityMode).toBe('without_tafsir');
    expect(snap.tafsirNarrationEnabled).toBe(false);
  });

  it('computes exact Hifz Echo user repeat duration matching the Sheikh recitation length (3s -> 3s, 10s -> 10s)', () => {
    // 3 seconds Sheikh recitation -> exact 3 seconds for user
    expect(computeHifzRepeatDurationMs(3000, 1, 1)).toBe(3000);
    // 10 seconds Sheikh recitation -> exact 10 seconds for user
    expect(computeHifzRepeatDurationMs(10000, 1, 1)).toBe(10000);
    // Longer 22.5s ayah -> exact 22.5s for user
    expect(computeHifzRepeatDurationMs(22500, 1, 1)).toBe(22500);
    // Slower playback rate (0.75x) proportionally scales the repeat pause
    expect(computeHifzRepeatDurationMs(3000, 0.75, 1)).toBe(4000);
    // +25% breathing room option
    expect(computeHifzRepeatDurationMs(10000, 1, 1.25)).toBe(12500);
    // Minimum 1s floor for ultra-short clips
    expect(computeHifzRepeatDurationMs(400, 1, 1)).toBe(1000);
  });

  it('accurately aligns spoken Arabic ASR transcripts word-by-word against Uthmani Quran script (including Muqattaat, dagger alifs, and skipped words)', () => {
    // 1) Canonical Uthmani Rasm normalization
    expect(normalizeQuranWord('ٱلصَّلَوٰةَ', true)).toBe('الصلاه');
    expect(normalizeQuranWord('ٱلزَّكَوٰةَ', true)).toBe('الزكاه');
    expect(normalizeQuranWord('مَـٰلِكِ', true)).toBe('مالك');
    expect(normalizeQuranWord('ٱلْعَـٰلَمِينَ', true)).toBe('العالمين');

    // 2) Full word-by-word streaming alignment on Al-Fatihah + Al-Baqarah Muqatta'at & Uthmani spellings
    const targets = buildRecitationTargets([
      {
        verseKey: '1:1',
        surahNumber: 1,
        ayahNumber: 1,
        pageNumber: 1,
        textUthmani: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ',
      },
      {
        verseKey: '1:2',
        surahNumber: 1,
        ayahNumber: 2,
        pageNumber: 1,
        textUthmani: 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَـٰلَمِينَ',
      },
      {
        verseKey: '2:1',
        surahNumber: 2,
        ayahNumber: 1,
        pageNumber: 2,
        textUthmani: 'الٓمٓ',
      },
      {
        verseKey: '2:3',
        surahNumber: 2,
        ayahNumber: 3,
        pageNumber: 2,
        textUthmani: 'وَيُقِيمُونَ ٱلصَّلَوٰةَ',
      },
    ]);

    const aligner = new RecitationSessionAligner(targets);
    // Stream MSA ASR output word-by-word
    let snap = aligner.ingestSpokenText('بسم الله الرحمن الرحيم', false);
    expect(snap.cursor).toBe(4);
    expect(snap.correctCount).toBe(4);

    // Next ayah with dagger alif (العالمين) + Al-Huruf Al-Muqatta'at (ألف لام ميم) + Uthmani الصلاة
    snap = aligner.ingestSpokenText('الحمد لله رب العالمين ألف لام ميم ويقيمون الصلاة', true);
    expect(snap.completed).toBe(true);
    expect(snap.accuracyPercent).toBe(100);
    expect(snap.missedCount).toBe(0);

    // 3) Skipped-word detection + hint reveal
    const aligner2 = new RecitationSessionAligner(targets);
    // User skips "الله" and says "بسم الرحمن"
    const afterSkip = aligner2.ingestSpokenText('بسم الرحمن', true);
    expect(afterSkip.statuses[0]).toBe('correct');
    expect(afterSkip.statuses[1]).toBe('missed');
    expect(afterSkip.statuses[2]).toBe('correct');
    expect(afterSkip.missedCount).toBe(1);

    // Hint reveals the next word cleanly
    const afterHint = aligner2.revealNextHint();
    expect(afterHint.statuses[3]).toBe('hinted');
    expect(afterHint.cursor).toBe(4);

    // 4) Smart page-wide auto-anchor: user starts reciting from Ayah 4 (middle of page!) -> auto-detects Ayah 4 and reveals from there!
    const fatihaTargets = buildRecitationTargets([
      { verseKey: '1:1', surahNumber: 1, ayahNumber: 1, pageNumber: 1, textUthmani: 'بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ' },
      { verseKey: '1:2', surahNumber: 1, ayahNumber: 2, pageNumber: 1, textUthmani: 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَـٰلَمِينَ' },
      { verseKey: '1:4', surahNumber: 1, ayahNumber: 4, pageNumber: 1, textUthmani: 'مَـٰلِكِ يَوْمِ ٱلدِّينِ' },
      { verseKey: '1:5', surahNumber: 1, ayahNumber: 5, pageNumber: 1, textUthmani: 'إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ' },
    ]);
    const freeStart = new RecitationSessionAligner(fatihaTargets);
    const anchored = freeStart.ingestSpokenAlternatives(['ملك يوم الدين', 'مالك يوم الدين'], true);
    expect(anchored.hasAnchored).toBe(true);
    // Ayahs 1:1 & 1:2 stay hidden (not yet recited!), Ayah 1:4 words (indices 8, 9, 10) are revealed!
    expect(anchored.statuses[0]).toBe('hidden');
    expect(anchored.statuses[8]).toBe('correct');
    expect(anchored.statuses[9]).toBe('correct');
    expect(anchored.statuses[10]).toBe('correct');
    expect(anchored.activeVerseKey).toBe('1:5');

    // Continuing seamlessly into Ayah 1:5 reveals every word after it!
    const nextVerse = freeStart.ingestSpokenText('إياك نعبد وإياك نستعين', true);
    expect(nextVerse.completed).toBe(true);
    expect(nextVerse.statuses[11]).toBe('correct');
    expect(nextVerse.statuses[14]).toBe('correct');
  });
});
