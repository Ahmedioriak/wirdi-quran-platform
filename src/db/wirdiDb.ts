import Dexie, { type EntityTable } from 'dexie';
import type { Card as FsrsCard } from 'ts-fsrs';
import type { ReminderConfig } from '../services/reminderService';

export interface MushafWord {
  id: number;
  position: number;
  charTypeName: 'word' | 'end' | 'pause' | string;
  textUthmani: string;
  codeV1: string;
  codeV2: string;
  lineNumber: number;
  pageNumber: number;
}

export interface MushafVerse {
  verseKey: string; // e.g. "2:255"
  surahNumber: number;
  ayahNumber: number;
  pageNumber: number;
  juzNumber: number;
  hizbNumber: number;
  rubElHizbNumber: number;
  textUthmani: string;
  words: MushafWord[];
}

export interface MushafPageRecord {
  pageNumber: number;
  verses: MushafVerse[];
  juzNumber: number;
  hizbNumber: number;
  rubElHizbNumber: number;
  lineCount: number;
  fetchedAt: number;
  source: 'quran.com-v4' | 'alquran.cloud-fallback';
  verifiedAt?: number;
  verificationPassed?: boolean;
}

export interface VerseTimestamp {
  verseKey: string;
  timestampFrom: number; // ms
  timestampTo: number; // ms
  duration: number; // ms
  segments: number[][]; // [wordPos, fromMs, toMs]
}

export interface AudioChapterMetaRecord {
  key: string; // `${reciterId}:${surahNumber}`
  reciterId: string;
  surahNumber: number;
  audioUrl: string;
  durationSec: number | null;
  timestamps: VerseTimestamp[];
  isHealthy: boolean;
  checkedAt: number;
}

export type StudyMode =
  | 'background_listen'
  | 'focused_listen'
  | 'mushaf_follow'
  | 'active_recall'
  | 'actual_recitation';

export type RecallGrade = 'again' | 'hard' | 'good' | 'easy';

export interface SrsCardRecord {
  id: string; // `page:${pageNumber}`
  pageNumber: number;
  surahNumber: number;
  title: string;
  milestoneIndex: number; // 0..5 -> [1,2,4,7,14,30], >=6 -> FSRS long-term
  nextIntervalDays: number;
  dueAt: number; // epoch ms
  fsrsCard: FsrsCard;
  weakScore: number; // higher = weaker passage needing priority review
  lastMode: StudyMode | null;
  lastGrade: RecallGrade | null;
  reviewCount: number;
  lapses: number;
  createdAt: number;
  updatedAt: number;
}

export interface ReviewLogRecord {
  id?: number;
  pageNumber: number;
  surahNumber: number;
  mode: StudyMode;
  grade: RecallGrade;
  durationSec: number;
  reciterId: string;
  timestamp: number;
}

export interface BookmarkRecord {
  verseKey: string; // primary key e.g. "2:255"
  pageNumber: number;
  surahNumber: number;
  ayahNumber: number;
  label: string;
  createdAt: number;
}

export interface PageNoteRecord {
  pageNumber: number; // primary key 1..604
  content: string;
  updatedAt: number;
}

export interface OfflinePackRecord {
  packId: string;
  title: string;
  pages: number[];
  reciterId: string;
  audioUrls: string[];
  audioCount: number;
  downloadedAt: number;
}

export interface PersistedPlayerState {
  reciterId: string;
  surahNumber: number;
  ayahNumber: number;
  pageNumber: number;
  currentTimeSec: number;
  playbackMode: 'surah' | 'ayah' | 'page' | 'range' | 'continuous';
  rangeStartPage: number;
  rangeEndPage: number;
  repeatCount: number; // 1 = once, 0 = infinite
  playbackRate: number;
  autoFollowMushaf: boolean;
  updatedAt: number;
}

export interface UserSettingsRecord {
  key: 'main';
  fontMode: 'qcf_v2' | 'uthmani_unicode';
  fontScale: number; // 0.85..1.4
  dailyGoalPages: number;
  reminder: ReminderConfig;
  focusMode: boolean;
  hideTextForRecitation: boolean;
  themeMode?: 'light' | 'sepia' | 'dark';
  deviceId: string;
  lastSyncedAt: number | null;
}

export interface AppKVRecord {
  key: string;
  value: unknown;
}

class WirdiDatabase extends Dexie {
  pages!: EntityTable<MushafPageRecord, 'pageNumber'>;
  audioMeta!: EntityTable<AudioChapterMetaRecord, 'key'>;
  srsCards!: EntityTable<SrsCardRecord, 'id'>;
  reviewLogs!: EntityTable<ReviewLogRecord, 'id'>;
  bookmarks!: EntityTable<BookmarkRecord, 'verseKey'>;
  notes!: EntityTable<PageNoteRecord, 'pageNumber'>;
  offlinePacks!: EntityTable<OfflinePackRecord, 'packId'>;
  kv!: EntityTable<AppKVRecord, 'key'>;

  constructor() {
    super('WirdiQuranDB_v1');
    this.version(1).stores({
      pages: 'pageNumber, juzNumber, fetchedAt',
      audioMeta: 'key, reciterId, surahNumber, checkedAt',
      srsCards: 'id, pageNumber, surahNumber, dueAt, weakScore',
      reviewLogs: '++id, pageNumber, surahNumber, mode, timestamp',
      bookmarks: 'verseKey, pageNumber, surahNumber, createdAt',
      notes: 'pageNumber, updatedAt',
      offlinePacks: 'packId, reciterId, downloadedAt',
      kv: 'key',
    });
  }
}

export const db = new WirdiDatabase();

export interface WirdiExportSnapshot {
  schemaVersion: 1;
  exportedAt: string;
  app: 'wirdi';
  srsCards: SrsCardRecord[];
  reviewLogs: ReviewLogRecord[];
  bookmarks: BookmarkRecord[];
  notes: PageNoteRecord[];
  playerState: PersistedPlayerState | null;
  settings: UserSettingsRecord | null;
  continuousPlanV2?: unknown;
  wirdiMemory?: unknown;
  fullKhatmaState?: unknown;
}

export async function getKV<T>(key: string): Promise<T | null> {
  const row = await db.kv.get(key);
  return row ? (row.value as T) : null;
}

export async function setKV<T>(key: string, value: T): Promise<void> {
  await db.kv.put({ key, value });
}

export async function exportUserSnapshot(): Promise<WirdiExportSnapshot> {
  const [srsCards, reviewLogs, bookmarks, notes, playerState, settings, continuousPlanV2, wirdiMemory, fullKhatmaState] =
    await Promise.all([
      db.srsCards.toArray(),
      db.reviewLogs.toArray(),
      db.bookmarks.toArray(),
      db.notes.toArray(),
      getKV<PersistedPlayerState>('playerState'),
      getKV<UserSettingsRecord>('settings'),
      getKV<unknown>('continuousPlanV2'),
      getKV<unknown>('wirdiMemory'),
      getKV<unknown>('fullKhatmaState'),
    ]);
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'wirdi',
    srsCards,
    reviewLogs,
    bookmarks,
    notes,
    playerState,
    settings,
    continuousPlanV2: continuousPlanV2 ?? undefined,
    wirdiMemory: wirdiMemory ?? undefined,
    fullKhatmaState: fullKhatmaState ?? undefined,
  };
}

export async function importUserSnapshot(
  raw: unknown,
): Promise<{ importedCards: number; importedLogs: number; importedBookmarks: number; importedNotes: number }> {
  if (!raw || typeof raw !== 'object') {
    throw new Error('ملف النسخة الاحتياطية غير صالح.');
  }
  const snap = raw as Partial<WirdiExportSnapshot>;
  if (snap.app !== 'wirdi' || snap.schemaVersion !== 1) {
    throw new Error('صيغة الملف لا تطابق إصدار نسخة وِردي (schemaVersion: 1).');
  }

  const srsCards = Array.isArray(snap.srsCards) ? snap.srsCards : [];
  const reviewLogs = Array.isArray(snap.reviewLogs) ? snap.reviewLogs : [];
  const bookmarks = Array.isArray(snap.bookmarks) ? snap.bookmarks : [];
  const notes = Array.isArray(snap.notes) ? snap.notes : [];

  let addedLogs = 0;

  await db.transaction('rw', [db.srsCards, db.reviewLogs, db.bookmarks, db.notes, db.kv], async () => {
    if (srsCards.length) await db.srsCards.bulkPut(srsCards);
    if (reviewLogs.length) {
      const existingLogs = await db.reviewLogs.toArray();
      const existingKeys = new Set(
        existingLogs.map((l) => `${l.timestamp}:${l.pageNumber}:${l.durationSec}:${l.mode}`),
      );
      const uniqueNewLogs = reviewLogs
        .map(({ id: _omit, ...rest }) => rest)
        .filter((l) => {
          const k = `${l.timestamp}:${l.pageNumber}:${l.durationSec}:${l.mode}`;
          if (existingKeys.has(k)) return false;
          existingKeys.add(k);
          return true;
        });
      if (uniqueNewLogs.length) {
        await db.reviewLogs.bulkAdd(uniqueNewLogs);
        addedLogs = uniqueNewLogs.length;
      }
    }
    if (bookmarks.length) await db.bookmarks.bulkPut(bookmarks);
    if (notes.length) await db.notes.bulkPut(notes);
    if (snap.playerState) await db.kv.put({ key: 'playerState', value: snap.playerState });
    if (snap.settings) await db.kv.put({ key: 'settings', value: snap.settings });
    if (snap.continuousPlanV2) await db.kv.put({ key: 'continuousPlanV2', value: snap.continuousPlanV2 });
    if (snap.wirdiMemory) await db.kv.put({ key: 'wirdiMemory', value: snap.wirdiMemory });
    if (snap.fullKhatmaState) await db.kv.put({ key: 'fullKhatmaState', value: snap.fullKhatmaState });
  });

  // Mirror restored memory and continuous plan synchronously into localStorage so reloads reflect cloud state immediately
  if (typeof window !== 'undefined') {
    try {
      if (snap.wirdiMemory) window.localStorage.setItem('wirdi_memory_v1', JSON.stringify(snap.wirdiMemory));
      if (snap.continuousPlanV2) window.localStorage.setItem('wirdi_plan_mirror_v2', JSON.stringify(snap.continuousPlanV2));
      if (snap.fullKhatmaState) window.localStorage.setItem('yusr_full_khatma_v1', JSON.stringify(snap.fullKhatmaState));
    } catch {}
  }

  return {
    importedCards: srsCards.length,
    importedLogs: addedLogs,
    importedBookmarks: bookmarks.length,
    importedNotes: notes.length,
  };
}
