import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  type Card as FsrsCard,
  type Grade,
} from 'ts-fsrs';
import {
  db,
  type RecallGrade,
  type ReviewLogRecord,
  type SrsCardRecord,
  type StudyMode,
} from '../db/wirdiDb';
import { getPageStructuralMeta, getSurahInfo } from '../data/quranMeta';

/**
 * Required core retention backbone: Day 1, 2, 4, 7, 14, 30.
 */
export const CORE_MILESTONE_DAYS = [1, 2, 4, 7, 14, 30] as const;

export interface StudyModeSpec {
  id: StudyMode;
  labelAr: string;
  descriptionAr: string;
  /** Depth multiplier: background listening reinforces memory gently, recitation validates full mastery */
  depthWeight: number;
  /** Whether this mode alone can advance a card to the next long-term milestone */
  canAdvanceMilestone: boolean;
}

export const STUDY_MODES: StudyModeSpec[] = [
  {
    id: 'background_listen',
    labelAr: 'استماع خلفي',
    descriptionAr: 'استماع أثناء العمل أو القيادة لترسيخ الإيقاع الصوتي دون متابعة بصرية',
    depthWeight: 0.35,
    canAdvanceMilestone: false,
  },
  {
    id: 'focused_listen',
    labelAr: 'استماع مركّز',
    descriptionAr: 'إنصات كامل للتلاوة وتدبر مخارج الحروف وترابط الآيات',
    depthWeight: 0.55,
    canAdvanceMilestone: false,
  },
  {
    id: 'mushaf_follow',
    labelAr: 'استماع مع متابعة المصحف',
    descriptionAr: 'متابعة بصرية لصفحة مصحف المدينة أثناء تلاوة القارئ لربط الذاكرة البصرية بالسمعية',
    depthWeight: 0.75,
    canAdvanceMilestone: true,
  },
  {
    id: 'active_recall',
    labelAr: 'محاولة استرجاع الآية',
    descriptionAr: 'اختبار التذكر قبل النظر للمصحف مع كشف الآيات تدريجياً',
    depthWeight: 0.9,
    canAdvanceMilestone: true,
  },
  {
    id: 'actual_recitation',
    labelAr: 'تسميع فعلي',
    descriptionAr: 'تسميع المقطع غيباً بالكامل ثم التحقق من المصحف أو مقارنة بالقارئ',
    depthWeight: 1.0,
    canAdvanceMilestone: true,
  },
];

const MODE_MAP = new Map<StudyMode, StudyModeSpec>(STUDY_MODES.map((m) => [m.id, m]));

export function getStudyModeSpec(mode: StudyMode): StudyModeSpec {
  return MODE_MAP.get(mode) ?? STUDY_MODES[2];
}

const fsrsEngine = fsrs(
  generatorParameters({
    request_retention: 0.9,
    maximum_interval: 180,
    enable_fuzz: false,
  }),
);

function toFsrsRating(grade: RecallGrade): Grade {
  switch (grade) {
    case 'again':
      return Rating.Again;
    case 'hard':
      return Rating.Hard;
    case 'good':
      return Rating.Good;
    case 'easy':
      return Rating.Easy;
  }
}

export function createInitialSrsCard(pageNumber: number, now = new Date()): SrsCardRecord {
  const meta = getPageStructuralMeta(pageNumber);
  const surah = getSurahInfo(meta.firstSurah);
  return {
    id: `page:${pageNumber}`,
    pageNumber,
    surahNumber: meta.firstSurah,
    title: `صفحة ${pageNumber} — ${surah.nameAr}`,
    milestoneIndex: 0,
    nextIntervalDays: CORE_MILESTONE_DAYS[0],
    dueAt: now.getTime(),
    fsrsCard: createEmptyCard(now),
    weakScore: 0,
    lastMode: null,
    lastGrade: null,
    reviewCount: 0,
    lapses: 0,
    createdAt: now.getTime(),
    updatedAt: now.getTime(),
  };
}

/**
 * Pure hybrid scheduler: combines ts-fsrs (DSR memory model) with:
 * 1) The 5 distinct Quran learning modes (background_listen .. actual_recitation)
 * 2) The mandatory core retention schedule: Day 1, 2, 4, 7, 14, 30
 * 3) Weak passage scoring for automatic weak-passage prioritization
 */
export function computeNextReview(
  existing: SrsCardRecord,
  mode: StudyMode,
  grade: RecallGrade,
  now = new Date(),
): SrsCardRecord {
  const modeSpec = getStudyModeSpec(mode);
  const normalizedCard: FsrsCard = {
    ...existing.fsrsCard,
    due: new Date(existing.fsrsCard.due),
    last_review: existing.fsrsCard.last_review ? new Date(existing.fsrsCard.last_review) : undefined,
  };

  // Run ts-fsrs on the card
  const rating = toFsrsRating(grade);
  const scheduled = fsrsEngine.repeat(normalizedCard, now)[rating].card;
  const fsrsDays = Math.max(1, Math.round(scheduled.scheduled_days || 1));

  let milestoneIndex = existing.milestoneIndex;
  let nextIntervalDays: number;
  let weakScore = existing.weakScore;
  let lapses = existing.lapses;

  if (grade === 'again') {
    // Reset to Day 1 milestone and flag as weak passage
    milestoneIndex = 0;
    nextIntervalDays = CORE_MILESTONE_DAYS[0];
    weakScore = Math.min(100, existing.weakScore + 30);
    lapses += 1;
  } else if (grade === 'hard') {
    // Hold or step back one milestone, pull review closer
    milestoneIndex = Math.max(0, existing.milestoneIndex - 1);
    const baseDays = CORE_MILESTONE_DAYS[Math.min(milestoneIndex, CORE_MILESTONE_DAYS.length - 1)];
    nextIntervalDays = Math.max(1, Math.round(Math.min(baseDays, fsrsDays * 0.85)));
    weakScore = Math.min(100, existing.weakScore + 15);
  } else {
    // Good or Easy
    const isEasy = grade === 'easy';

    if (!modeSpec.canAdvanceMilestone) {
      // Passive/focused listening strengthens familiarity & lowers weakScore gently,
      // but preserves the core schedule until verified with Mushaf follow / recall / recitation
      const currentCore =
        CORE_MILESTONE_DAYS[Math.min(milestoneIndex, CORE_MILESTONE_DAYS.length - 1)];
      nextIntervalDays = Math.max(1, Math.round(currentCore * (0.6 + modeSpec.depthWeight * 0.4)));
      weakScore = Math.max(0, existing.weakScore - (mode === 'focused_listen' ? 6 : 3));
    } else {
      // Active modes advance along Day 1 -> 2 -> 4 -> 7 -> 14 -> 30, then smoothly blend with FSRS
      const stepAdvance = isEasy && mode === 'actual_recitation' ? 2 : 1;
      milestoneIndex = Math.min(CORE_MILESTONE_DAYS.length, existing.milestoneIndex + stepAdvance);

      if (milestoneIndex < CORE_MILESTONE_DAYS.length) {
        const coreDay = CORE_MILESTONE_DAYS[milestoneIndex];
        // Blend core schedule with FSRS stability weighted by study mode depth
        const blended = Math.round(coreDay * 0.7 + Math.min(coreDay * 1.4, fsrsDays) * 0.3 * modeSpec.depthWeight);
        nextIntervalDays = Math.max(coreDay, Math.min(coreDay + 3, blended));
        // Keep exact backbone milestone alignment when Good
        if (!isEasy) {
          nextIntervalDays = coreDay;
        }
      } else {
        // Past Day 30: FSRS governs long-term retention (>= 30 days)
        nextIntervalDays = Math.max(30, Math.round(fsrsDays * modeSpec.depthWeight));
      }

      const recoveryBonus = Math.round((isEasy ? 24 : 16) * modeSpec.depthWeight);
      weakScore = Math.max(0, existing.weakScore - recoveryBonus);
    }
  }

  const dueAt = now.getTime() + nextIntervalDays * 24 * 60 * 60 * 1000;

  return {
    ...existing,
    milestoneIndex,
    nextIntervalDays,
    dueAt,
    fsrsCard: {
      ...scheduled,
      due: new Date(dueAt),
    },
    weakScore,
    lastMode: mode,
    lastGrade: grade,
    reviewCount: existing.reviewCount + 1,
    lapses,
    updatedAt: now.getTime(),
  };
}

export async function recordPageReview(params: {
  pageNumber: number;
  mode: StudyMode;
  grade: RecallGrade;
  durationSec: number;
  reciterId: string;
}): Promise<SrsCardRecord> {
  const now = new Date();
  const id = `page:${params.pageNumber}`;
  const existing = (await db.srsCards.get(id)) ?? createInitialSrsCard(params.pageNumber, now);
  const updated = computeNextReview(existing, params.mode, params.grade, now);

  const log: ReviewLogRecord = {
    pageNumber: params.pageNumber,
    surahNumber: updated.surahNumber,
    mode: params.mode,
    grade: params.grade,
    durationSec: Math.max(0, Math.round(params.durationSec)),
    reciterId: params.reciterId,
    timestamp: now.getTime(),
  };

  await db.transaction('rw', [db.srsCards, db.reviewLogs], async () => {
    await db.srsCards.put(updated);
    await db.reviewLogs.add(log);
  });

  return updated;
}

/**
 * Records REAL elapsed audio listening seconds automatically from the audio player.
 * Unlike manual station checkboxes, this tracks every real minute played — including repeating
 * the same passage 2× or 3× — and progressively strengthens SRS familiarity/mastery on that page.
 */
export async function recordRealAudioListening(params: {
  pageNumber: number;
  surahNumber: number;
  durationSec: number;
  reciterId: string;
  mode?: StudyMode;
}): Promise<SrsCardRecord | null> {
  const cleanSec = Math.round(params.durationSec);
  if (cleanSec < 3) return null;

  const now = new Date();
  const mode: StudyMode = params.mode ?? 'focused_listen';
  const id = `page:${params.pageNumber}`;
  const existing = (await db.srsCards.get(id)) ?? createInitialSrsCard(params.pageNumber, now);

  // Determine how many real seconds the user has already listened to this page today
  const startOfDayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const todayPageLogs = await db.reviewLogs
    .where('timestamp')
    .aboveOrEqual(startOfDayMs)
    .filter((l) => l.pageNumber === params.pageNumber)
    .toArray();
  const prevSecToday = todayPageLogs.reduce((acc, l) => acc + l.durationSec, 0);
  const nextSecToday = prevSecToday + cleanSec;

  // Each ~120s (~1 full Mushaf page listen) strengthens familiarity and lowers weakScore;
  // repeating the same page 2× or 3× yields progressively stronger retention credit.
  const prevPasses = Math.floor(prevSecToday / 120);
  const nextPasses = Math.floor(nextSecToday / 120);
  const crossedNewPass = nextPasses > prevPasses;

  let updatedCard: SrsCardRecord = existing;
  if (crossedNewPass) {
    // Repeated listening (>= 2 passes on the same page) upgrades effective depth to mushaf_follow
    const effectiveMode: StudyMode = nextPasses >= 2 && mode === 'background_listen' ? 'focused_listen' : mode;
    const effectiveGrade: RecallGrade = nextPasses >= 3 ? 'easy' : 'good';
    updatedCard = computeNextReview(existing, effectiveMode, effectiveGrade, now);
  } else {
    // Still gently strengthen familiarity and update recency without inflating reviewCount
    const gentleDrop = cleanSec >= 45 ? 2 : cleanSec >= 15 ? 1 : 0;
    updatedCard = {
      ...existing,
      weakScore: Math.max(0, existing.weakScore - gentleDrop),
      lastMode: existing.lastMode ?? mode,
      updatedAt: now.getTime(),
    };
  }

  const log: ReviewLogRecord = {
    pageNumber: params.pageNumber,
    surahNumber: params.surahNumber || updatedCard.surahNumber,
    mode,
    grade: nextPasses >= 3 ? 'easy' : 'good',
    durationSec: cleanSec,
    reciterId: params.reciterId,
    timestamp: now.getTime(),
  };

  await db.transaction('rw', [db.srsCards, db.reviewLogs], async () => {
    await db.srsCards.put(updatedCard);
    await db.reviewLogs.add(log);
  });

  return updatedCard;
}

export interface PeriodStats {
  totalSessions: number;
  totalMinutes: number;
  uniquePagesReviewed: number;
  recitationSessions: number;
  listeningSessions: number;
  dailyBuckets: Array<{ dateKey: string; label: string; sessions: number; minutes: number }>;
}

export function calculatePeriodStats(logs: ReviewLogRecord[], days: 7 | 30, now = new Date()): PeriodStats {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const cutoff = startOfToday - (days - 1) * 86_400_000;
  const filtered = logs.filter((l) => l.timestamp >= cutoff);

  const bucketMap = new Map<string, { dateKey: string; label: string; sessions: number; minutes: number }>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(startOfToday - i * 86_400_000);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label = `${d.getDate()}/${d.getMonth() + 1}`;
    bucketMap.set(key, { dateKey: key, label, sessions: 0, minutes: 0 });
  }

  let totalSec = 0;
  let recitationSessions = 0;
  let listeningSessions = 0;
  const uniquePages = new Set<number>();

  for (const log of filtered) {
    totalSec += log.durationSec;
    uniquePages.add(log.pageNumber);
    if (log.mode === 'actual_recitation' || log.mode === 'active_recall') {
      recitationSessions += 1;
    } else {
      listeningSessions += 1;
    }
    const d = new Date(log.timestamp);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const bucket = bucketMap.get(key);
    if (bucket) {
      bucket.sessions += 1;
      bucket.minutes += Math.max(1, Math.round(log.durationSec / 60));
    }
  }

  return {
    totalSessions: filtered.length,
    totalMinutes: Math.round(totalSec / 60),
    uniquePagesReviewed: uniquePages.size,
    recitationSessions,
    listeningSessions,
    dailyBuckets: Array.from(bucketMap.values()),
  };
}
