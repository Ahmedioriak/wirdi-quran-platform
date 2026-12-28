import {
  getKV,
  setKV,
  type PersistedPlayerState,
  type VerseTimestamp,
} from '../db/wirdiDb';
import {
  DEFAULT_RECITER_ID,
  getAyahAudioUrl,
  getFallbackSurahAudioUrl,
  getPrimarySurahAudioUrl,
  getReciterById,
  type Reciter,
} from '../data/reciters';
import {
  getAyahKeysForHalfHizbRange,
  getAyahKeysForPage,
  getAyahKeysForPageRange,
  getHalfHizbRangeMeta,
  getPageForAyah,
  getSurahInfo,
  TOTAL_SURAHS,
  type DailyHalfHizbSpan,
} from '../data/quranMeta';
import { getChapterAudioMeta } from './quranApi';
import {
  getLocalAlafasySurahTimestamps,
  getLocalDiskSurahUrl,
  isSurahInDiskLibrary,
  probeLocalAlafasyManifest,
} from './localAudioLibrary';
import { saveMemoryPatch } from './memoryService';
import { recordRealAudioListening } from './spacedRepetition';
import { getSpokenTafsirForRange, prefetchSurahTafsirMuyassar } from './tafsirService';
import { tafsirNarrator } from './tafsirNarrator';
import { getNextAyah, getPrevAyah, khatmaService } from './khatmaService';

export type PlaybackMode = 'surah' | 'ayah' | 'page' | 'range' | 'continuous';
export type ConnectionStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'reconnecting' | 'offline' | 'error';
export type ListeningContextMode = 'recall' | 'work' | 'driving' | null;
export type TafsirNarrationFrequency = 'every_ayah' | 'every_3_ayahs' | 'every_5_ayahs';
export type TafsirPriorityMode = 'without_tafsir' | 'with_tafsir';

const LS_TAFSIR_PRIORITY_KEY = 'yusr_tafsir_priority_v1';

function readSavedTafsirPrioritySync(): TafsirPriorityMode {
  if (typeof window === 'undefined') return 'without_tafsir';
  try {
    const raw = window.localStorage.getItem(LS_TAFSIR_PRIORITY_KEY);
    if (raw === 'with_tafsir' || raw === 'without_tafsir') return raw;
  } catch {
    // ignore
  }
  return 'without_tafsir';
}

function writeSavedTafsirPrioritySync(mode: TafsirPriorityMode) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_TAFSIR_PRIORITY_KEY, mode);
  } catch {
    // ignore
  }
}

export interface ActiveTafsirNarration {
  surah: number;
  fromAyah: number;
  toAyah: number;
  text: string;
  hasStory: boolean;
  storyTitleAr?: string;
}

export function formatCompletedRoundsAr(count: number): string {
  const n = Math.max(0, Math.trunc(count));
  if (n === 0) return 'الجولة الأولى جارية';
  if (n === 1) return 'أكملت مرة واحدة';
  if (n === 2) return 'أكملت مرتين';
  if (n <= 10) return `أكملت ${n} مرات`;
  return `أكملت ${n} مرة`;
}

export function formatWirdLoopStatusAr(snapshot: Pick<
  AudioEngineSnapshot,
  'activeWirdLabelAr' | 'repeatCount' | 'currentRepeatIteration' | 'completedSegmentRounds'
>): string | null {
  if (!snapshot.activeWirdLabelAr) return null;
  const isInfinite = snapshot.repeatCount === 0;
  const isFiniteMulti = snapshot.repeatCount > 1;
  if (!isInfinite && !isFiniteMulti && snapshot.completedSegmentRounds === 0) return null;

  const roundTag = isFiniteMulti
    ? `الجولة ${snapshot.currentRepeatIteration} من ${snapshot.repeatCount}`
    : `الجولة ${snapshot.currentRepeatIteration}`;

  if (snapshot.completedSegmentRounds === 0) {
    return `تكرار ${snapshot.activeWirdLabelAr} • ${roundTag}`;
  }
  return `يعيد ${snapshot.activeWirdLabelAr} • ${roundTag} (${formatCompletedRoundsAr(snapshot.completedSegmentRounds)})`;
}

export function computeHifzRepeatDurationMs(
  ayahRecitationMs: number,
  playbackRate = 1,
  timeMultiplier = 1,
): number {
  const safeRate = Math.max(0.5, Math.min(2, playbackRate || 1));
  const safeMult = Math.max(0.75, Math.min(2, timeMultiplier || 1));
  const realPlayMs = Math.max(1000, ayahRecitationMs / safeRate);
  return Math.round(realPlayMs * safeMult);
}

export interface AyahQueueItem {
  surah: number;
  ayah: number;
  verseKey: string;
  page: number;
}

interface LocalSurahSegmentItem {
  surah: number;
  startAyah: number;
  endAyah: number;
  startMs: number;
  endMs: number;
  timestamps: VerseTimestamp[];
}

export interface AudioEngineSnapshot {
  reciter: Reciter;
  playbackMode: PlaybackMode;
  isPlaying: boolean;
  status: ConnectionStatus;
  errorMessage: string | null;
  surahNumber: number;
  ayahNumber: number;
  pageNumber: number;
  activeVerseKey: string | null;
  activeWordPosition: number | null;
  currentTimeSec: number;
  durationSec: number;
  playbackRate: number;
  repeatCount: number; // 1 = once, 0 = infinite
  currentRepeatIteration: number;
  rangeStartPage: number;
  rangeEndPage: number;
  autoFollowMushaf: boolean;
  queueIndex: number;
  queueLength: number;
  hasVerifiedSurahTimestamps: boolean;
  isFromOfflineCache: boolean;
  localLibraryReady: boolean;
  listeningSecondsThisSession: number;
  /** Real playback seconds accumulated since last IndexedDB flush (prevents double-counting) */
  unflushedListenSec: number;
  /** Increments every time real listening seconds are persisted to IndexedDB */
  listenLogRevision: number;
  sleepTimerMode: 'off' | 'minutes' | 'end_of_surah';
  sleepTimerEndAt: number | null;
  sleepTimerRemainingSec: number;
  /** Active planned daily Wird segment label when looping today's Hizb/Half-Hizb/Juz */
  activeWirdLabelAr: string | null;
  /** Listening mode that initiated segment playback (Recall / Work / Driving) */
  activeListeningContext: ListeningContextMode;
  /** Exact Half-Hizb range currently loaded so reciter switches keep the same Wird loop */
  activeWirdHalfHizb: { startHalfHizb: number; spanHalfHizbs: DailyHalfHizbSpan } | null;
  /** Number of full passes completed on the current segment in this session */
  completedSegmentRounds: number;
  /** True when playing in Full-Quran Khatma mode (1:1 -> 114:6 with auto-saved exact ayah) */
  isKhatmaMode: boolean;
  /** User's global playback priority in Settings: pure Quran recitation vs automatic spoken Tafsir */
  tafsirPriorityMode: TafsirPriorityMode;
  /** Spoken Arabic Tafsir & Asbab Al-Nuzul narration mode (auto-pauses reciter after each ayah/chunk) */
  tafsirNarrationEnabled: boolean;
  tafsirNarrationFrequency: TafsirNarrationFrequency;
  tafsirNarrationRate: number;
  isNarratingTafsir: boolean;
  activeTafsirNarration: ActiveTafsirNarration | null;
  /** Hifz Echo / Shadowing Memorization mode: recites ayah -> pauses for exact same duration for user to repeat */
  hifzEchoActive: boolean;
  hifzEchoPhase: 'idle' | 'reciter' | 'user_repeat';
  hifzEchoRemainingMs: number;
  hifzEchoTotalMs: number;
  hifzEchoAyahRepeatCount: number;
  hifzEchoCurrentAyahRepeat: number;
  hifzEchoTimeMultiplier: number;
  hifzEchoLoopPassage: boolean;
  hifzEchoRange: { surah: number; fromAyah: number; toAyah: number } | null;
}

type Listener = (snapshot: AudioEngineSnapshot) => void;

class SmartQuranAudioEngine {
  private audio: HTMLAudioElement | null = null;
  private listeners = new Set<Listener>();
  private timestamps: VerseTimestamp[] = [];
  private queue: AyahQueueItem[] = [];
  private queueIndex = 0;
  private localSegmentQueue: LocalSurahSegmentItem[] = [];
  private localSegmentIndex = 0;
  private activeSegmentEndSec: number | null = null;
  private advancingSegment = false;
  private activeObjectUrl: string | null = null;
  private lastPersistAt = 0;
  private lastTickAt = 0;
  private triedFallbackUrl = false;
  private resumeSeekTargetSec: number | null = null;
  private sleepIntervalId: ReturnType<typeof setInterval> | null = null;
  private unflushedListenSec = 0;
  private unflushedPage = 2;
  private unflushedSurah = 2;
  private flushingListenLog = false;
  private narrationToken = 0;
  private pausedForNarration = false;
  private pendingNarrationRange: { surah: number; fromAyah: number; toAyah: number; count: number } | null = null;
  private lastNarratedVerseKey: string | null = null;
  private narrationResumeAction: (() => Promise<void>) | null = null;
  private hifzItems: AyahQueueItem[] = [];
  private hifzIndex = 0;
  private hifzLoadedSurah: number | null = null;
  private hifzAyahEndSec: number | null = null;
  private hifzCurrentAyahDurationMs = 4000;
  private hifzAyahStartedAtMs = 0;
  private pausedForHifzEcho = false;
  private hifzWaitIntervalId: ReturnType<typeof setInterval> | null = null;
  private hifzSessionToken = 0;
  private hifzFinishingAyah = false;
  private state: AudioEngineSnapshot;

  constructor() {
    const defaultReciter = getReciterById(DEFAULT_RECITER_ID);
    const savedPriority = readSavedTafsirPrioritySync();
    this.state = {
      reciter: defaultReciter,
      playbackMode: 'page',
      isPlaying: false,
      status: 'idle',
      errorMessage: null,
      surahNumber: 2,
      ayahNumber: 1,
      pageNumber: 2,
      activeVerseKey: '2:1',
      activeWordPosition: null,
      currentTimeSec: 0,
      durationSec: 0,
      playbackRate: 1,
      repeatCount: 1,
      currentRepeatIteration: 1,
      rangeStartPage: 2,
      rangeEndPage: 7,
      autoFollowMushaf: true,
      queueIndex: 0,
      queueLength: 0,
      hasVerifiedSurahTimestamps: true,
      isFromOfflineCache: false,
      localLibraryReady: false,
      listeningSecondsThisSession: 0,
      unflushedListenSec: 0,
      listenLogRevision: 0,
      sleepTimerMode: 'off',
      sleepTimerEndAt: null,
      sleepTimerRemainingSec: 0,
      activeWirdLabelAr: null,
      activeListeningContext: null,
      activeWirdHalfHizb: null,
      completedSegmentRounds: 0,
      isKhatmaMode: false,
      tafsirPriorityMode: savedPriority,
      tafsirNarrationEnabled: savedPriority === 'with_tafsir',
      tafsirNarrationFrequency: 'every_ayah',
      tafsirNarrationRate: 1,
      isNarratingTafsir: false,
      activeTafsirNarration: null,
      hifzEchoActive: false,
      hifzEchoPhase: 'idle',
      hifzEchoRemainingMs: 0,
      hifzEchoTotalMs: 0,
      hifzEchoAyahRepeatCount: 1,
      hifzEchoCurrentAyahRepeat: 1,
      hifzEchoTimeMultiplier: 1,
      hifzEchoLoopPassage: false,
      hifzEchoRange: null,
    };

    if (typeof window !== 'undefined') {
      this.initAudioElement();
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
      window.addEventListener('beforeunload', this.handleBeforeUnload);
      window.addEventListener('pagehide', this.handleBeforeUnload);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      void probeLocalAlafasyManifest(true).then((m) => {
        if (m && m.surahCount > 0) {
          this.state = { ...this.state, localLibraryReady: true };
          this.emit();
        }
      });
    }
  }

  private initAudioElement() {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.addEventListener('timeupdate', this.handleTimeUpdate);
    audio.addEventListener('loadedmetadata', this.handleLoadedMetadata);
    audio.addEventListener('ended', this.handleEnded);
    audio.addEventListener('playing', this.handlePlaying);
    audio.addEventListener('pause', this.handlePause);
    audio.addEventListener('waiting', this.handleWaiting);
    audio.addEventListener('stalled', this.handleWaiting);
    audio.addEventListener('error', this.handleError);
    this.audio = audio;
  }

  private enableIosPlaybackSession() {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) {
      try {
        nav.audioSession.type = 'playback';
      } catch {
        // Ignore on unsupported browsers
      }
    }
  }

  private updateMediaSession() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const surah = getSurahInfo(this.state.surahNumber);
    const title =
      this.state.playbackMode === 'surah' || this.state.playbackMode === 'continuous'
        ? `سورة ${surah.nameAr} — آية ${this.state.ayahNumber}`
        : `صفحة ${this.state.pageNumber} • سورة ${surah.nameAr} (${this.state.ayahNumber})`;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist: `الشيخ ${this.state.reciter.nameAr}`,
        album: 'يُسر — مصحف المدينة',
        artwork: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        ],
      });
      navigator.mediaSession.playbackState = this.state.isPlaying ? 'playing' : 'paused';

      navigator.mediaSession.setActionHandler('play', () => {
        void this.resume();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        this.pause();
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        void this.nextAyah();
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        void this.prevAyah();
      });
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        this.seekBy(-(details.seekOffset ?? 10));
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        this.seekBy(details.seekOffset ?? 10);
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          this.seekTo(details.seekTime);
        }
      });
    } catch {
      // Safe no-op
    }
  }

  private emit() {
    const copy = { ...this.state };
    for (const listener of this.listeners) {
      listener(copy);
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): AudioEngineSnapshot {
    return { ...this.state };
  }

  public async restorePersistedState(): Promise<PersistedPlayerState | null> {
    const [saved, manifest, tafsirPrefs] = await Promise.all([
      getKV<PersistedPlayerState>('playerState'),
      probeLocalAlafasyManifest(),
      getKV<{
        priorityMode?: TafsirPriorityMode;
        enabled?: boolean;
        frequency?: TafsirNarrationFrequency;
        rate?: number;
      }>('tafsirNarrationPrefs'),
    ]);
    const localReady = Boolean(manifest && manifest.surahCount === TOTAL_SURAHS);
    const lsPriority = readSavedTafsirPrioritySync();
    const resolvedPriority: TafsirPriorityMode =
      tafsirPrefs?.priorityMode === 'with_tafsir' || tafsirPrefs?.priorityMode === 'without_tafsir'
        ? tafsirPrefs.priorityMode
        : lsPriority;
    writeSavedTafsirPrioritySync(resolvedPriority);
    const prefEnabled = resolvedPriority === 'with_tafsir';
    const prefFreq: TafsirNarrationFrequency =
      tafsirPrefs?.frequency === 'every_3_ayahs' || tafsirPrefs?.frequency === 'every_5_ayahs'
        ? tafsirPrefs.frequency
        : 'every_ayah';
    const prefRate =
      typeof tafsirPrefs?.rate === 'number' && tafsirPrefs.rate >= 0.75 && tafsirPrefs.rate <= 1.5
        ? tafsirPrefs.rate
        : 1;

    if (!saved) {
      this.state = {
        ...this.state,
        localLibraryReady: localReady,
        tafsirPriorityMode: resolvedPriority,
        tafsirNarrationEnabled: prefEnabled,
        tafsirNarrationFrequency: prefFreq,
        tafsirNarrationRate: prefRate,
      };
      this.emit();
      return null;
    }
    const reciter = getReciterById(saved.reciterId);
    const isOldDefaultFatihaIdle =
      saved.surahNumber === 1 &&
      saved.ayahNumber === 1 &&
      saved.pageNumber === 1 &&
      (saved.currentTimeSec || 0) === 0;
    const surahNumber = isOldDefaultFatihaIdle ? 2 : saved.surahNumber || 2;
    const ayahNumber = isOldDefaultFatihaIdle ? 1 : saved.ayahNumber || 1;
    const pageNumber = isOldDefaultFatihaIdle ? 2 : saved.pageNumber || 2;
    const rangeStartPage = isOldDefaultFatihaIdle ? 2 : saved.rangeStartPage || pageNumber;
    const rangeEndPage = isOldDefaultFatihaIdle
      ? 7
      : saved.rangeEndPage || Math.min(604, pageNumber + 1);
    this.state = {
      ...this.state,
      reciter,
      surahNumber,
      ayahNumber,
      pageNumber,
      activeVerseKey: `${surahNumber}:${ayahNumber}`,
      currentTimeSec: saved.currentTimeSec || 0,
      playbackMode: saved.playbackMode || 'page',
      rangeStartPage,
      rangeEndPage,
      repeatCount: typeof saved.repeatCount === 'number' ? saved.repeatCount : 1,
      playbackRate: saved.playbackRate || 1,
      autoFollowMushaf: saved.autoFollowMushaf ?? true,
      hasVerifiedSurahTimestamps: reciter.qdcRecitationId !== null,
      localLibraryReady: localReady,
      tafsirPriorityMode: resolvedPriority,
      tafsirNarrationEnabled: prefEnabled,
      tafsirNarrationFrequency: prefFreq,
      tafsirNarrationRate: prefRate,
    };
    this.resumeSeekTargetSec = saved.currentTimeSec || null;
    this.emit();
    return saved;
  }

  private async flushRealListeningLog(minThresholdSec = 3): Promise<void> {
    if (this.flushingListenLog) return;
    if (this.unflushedListenSec < minThresholdSec) return;

    const secToFlush = Math.round(this.unflushedListenSec);
    if (secToFlush < minThresholdSec) return;

    const pageToLog = this.unflushedPage || this.state.pageNumber || 2;
    const surahToLog = this.unflushedSurah || this.state.surahNumber || 2;
    const reciterId = this.state.reciter.id;
    const mode =
      this.state.playbackMode === 'continuous'
        ? 'background_listen'
        : this.state.autoFollowMushaf
          ? 'mushaf_follow'
          : 'focused_listen';

    this.flushingListenLog = true;
    this.unflushedListenSec = Math.max(0, this.unflushedListenSec - secToFlush);
    this.state = {
      ...this.state,
      unflushedListenSec: this.unflushedListenSec,
    };
    this.emit();

    try {
      await recordRealAudioListening({
        pageNumber: pageToLog,
        surahNumber: surahToLog,
        durationSec: secToFlush,
        reciterId,
        mode,
      });
      this.state = {
        ...this.state,
        listenLogRevision: this.state.listenLogRevision + 1,
      };
      this.emit();
    } catch {
      // Restore unflushed seconds on transient IndexedDB error so nothing is lost
      this.unflushedListenSec += secToFlush;
      this.state = { ...this.state, unflushedListenSec: this.unflushedListenSec };
      this.emit();
    } finally {
      this.flushingListenLog = false;
    }
  }

  private persistState(force = false) {
    const now = Date.now();
    if (!force && now - this.lastPersistAt < 2000) return;
    this.lastPersistAt = now;
    const payload: PersistedPlayerState = {
      reciterId: this.state.reciter.id,
      surahNumber: this.state.surahNumber,
      ayahNumber: this.state.ayahNumber,
      pageNumber: this.state.pageNumber,
      currentTimeSec: this.state.currentTimeSec,
      playbackMode: this.state.playbackMode,
      rangeStartPage: this.state.rangeStartPage,
      rangeEndPage: this.state.rangeEndPage,
      repeatCount: this.state.repeatCount,
      playbackRate: this.state.playbackRate,
      autoFollowMushaf: this.state.autoFollowMushaf,
      updatedAt: now,
    };
    void setKV('playerState', payload);
    // Only update reading memory when audio is actually playing so idle beforeunload never overwrites Mushaf page!
    if (this.state.isPlaying) {
      saveMemoryPatch({
        lastPage: this.state.pageNumber,
        lastSurah: this.state.surahNumber,
        lastAyah: this.state.ayahNumber,
        lastVerseKey: `${this.state.surahNumber}:${this.state.ayahNumber}`,
        lastAudioTimeSec: this.state.currentTimeSec,
        lastReciterId: this.state.reciter.id,
      });
    }
  }

  private async resolvePlayableSrc(url: string): Promise<{ src: string; fromCache: boolean }> {
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
    if (url.startsWith('/audio/') || url.startsWith('/local-audio/')) {
      return { src: url, fromCache: true };
    }
    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open('wirdi-offline-audio');
        const hit = await cache.match(url);
        if (hit) {
          const blob = await hit.blob();
          const objUrl = URL.createObjectURL(blob);
          this.activeObjectUrl = objUrl;
          return { src: objUrl, fromCache: true };
        }
      } catch {
        // Fallback to network stream
      }
    }
    return { src: url, fromCache: false };
  }

  private async loadAndPlaySource(url: string, startTimeSec = 0) {
    if (!this.audio) return;
    this.enableIosPlaybackSession();
    this.triedFallbackUrl = false;
    this.advancingSegment = false;
    this.resumeSeekTargetSec = startTimeSec > 0 ? startTimeSec : null;

    this.state = {
      ...this.state,
      status: 'loading',
      errorMessage: null,
    };
    this.emit();

    const { src, fromCache } = await this.resolvePlayableSrc(url);
    this.state = { ...this.state, isFromOfflineCache: fromCache };

    this.audio.src = src;
    this.audio.playbackRate = this.state.playbackRate;
    this.audio.load();

    try {
      await this.audio.play();
      this.lastTickAt = Date.now();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر بدء التشغيل الصوتي';
      this.state = {
        ...this.state,
        isPlaying: false,
        status: 'paused',
        errorMessage: msg.includes('interact') ? 'اضغط على زر التشغيل لبدء التلاوة' : msg,
      };
      this.emit();
    }
  }

  /**
   * Groups an ayah list into gapless local surah segments when Sheikh Mishary Alafasy's
   * complete 114-surah offline disk library + millisecond timestamps are available.
   */
  private async tryBuildLocalSegments(items: AyahQueueItem[]): Promise<LocalSurahSegmentItem[] | null> {
    if (this.state.reciter.id !== 'alafasy') return null;
    const manifest = await probeLocalAlafasyManifest(true);
    if (!manifest || manifest.surahCount === 0) return null;

    const groups: Array<{ surah: number; startAyah: number; endAyah: number }> = [];
    for (const item of items) {
      const last = groups[groups.length - 1];
      if (last && last.surah === item.surah) {
        last.endAyah = item.ayah;
      } else {
        groups.push({ surah: item.surah, startAyah: item.ayah, endAyah: item.ayah });
      }
    }

    const segments: LocalSurahSegmentItem[] = [];
    for (const g of groups) {
      if (!isSurahInDiskLibrary('alafasy', g.surah)) return null;
      const ts = await getLocalAlafasySurahTimestamps(g.surah);
      if (!ts || ts.length === 0) return null;

      const startEntry = ts.find((t) => t.verseKey === `${g.surah}:${g.startAyah}`);
      const endEntry = ts.find((t) => t.verseKey === `${g.surah}:${g.endAyah}`);
      if (!startEntry || !endEntry) return null;

      segments.push({
        surah: g.surah,
        startAyah: g.startAyah,
        endAyah: g.endAyah,
        startMs: startEntry.timestampFrom,
        endMs: endEntry.timestampTo,
        timestamps: ts,
      });
    }
    return segments;
  }

  private async playCurrentLocalSegment() {
    const seg = this.localSegmentQueue[this.localSegmentIndex];
    if (!seg) return;

    this.timestamps = seg.timestamps;
    this.activeSegmentEndSec = seg.endMs / 1000;
    const startPage = getPageForAyah(seg.surah, seg.startAyah);

    this.state = {
      ...this.state,
      surahNumber: seg.surah,
      ayahNumber: seg.startAyah,
      pageNumber: startPage,
      activeVerseKey: `${seg.surah}:${seg.startAyah}`,
      activeWordPosition: null,
      queueIndex: this.localSegmentIndex,
      queueLength: this.localSegmentQueue.length,
      hasVerifiedSurahTimestamps: true,
      localLibraryReady: true,
    };
    this.emit();

    const localUrl = getLocalDiskSurahUrl('alafasy', seg.surah);
    await this.loadAndPlaySource(localUrl, seg.startMs / 1000);
    this.updateMediaSession();
    this.persistState(true);
  }

  /** Play full Surah (uses local 114-surah library for Mishary when installed, else QDC / MP3Quran) */
  public async playSurah(
    surahNumber: number,
    options?: {
      startAyah?: number;
      startTimeSec?: number;
      mode?: 'surah' | 'continuous';
      isKhatma?: boolean;
      withTafsirForSession?: boolean;
    },
  ) {
    const mode = options?.mode ?? 'surah';
    const isKhatma = Boolean(options?.isKhatma);
    this.clearHifzEchoInternal();
    const effectiveTafsir =
      typeof options?.withTafsirForSession === 'boolean'
        ? options.withTafsirForSession
        : this.state.tafsirPriorityMode === 'with_tafsir';
    const surah = getSurahInfo(surahNumber);
    const startAyah = options?.startAyah ?? 1;
    const page = getPageForAyah(surah.number, startAyah);

    this.queue = [];
    this.queueIndex = 0;
    this.localSegmentQueue = [];
    this.localSegmentIndex = 0;
    this.activeSegmentEndSec = null;
    this.timestamps = [];

    let targetUrl = getPrimarySurahAudioUrl(this.state.reciter, surah.number);
    let seekSec = options?.startTimeSec ?? 0;
    let hasTimestamps = false;

    // Prefer Mishary Alafasy's complete local offline disk library when available!
    await probeLocalAlafasyManifest();
    if (isSurahInDiskLibrary(this.state.reciter.id, surah.number)) {
      targetUrl = getLocalDiskSurahUrl(this.state.reciter.id, surah.number);
      const localTs = await getLocalAlafasySurahTimestamps(surah.number);
      if (localTs && localTs.length > 0) {
        this.timestamps = localTs;
        hasTimestamps = true;
        if (startAyah > 1 && seekSec === 0) {
          const ts = localTs.find((t) => t.verseKey === `${surah.number}:${startAyah}`);
          if (ts) seekSec = ts.timestampFrom / 1000;
        }
      }
    } else if (this.state.reciter.qdcRecitationId !== null) {
      const meta = await getChapterAudioMeta(this.state.reciter.id, surah.number);
      if (meta && meta.timestamps.length > 0) {
        this.timestamps = meta.timestamps;
        targetUrl = meta.audioUrl;
        hasTimestamps = true;
        if (startAyah > 1 && seekSec === 0) {
          const ts = meta.timestamps.find((t) => t.verseKey === `${surah.number}:${startAyah}`);
          if (ts) seekSec = ts.timestampFrom / 1000;
        }
      }
    }

    this.state = {
      ...this.state,
      playbackMode: mode,
      surahNumber: surah.number,
      ayahNumber: startAyah,
      pageNumber: page,
      activeVerseKey: `${surah.number}:${startAyah}`,
      activeWordPosition: null,
      currentRepeatIteration: 1,
      queueIndex: 0,
      queueLength: 0,
      hasVerifiedSurahTimestamps: hasTimestamps,
      activeWirdLabelAr: null,
      activeListeningContext: null,
      activeWirdHalfHizb: null,
      completedSegmentRounds: 0,
      isKhatmaMode: isKhatma,
      tafsirNarrationEnabled: effectiveTafsir,
      isNarratingTafsir: false,
      activeTafsirNarration: null,
      hifzEchoActive: false,
      hifzEchoPhase: 'idle',
      hifzEchoRemainingMs: 0,
      hifzEchoTotalMs: 0,
      hifzEchoAyahRepeatCount: 1,
      hifzEchoCurrentAyahRepeat: 1,
      hifzEchoTimeMultiplier: 1,
      hifzEchoLoopPassage: false,
      hifzEchoRange: null,
    };
    if (isKhatma) {
      khatmaService.savePosition(surah.number, startAyah, { reciterId: this.state.reciter.id });
    }
    this.cancelActiveNarration();
    if (effectiveTafsir) {
      tafsirNarrator.unlockOnUserGesture();
      void prefetchSurahTafsirMuyassar(surah.number);
    }
    this.emit();
    await this.loadAndPlaySource(targetUrl, seekSec);
    this.updateMediaSession();
    this.persistState(true);
  }

  private async playAyahSequence(
    items: AyahQueueItem[],
    mode: 'ayah' | 'page' | 'range',
    rangeMeta?: { startPage: number; endPage: number },
    startVerseKey?: string,
  ) {
    if (items.length === 0) return;

    let startIdx = 0;
    if (startVerseKey) {
      const found = items.findIndex((i) => i.verseKey === startVerseKey);
      if (found >= 0) startIdx = found;
    }

    const slicedItems = items.slice(startIdx);
    const first = slicedItems[0];

    // Prefer gapless local Mishary Alafasy 114-surah disk library + millisecond timestamps!
    const localSegments = await this.tryBuildLocalSegments(slicedItems);
    if (localSegments && localSegments.length > 0) {
      this.queue = [];
      this.queueIndex = 0;
      this.localSegmentQueue = localSegments;
      this.localSegmentIndex = 0;
      this.state = {
        ...this.state,
        playbackMode: mode,
        rangeStartPage: rangeMeta?.startPage ?? first.page,
        rangeEndPage: rangeMeta?.endPage ?? first.page,
        currentRepeatIteration: 1,
      };
      await this.playCurrentLocalSegment();
      return;
    }

    // Standard EveryAyah verse-by-verse queue for other reciters or remote browser sessions
    this.localSegmentQueue = [];
    this.localSegmentIndex = 0;
    this.activeSegmentEndSec = null;
    this.timestamps = [];
    this.queue = items;
    this.queueIndex = startIdx;

    this.state = {
      ...this.state,
      playbackMode: mode,
      rangeStartPage: rangeMeta?.startPage ?? first.page,
      rangeEndPage: rangeMeta?.endPage ?? first.page,
      surahNumber: first.surah,
      ayahNumber: first.ayah,
      pageNumber: first.page,
      activeVerseKey: first.verseKey,
      activeWordPosition: null,
      currentRepeatIteration: 1,
      queueIndex: startIdx,
      queueLength: items.length,
      hasVerifiedSurahTimestamps: false,
    };
    this.emit();
    await this.playCurrentQueueItem();
  }

  /** Play Full-Quran Khatma continuously from the saved (or chosen) exact Surah + Ayah */
  public async playKhatma(surahNumber?: number, ayahNumber?: number) {
    this.clearHifzEchoInternal();
    const saved = khatmaService.getState();
    const targetSurah = surahNumber ?? saved.surahNumber;
    const targetAyah = ayahNumber ?? saved.ayahNumber;
    const surahInfo = getSurahInfo(targetSurah);
    const safeAyah = Math.max(1, Math.min(surahInfo.ayahCount, Math.trunc(targetAyah || 1)));

    khatmaService.savePosition(surahInfo.number, safeAyah, { reciterId: this.state.reciter.id });

    // Verify that we actually have per-ayah timestamps (local Mishary disk library OR QDC API)
    // so every single ayah is tracked and saved accurately. If timestamps are unavailable,
    // automatically use the EveryAyah verse-by-verse queue so ayah saving NEVER gets stuck!
    await probeLocalAlafasyManifest();
    let canUseFullSurahWithTimestamps = false;
    if (isSurahInDiskLibrary(this.state.reciter.id, surahInfo.number)) {
      const localTs = await getLocalAlafasySurahTimestamps(surahInfo.number);
      canUseFullSurahWithTimestamps = Boolean(localTs && localTs.length > 0);
    } else if (this.state.reciter.qdcRecitationId !== null) {
      const meta = await getChapterAudioMeta(this.state.reciter.id, surahInfo.number);
      canUseFullSurahWithTimestamps = Boolean(meta && meta.timestamps.length > 0);
    }

    if (canUseFullSurahWithTimestamps) {
      await this.playSurah(surahInfo.number, {
        startAyah: safeAyah,
        mode: 'continuous',
        isKhatma: true,
      });
      return;
    }

    // For EveryAyah-only reciters (e.g. Muaiqly, Dosari): build verse-by-verse queue for the rest of the surah
    // so every single ayah tracks & saves cleanly and auto-advances to surah + 1!
    const items: AyahQueueItem[] = [];
    for (let a = safeAyah; a <= surahInfo.ayahCount; a++) {
      items.push({
        surah: surahInfo.number,
        ayah: a,
        verseKey: `${surahInfo.number}:${a}`,
        page: getPageForAyah(surahInfo.number, a),
      });
    }
    this.cancelActiveNarration();
    this.localSegmentQueue = [];
    this.localSegmentIndex = 0;
    this.activeSegmentEndSec = null;
    this.timestamps = [];
    this.queue = items;
    this.queueIndex = 0;

    const first = items[0];
    const effectiveTafsir = this.state.tafsirPriorityMode === 'with_tafsir';
    this.state = {
      ...this.state,
      playbackMode: 'continuous',
      isKhatmaMode: true,
      tafsirNarrationEnabled: effectiveTafsir,
      rangeStartPage: first.page,
      rangeEndPage: surahInfo.endPage,
      surahNumber: first.surah,
      ayahNumber: first.ayah,
      pageNumber: first.page,
      activeVerseKey: first.verseKey,
      activeWordPosition: null,
      currentRepeatIteration: 1,
      queueIndex: 0,
      queueLength: items.length,
      hasVerifiedSurahTimestamps: false,
      activeWirdLabelAr: null,
      activeListeningContext: null,
      activeWirdHalfHizb: null,
      completedSegmentRounds: 0,
    };
    if (this.state.tafsirNarrationEnabled) {
      void prefetchSurahTafsirMuyassar(surahInfo.number);
    }
    this.emit();
    await this.playCurrentQueueItem();
  }

  /** Play an exact Ayah */
  public async playAyah(
    surahNumber: number,
    ayahNumber: number,
    options?: { withTafsirForSession?: boolean },
  ) {
    this.clearHifzEchoInternal();
    const page = getPageForAyah(surahNumber, ayahNumber);
    const effectiveTafsir =
      typeof options?.withTafsirForSession === 'boolean'
        ? options.withTafsirForSession
        : this.state.tafsirPriorityMode === 'with_tafsir';
    this.cancelActiveNarration();
    this.state = {
      ...this.state,
      isKhatmaMode: false,
      tafsirNarrationEnabled: effectiveTafsir,
      activeWirdLabelAr: null,
      activeListeningContext: null,
      activeWirdHalfHizb: null,
      completedSegmentRounds: 0,
    };
    if (effectiveTafsir) {
      tafsirNarrator.unlockOnUserGesture();
      void prefetchSurahTafsirMuyassar(surahNumber);
    }
    await this.playAyahSequence(
      [{ surah: surahNumber, ayah: ayahNumber, verseKey: `${surahNumber}:${ayahNumber}`, page }],
      'ayah',
      { startPage: page, endPage: page },
    );
  }

  /** Play every Ayah on a specific Madani Mushaf page in exact order */
  public async playPage(pageNumber: number, startVerseKey?: string) {
    this.clearHifzEchoInternal();
    const items = getAyahKeysForPage(pageNumber).map((k) => ({ ...k, page: pageNumber }));
    this.cancelActiveNarration();
    const effectiveTafsir = this.state.tafsirPriorityMode === 'with_tafsir';
    this.state = {
      ...this.state,
      isKhatmaMode: false,
      tafsirNarrationEnabled: effectiveTafsir,
      activeWirdLabelAr: null,
      activeListeningContext: null,
      activeWirdHalfHizb: null,
      completedSegmentRounds: 0,
    };
    if (effectiveTafsir && items[0]) {
      void prefetchSurahTafsirMuyassar(items[0].surah);
    }
    await this.playAyahSequence(items, 'page', { startPage: pageNumber, endPage: pageNumber }, startVerseKey);
  }

  /** Play an exact Madani Mushaf segment: 1 (نصف حزب), 2 (حزب), 3 (حزب ونصف), or 4 (جزء) */
  public async playHalfHizb(
    startHalfHizb: number,
    spanHalfHizbs: DailyHalfHizbSpan = 1,
    startVerseKey?: string,
    options?: {
      autoLoop?: boolean;
      repeatCount?: number;
      listeningContext?: ListeningContextMode;
      labelAr?: string;
      preserveLoopCounters?: boolean;
    },
  ) {
    this.clearHifzEchoInternal();
    const meta = getHalfHizbRangeMeta(startHalfHizb, spanHalfHizbs);
    const items = getAyahKeysForHalfHizbRange(meta.startHalfHizb, spanHalfHizbs);
    this.cancelActiveNarration();
    if (this.state.tafsirNarrationEnabled) {
      void prefetchSurahTafsirMuyassar(meta.firstSurah);
    }
    const prevRound = options?.preserveLoopCounters ? this.state.currentRepeatIteration : 1;
    const prevCompleted = options?.preserveLoopCounters ? this.state.completedSegmentRounds : 0;
    const nextRepeatCount =
      typeof options?.repeatCount === 'number'
        ? Math.max(0, Math.trunc(options.repeatCount))
        : options?.autoLoop
          ? 0
          : this.state.repeatCount;

    const effectiveTafsir = this.state.tafsirPriorityMode === 'with_tafsir';
    this.state = {
      ...this.state,
      isKhatmaMode: false,
      tafsirNarrationEnabled: effectiveTafsir,
      repeatCount: nextRepeatCount,
      activeWirdLabelAr: options?.labelAr ?? meta.shortCodeAr,
      activeListeningContext: options?.listeningContext ?? null,
      activeWirdHalfHizb: { startHalfHizb: meta.startHalfHizb, spanHalfHizbs },
      completedSegmentRounds: prevCompleted,
    };
    await this.playAyahSequence(
      items,
      'range',
      { startPage: meta.startPage, endPage: meta.endPage },
      startVerseKey,
    );
    if (options?.preserveLoopCounters && prevRound > 1) {
      this.state = { ...this.state, currentRepeatIteration: prevRound };
      this.emit();
    }
  }

  /** Play a multi-page passage */
  public async playPageRange(startPage: number, endPage: number, startVerseKey?: string) {
    this.clearHifzEchoInternal();
    const items = getAyahKeysForPageRange(startPage, endPage);
    this.cancelActiveNarration();
    const effectiveTafsir = this.state.tafsirPriorityMode === 'with_tafsir';
    this.state = {
      ...this.state,
      isKhatmaMode: false,
      tafsirNarrationEnabled: effectiveTafsir,
      activeWirdLabelAr: null,
      activeListeningContext: null,
      activeWirdHalfHizb: null,
      completedSegmentRounds: 0,
    };
    if (effectiveTafsir && items[0]) {
      void prefetchSurahTafsirMuyassar(items[0].surah);
    }
    await this.playAyahSequence(
      items,
      'range',
      { startPage: Math.min(startPage, endPage), endPage: Math.max(startPage, endPage) },
      startVerseKey,
    );
  }

  private async playCurrentQueueItem() {
    const item = this.queue[this.queueIndex];
    if (!item) return;
    this.state = {
      ...this.state,
      surahNumber: item.surah,
      ayahNumber: item.ayah,
      pageNumber: item.page,
      activeVerseKey: item.verseKey,
      activeWordPosition: null,
      queueIndex: this.queueIndex,
      queueLength: this.queue.length,
    };
    this.emit();
    if (this.state.isKhatmaMode) {
      khatmaService.savePosition(item.surah, item.ayah, { reciterId: this.state.reciter.id });
    }
    const url = getAyahAudioUrl(this.state.reciter, item.surah, item.ayah);
    await this.loadAndPlaySource(url, 0);
    this.updateMediaSession();
    this.persistState(true);
  }

  /** Seamless Reciter Switch without losing exact Surah/Ayah/Page position */
  public async switchReciter(newReciterId: string) {
    const nextReciter = getReciterById(newReciterId);
    if (nextReciter.id === this.state.reciter.id) return;

    const wasPlaying = this.state.isPlaying;
    const {
      playbackMode,
      surahNumber,
      ayahNumber,
      pageNumber,
      activeVerseKey,
      rangeStartPage,
      rangeEndPage,
    } = this.state;

    this.state = {
      ...this.state,
      reciter: nextReciter,
      hasVerifiedSurahTimestamps: nextReciter.qdcRecitationId !== null,
    };
    this.emit();
    this.persistState(true);

    if (!wasPlaying && this.state.status === 'idle') return;

    if (this.state.hifzEchoActive && this.hifzItems.length > 0) {
      this.hifzLoadedSurah = null;
      await this.playCurrentHifzItem();
    } else if (this.state.isKhatmaMode) {
      await this.playKhatma(surahNumber, ayahNumber);
    } else if (playbackMode === 'surah' || playbackMode === 'continuous') {
      await this.playSurah(surahNumber, { startAyah: ayahNumber, mode: playbackMode });
    } else if (playbackMode === 'ayah') {
      await this.playAyah(surahNumber, ayahNumber);
    } else if (playbackMode === 'page') {
      await this.playPage(pageNumber, activeVerseKey ?? undefined);
    } else if (playbackMode === 'range') {
      if (this.state.activeWirdHalfHizb) {
        await this.playHalfHizb(
          this.state.activeWirdHalfHizb.startHalfHizb,
          this.state.activeWirdHalfHizb.spanHalfHizbs,
          activeVerseKey ?? undefined,
          {
            autoLoop: this.state.repeatCount === 0,
            listeningContext: this.state.activeListeningContext,
            labelAr: this.state.activeWirdLabelAr ?? undefined,
            preserveLoopCounters: true,
          },
        );
      } else {
        await this.playPageRange(rangeStartPage, rangeEndPage, activeVerseKey ?? undefined);
      }
    }

    if (!wasPlaying) this.pause();
  }

  public async resume() {
    if (!this.audio) return;
    this.enableIosPlaybackSession();

    if (this.state.hifzEchoActive && this.hifzItems.length > 0) {
      await this.playCurrentHifzItem();
      return;
    }

    if (!this.audio.src) {
      const { isKhatmaMode, playbackMode, surahNumber, ayahNumber, pageNumber, currentTimeSec, rangeStartPage, rangeEndPage } =
        this.state;
      if (isKhatmaMode) {
        await this.playKhatma(surahNumber, ayahNumber);
      } else if (playbackMode === 'surah' || playbackMode === 'continuous') {
        await this.playSurah(surahNumber, { startAyah: ayahNumber, startTimeSec: currentTimeSec, mode: playbackMode });
      } else if (playbackMode === 'ayah') {
        await this.playAyah(surahNumber, ayahNumber);
      } else if (playbackMode === 'range') {
        await this.playPageRange(rangeStartPage, rangeEndPage, `${surahNumber}:${ayahNumber}`);
      } else {
        await this.playPage(pageNumber, `${surahNumber}:${ayahNumber}`);
      }
      return;
    }

    try {
      await this.audio.play();
      this.lastTickAt = Date.now();
    } catch (err) {
      this.state = {
        ...this.state,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : 'تعذر استئناف التشغيل',
      };
      this.emit();
    }
  }

  public pause() {
    this.cancelActiveNarration(false);
    this.clearHifzWaitTimer();
    this.pausedForHifzEcho = false;
    this.audio?.pause();
    this.state = {
      ...this.state,
      isPlaying: false,
      status: 'paused',
      hifzEchoPhase: this.state.hifzEchoActive ? 'idle' : this.state.hifzEchoPhase,
    };
    if (this.state.isKhatmaMode) {
      khatmaService.savePosition(this.state.surahNumber, this.state.ayahNumber, {
        reciterId: this.state.reciter.id,
      });
    }
    this.emit();
    this.persistState(true);
  }

  public async togglePlayPause() {
    if (this.state.isPlaying || this.state.isNarratingTafsir || this.state.hifzEchoPhase === 'user_repeat') {
      this.pause();
    } else {
      await this.resume();
    }
  }

  public seekTo(seconds: number) {
    if (!this.audio || !Number.isFinite(seconds)) return;
    this.cancelActiveNarration(true);
    const clamped = Math.max(0, Math.min(this.audio.duration || seconds, seconds));
    if (this.audio.readyState >= 1) {
      this.audio.currentTime = clamped;
    } else {
      this.resumeSeekTargetSec = clamped;
    }
    this.state = { ...this.state, currentTimeSec: clamped };
    this.emit();
  }

  public seekBy(deltaSec: number) {
    this.seekTo(this.state.currentTimeSec + deltaSec);
  }

  public setPlaybackRate(rate: number) {
    const clamped = Math.max(0.5, Math.min(2, rate));
    if (this.audio) this.audio.playbackRate = clamped;
    this.state = { ...this.state, playbackRate: clamped };
    this.emit();
    this.persistState(true);
  }

  public setRepeatCount(count: number) {
    this.state = { ...this.state, repeatCount: Math.max(0, Math.trunc(count)), currentRepeatIteration: 1 };
    this.emit();
    this.persistState(true);
  }

  public setAutoFollowMushaf(enabled: boolean) {
    this.state = { ...this.state, autoFollowMushaf: enabled };
    this.emit();
    this.persistState(true);
  }

  private persistTafsirNarrationPrefs() {
    writeSavedTafsirPrioritySync(this.state.tafsirPriorityMode);
    if (typeof indexedDB !== 'undefined') {
      void setKV('tafsirNarrationPrefs', {
        priorityMode: this.state.tafsirPriorityMode,
        enabled: this.state.tafsirPriorityMode === 'with_tafsir',
        frequency: this.state.tafsirNarrationFrequency,
        rate: this.state.tafsirNarrationRate,
      }).catch(() => {});
    }
  }

  /**
   * Sets the user's global playback priority in Settings:
   * - 'without_tafsir': Pure Quran recitation by default; Tafsir NEVER interrupts unless explicitly played inside Tafsir section.
   * - 'with_tafsir': Automatic spoken Tafsir & Asbab Al-Nuzul after ayahs across all playback.
   */
  public setTafsirPriorityMode(mode: TafsirPriorityMode) {
    const enabled = mode === 'with_tafsir';
    if (enabled) {
      tafsirNarrator.unlockOnUserGesture();
      void prefetchSurahTafsirMuyassar(this.state.surahNumber);
    } else {
      const resumeFn = this.narrationResumeAction;
      this.cancelActiveNarration(true);
      if (resumeFn) {
        void resumeFn();
      }
    }
    this.state = {
      ...this.state,
      tafsirPriorityMode: mode,
      tafsirNarrationEnabled: enabled,
    };
    this.emit();
    this.persistTafsirNarrationPrefs();
  }

  public setTafsirNarrationEnabled(enabled: boolean) {
    this.setTafsirPriorityMode(enabled ? 'with_tafsir' : 'without_tafsir');
  }

  public setTafsirNarrationFrequency(frequency: TafsirNarrationFrequency) {
    this.pendingNarrationRange = null;
    this.state = { ...this.state, tafsirNarrationFrequency: frequency };
    this.emit();
    this.persistTafsirNarrationPrefs();
  }

  public setTafsirNarrationRate(rate: number) {
    const clamped = Math.max(0.8, Math.min(1.4, rate));
    this.state = { ...this.state, tafsirNarrationRate: clamped };
    this.emit();
    this.persistTafsirNarrationPrefs();
  }

  public skipCurrentNarration() {
    if (!this.state.isNarratingTafsir) return;
    const resumeFn = this.narrationResumeAction;
    this.cancelActiveNarration(false);
    if (resumeFn) {
      void resumeFn();
    }
  }

  public async previewCurrentAyahNarration(surahOverride?: number, ayahOverride?: number): Promise<boolean> {
    tafsirNarrator.unlockOnUserGesture();
    const surahNumber = surahOverride ?? this.state.surahNumber;
    const ayahNumber = ayahOverride ?? this.state.ayahNumber;
    const wasPlaying = this.state.isPlaying && !this.state.isNarratingTafsir;
    const script = await getSpokenTafsirForRange(surahNumber, ayahNumber, ayahNumber);
    if (!script) return false;
    await this.runTafsirNarration(surahNumber, ayahNumber, ayahNumber, async () => {
      if (wasPlaying && this.audio?.src) {
        await this.audio.play().catch(() => {});
      } else {
        this.state = { ...this.state, isPlaying: false, status: 'paused' };
        this.emit();
      }
    });
    return true;
  }

  private cancelActiveNarration(clearPending = true) {
    this.narrationToken += 1;
    this.pausedForNarration = false;
    this.narrationResumeAction = null;
    if (clearPending) {
      this.pendingNarrationRange = null;
      this.lastNarratedVerseKey = null;
    }
    tafsirNarrator.stop();
    if (this.state.isNarratingTafsir || this.state.activeTafsirNarration) {
      this.state = {
        ...this.state,
        isNarratingTafsir: false,
        activeTafsirNarration: null,
      };
      this.emit();
    }
  }

  private getNarrationFrequencyThreshold(): number {
    if (this.state.tafsirNarrationFrequency === 'every_3_ayahs') return 3;
    if (this.state.tafsirNarrationFrequency === 'every_5_ayahs') return 5;
    return 1;
  }

  private accumulateVerseForNarration(surah: number, ayah: number): {
    ready: boolean;
    surah: number;
    fromAyah: number;
    toAyah: number;
  } {
    const threshold = this.getNarrationFrequencyThreshold();
    const pending = this.pendingNarrationRange;
    if (!pending || pending.surah !== surah || ayah < pending.toAyah) {
      this.pendingNarrationRange = { surah, fromAyah: ayah, toAyah: ayah, count: 1 };
    } else if (ayah > pending.toAyah) {
      pending.toAyah = ayah;
      pending.count += 1;
    }
    const cur = this.pendingNarrationRange!;
    if (cur.count >= threshold) {
      const snapshot = { surah: cur.surah, fromAyah: cur.fromAyah, toAyah: cur.toAyah };
      this.pendingNarrationRange = null;
      return { ready: true, ...snapshot };
    }
    return { ready: false, surah: cur.surah, fromAyah: cur.fromAyah, toAyah: cur.toAyah };
  }

  private async runTafsirNarration(
    surah: number,
    fromAyah: number,
    toAyah: number,
    resumeAfter: () => Promise<void>,
  ): Promise<void> {
    const token = ++this.narrationToken;
    this.pausedForNarration = true;
    this.audio?.pause();

    const script = await getSpokenTafsirForRange(surah, fromAyah, toAyah);
    if (token !== this.narrationToken) return;

    if (script && script.text) {
      this.narrationResumeAction = resumeAfter;
      this.state = {
        ...this.state,
        isPlaying: true,
        status: 'playing',
        isNarratingTafsir: true,
        activeTafsirNarration: script,
      };
      this.emit();

      await tafsirNarrator.speak(script.text, {
        rate: this.state.tafsirNarrationRate,
        surah,
        fromAyah,
        toAyah,
      });
      if (token !== this.narrationToken) return;
    }

    this.pausedForNarration = false;
    this.narrationResumeAction = null;
    this.state = {
      ...this.state,
      isNarratingTafsir: false,
      activeTafsirNarration: null,
    };
    this.emit();
    await resumeAfter();
  }

  // ---- Hifz Echo / Shadowing Memorization Mode ----

  private clearHifzWaitTimer() {
    if (this.hifzWaitIntervalId) {
      clearInterval(this.hifzWaitIntervalId);
      this.hifzWaitIntervalId = null;
    }
  }

  private clearHifzEchoInternal(resetState = true) {
    this.hifzSessionToken += 1;
    this.clearHifzWaitTimer();
    this.pausedForHifzEcho = false;
    this.hifzFinishingAyah = false;
    this.hifzAyahEndSec = null;
    this.hifzLoadedSurah = null;
    this.hifzItems = [];
    this.hifzIndex = 0;
    if (resetState && (this.state.hifzEchoActive || this.state.hifzEchoPhase !== 'idle')) {
      this.state = {
        ...this.state,
        hifzEchoActive: false,
        hifzEchoPhase: 'idle',
        hifzEchoRemainingMs: 0,
        hifzEchoTotalMs: 0,
        hifzEchoCurrentAyahRepeat: 1,
        hifzEchoRange: null,
      };
    }
  }

  /**
   * Starts Hifz Echo / Shadowing Memorization mode:
   * Recites each ayah, measures the EXACT duration the Sheikh took (e.g. 3s or 10s),
   * automatically pauses for that exact same duration so the user repeats after him,
   * then automatically repeats the ayah (if repeat > 1) or advances to the next ayah!
   */
  public async playHifzEcho(
    items: AyahQueueItem[],
    options?: {
      startIndex?: number;
      ayahRepeatCount?: number;
      timeMultiplier?: number;
      loopPassage?: boolean;
      rangeMeta?: { surah: number; fromAyah: number; toAyah: number } | null;
    },
  ) {
    if (items.length === 0) return;
    this.cancelActiveNarration(true);
    this.clearHifzEchoInternal(false);

    this.queue = [];
    this.queueIndex = 0;
    this.localSegmentQueue = [];
    this.localSegmentIndex = 0;
    this.activeSegmentEndSec = null;
    this.timestamps = [];

    this.hifzItems = items;
    this.hifzIndex = Math.max(0, Math.min(items.length - 1, Math.trunc(options?.startIndex ?? 0)));
    const first = items[this.hifzIndex];
    const ayahRepeatCount = Math.max(1, Math.min(10, Math.trunc(options?.ayahRepeatCount ?? this.state.hifzEchoAyahRepeatCount)));
    const timeMultiplier =
      typeof options?.timeMultiplier === 'number' && options.timeMultiplier >= 0.75 && options.timeMultiplier <= 2
        ? options.timeMultiplier
        : this.state.hifzEchoTimeMultiplier;
    const loopPassage = typeof options?.loopPassage === 'boolean' ? options.loopPassage : this.state.hifzEchoLoopPassage;

    this.state = {
      ...this.state,
      playbackMode: 'range',
      isKhatmaMode: false,
      tafsirNarrationEnabled: false,
      activeWirdLabelAr: null,
      activeListeningContext: null,
      activeWirdHalfHizb: null,
      completedSegmentRounds: 0,
      surahNumber: first.surah,
      ayahNumber: first.ayah,
      pageNumber: first.page,
      activeVerseKey: first.verseKey,
      activeWordPosition: null,
      rangeStartPage: items[0].page,
      rangeEndPage: items[items.length - 1].page,
      queueIndex: this.hifzIndex,
      queueLength: items.length,
      hifzEchoActive: true,
      hifzEchoPhase: 'reciter',
      hifzEchoRemainingMs: 0,
      hifzEchoTotalMs: 0,
      hifzEchoAyahRepeatCount: ayahRepeatCount,
      hifzEchoCurrentAyahRepeat: 1,
      hifzEchoTimeMultiplier: timeMultiplier,
      hifzEchoLoopPassage: loopPassage,
      hifzEchoRange: options?.rangeMeta ?? null,
    };
    this.emit();
    await this.playCurrentHifzItem();
  }

  private async playCurrentHifzItem() {
    const token = this.hifzSessionToken;
    const item = this.hifzItems[this.hifzIndex];
    if (!item) return;

    this.clearHifzWaitTimer();
    this.pausedForHifzEcho = false;
    this.hifzFinishingAyah = false;
    this.hifzAyahEndSec = null;

    // Resolve per-ayah timestamps when available (Mishary local 114-surah library or QDC reciter)
    await probeLocalAlafasyManifest();
    if (token !== this.hifzSessionToken) return;

    let surahUrl: string | null = null;
    let surahTimestamps: VerseTimestamp[] | null = null;

    if (isSurahInDiskLibrary(this.state.reciter.id, item.surah)) {
      const localTs = await getLocalAlafasySurahTimestamps(item.surah);
      if (token !== this.hifzSessionToken) return;
      if (localTs && localTs.length > 0) {
        surahUrl = getLocalDiskSurahUrl(this.state.reciter.id, item.surah);
        surahTimestamps = localTs;
      }
    } else if (this.state.reciter.qdcRecitationId !== null) {
      const meta = await getChapterAudioMeta(this.state.reciter.id, item.surah);
      if (token !== this.hifzSessionToken) return;
      if (meta && meta.timestamps.length > 0) {
        surahUrl = meta.audioUrl;
        surahTimestamps = meta.timestamps;
      }
    }

    const ts = surahTimestamps?.find((t) => t.verseKey === item.verseKey) ?? null;

    if (surahUrl && surahTimestamps && ts) {
      const exactAyahMs = Math.max(1000, ts.timestampTo - ts.timestampFrom);
      const startSec = Math.max(0, ts.timestampFrom / 1000);
      const endSec = ts.timestampTo / 1000;
      const estimatedWaitMs = computeHifzRepeatDurationMs(
        exactAyahMs,
        this.state.playbackRate,
        this.state.hifzEchoTimeMultiplier,
      );

      this.timestamps = surahTimestamps;
      this.hifzCurrentAyahDurationMs = exactAyahMs;
      this.hifzAyahEndSec = endSec;
      this.hifzAyahStartedAtMs = Date.now();

      this.state = {
        ...this.state,
        surahNumber: item.surah,
        ayahNumber: item.ayah,
        pageNumber: item.page,
        activeVerseKey: item.verseKey,
        activeWordPosition: null,
        queueIndex: this.hifzIndex,
        queueLength: this.hifzItems.length,
        hasVerifiedSurahTimestamps: true,
        hifzEchoActive: true,
        hifzEchoPhase: 'reciter',
        hifzEchoTotalMs: estimatedWaitMs,
        hifzEchoRemainingMs: estimatedWaitMs,
      };
      this.emit();

      // Instant zero-reload seek if this Surah is already loaded in HTMLAudioElement!
      if (this.hifzLoadedSurah === item.surah && this.audio?.src && this.audio.readyState >= 1) {
        this.enableIosPlaybackSession();
        this.resumeSeekTargetSec = null;
        this.audio.playbackRate = this.state.playbackRate;
        this.audio.currentTime = startSec;
        try {
          await this.audio.play();
          this.lastTickAt = Date.now();
          this.updateMediaSession();
          return;
        } catch {
          // Fall through to full loadAndPlaySource
        }
      }

      this.hifzLoadedSurah = item.surah;
      await this.loadAndPlaySource(surahUrl, startSec);
      this.updateMediaSession();
      return;
    }

    // Fallback for EveryAyah single-ayah reciters (e.g. Muaiqly, Dosari):
    // Play exact single-ayah MP3 and measure its real duration when it ends!
    this.timestamps = [];
    this.hifzLoadedSurah = null;
    this.hifzAyahEndSec = null;
    this.hifzCurrentAyahDurationMs = 4000;
    this.hifzAyahStartedAtMs = Date.now();

    this.state = {
      ...this.state,
      surahNumber: item.surah,
      ayahNumber: item.ayah,
      pageNumber: item.page,
      activeVerseKey: item.verseKey,
      activeWordPosition: null,
      queueIndex: this.hifzIndex,
      queueLength: this.hifzItems.length,
      hasVerifiedSurahTimestamps: false,
      hifzEchoActive: true,
      hifzEchoPhase: 'reciter',
      hifzEchoTotalMs: 0,
      hifzEchoRemainingMs: 0,
    };
    this.emit();

    const clipUrl = getAyahAudioUrl(this.state.reciter, item.surah, item.ayah);
    await this.loadAndPlaySource(clipUrl, 0);
    this.updateMediaSession();
  }

  private startHifzUserRepeatTurn(reciterAyahMs: number) {
    const token = this.hifzSessionToken;
    this.clearHifzWaitTimer();
    this.pausedForHifzEcho = true;
    this.audio?.pause();

    const currentItem = this.hifzItems[this.hifzIndex];
    const waitMs = computeHifzRepeatDurationMs(
      reciterAyahMs,
      this.state.playbackRate,
      this.state.hifzEchoTimeMultiplier,
    );
    const endsAt = Date.now() + waitMs;

    this.state = {
      ...this.state,
      ...(currentItem
        ? {
            surahNumber: currentItem.surah,
            ayahNumber: currentItem.ayah,
            pageNumber: currentItem.page,
            activeVerseKey: currentItem.verseKey,
            activeWordPosition: null,
          }
        : {}),
      isPlaying: true,
      status: 'playing',
      hifzEchoActive: true,
      hifzEchoPhase: 'user_repeat',
      hifzEchoTotalMs: waitMs,
      hifzEchoRemainingMs: waitMs,
    };
    this.emit();

    this.hifzWaitIntervalId = setInterval(() => {
      if (token !== this.hifzSessionToken) {
        this.clearHifzWaitTimer();
        return;
      }
      const rem = Math.max(0, endsAt - Date.now());
      if (rem <= 0) {
        this.clearHifzWaitTimer();
        void this.advanceAfterHifzUserTurn();
        return;
      }
      this.state = {
        ...this.state,
        hifzEchoRemainingMs: rem,
      };
      this.emit();
    }, 100);
  }

  private async advanceAfterHifzUserTurn() {
    if (!this.state.hifzEchoActive) return;
    this.clearHifzWaitTimer();
    this.pausedForHifzEcho = false;

    if (this.state.hifzEchoCurrentAyahRepeat < this.state.hifzEchoAyahRepeatCount) {
      this.state = {
        ...this.state,
        hifzEchoCurrentAyahRepeat: this.state.hifzEchoCurrentAyahRepeat + 1,
      };
      this.emit();
      await this.playCurrentHifzItem();
      return;
    }

    if (this.hifzIndex + 1 < this.hifzItems.length) {
      this.hifzIndex += 1;
      this.state = {
        ...this.state,
        hifzEchoCurrentAyahRepeat: 1,
      };
      this.emit();
      await this.playCurrentHifzItem();
      return;
    }

    if (this.state.hifzEchoLoopPassage && this.hifzItems.length > 0) {
      this.hifzIndex = 0;
      this.state = {
        ...this.state,
        hifzEchoCurrentAyahRepeat: 1,
      };
      this.emit();
      await this.playCurrentHifzItem();
      return;
    }

    this.state = {
      ...this.state,
      isPlaying: false,
      status: 'paused',
      hifzEchoPhase: 'idle',
      hifzEchoRemainingMs: 0,
      hifzEchoCurrentAyahRepeat: 1,
    };
    this.emit();
    this.updateMediaSession();
  }

  public skipCurrentHifzWait() {
    if (!this.state.hifzEchoActive || this.state.hifzEchoPhase !== 'user_repeat') return;
    void this.advanceAfterHifzUserTurn();
  }

  public async replayCurrentHifzAyah() {
    if (!this.state.hifzEchoActive || this.hifzItems.length === 0) return;
    this.clearHifzWaitTimer();
    await this.playCurrentHifzItem();
  }

  public setHifzEchoOptions(opts: {
    ayahRepeatCount?: number;
    timeMultiplier?: number;
    loopPassage?: boolean;
  }) {
    this.state = {
      ...this.state,
      hifzEchoAyahRepeatCount:
        typeof opts.ayahRepeatCount === 'number'
          ? Math.max(1, Math.min(10, Math.trunc(opts.ayahRepeatCount)))
          : this.state.hifzEchoAyahRepeatCount,
      hifzEchoTimeMultiplier:
        typeof opts.timeMultiplier === 'number'
          ? Math.max(0.75, Math.min(2, opts.timeMultiplier))
          : this.state.hifzEchoTimeMultiplier,
      hifzEchoLoopPassage:
        typeof opts.loopPassage === 'boolean' ? opts.loopPassage : this.state.hifzEchoLoopPassage,
    };
    this.emit();
  }

  public stopHifzEcho() {
    this.clearHifzEchoInternal(true);
    this.audio?.pause();
    this.state = { ...this.state, isPlaying: false, status: 'paused' };
    this.emit();
    this.updateMediaSession();
  }

  /**
   * Step exactly one Ayah forward or backward across the Quran (including Surah boundaries like 1:7 <-> 2:1).
   * Seeks instantaneously when timestamps for the current Surah are already loaded; otherwise loads seamlessly.
   */
  public async stepAyah(direction: 1 | -1): Promise<{ surah: number; ayah: number; page: number }> {
    this.cancelActiveNarration();
    if (this.state.hifzEchoActive && this.hifzItems.length > 0) {
      const nextIdx = Math.max(0, Math.min(this.hifzItems.length - 1, this.hifzIndex + direction));
      this.hifzIndex = nextIdx;
      this.state = { ...this.state, hifzEchoCurrentAyahRepeat: 1 };
      this.emit();
      await this.playCurrentHifzItem();
      const cur = this.hifzItems[this.hifzIndex];
      return { surah: cur.surah, ayah: cur.ayah, page: cur.page };
    }
    const { surahNumber, ayahNumber, isKhatmaMode, playbackMode } = this.state;
    const target = direction === 1 ? getNextAyah(surahNumber, ayahNumber) : getPrevAyah(surahNumber, ayahNumber);
    const wrappedKhatma = direction === 1 && 'wrappedKhatma' in target && target.wrappedKhatma;
    const targetKey = `${target.surah}:${target.ayah}`;

    if (isKhatmaMode) {
      khatmaService.savePosition(target.surah, target.ayah, {
        reciterId: this.state.reciter.id,
        completedKhatmaNow: wrappedKhatma,
      });
    }

    // 1) Instant seek inside currently loaded Surah timestamps (gapless local Mishary / QDC)
    if (
      target.surah === surahNumber &&
      this.timestamps.length > 0 &&
      this.audio?.src &&
      this.queue.length === 0
    ) {
      const ts = this.timestamps.find((t) => t.verseKey === targetKey);
      if (ts) {
        const withinLocalSeg =
          this.localSegmentQueue.length === 0 ||
          (() => {
            const seg = this.localSegmentQueue[this.localSegmentIndex];
            return Boolean(seg && seg.surah === target.surah && target.ayah >= seg.startAyah && target.ayah <= seg.endAyah);
          })();

        if (withinLocalSeg) {
          const targetSec = Math.max(0, ts.timestampFrom / 1000);
          if (this.audio.readyState >= 1) {
            this.audio.currentTime = targetSec;
          } else {
            this.resumeSeekTargetSec = targetSec;
          }
          this.state = {
            ...this.state,
            surahNumber: target.surah,
            ayahNumber: target.ayah,
            pageNumber: target.page,
            activeVerseKey: targetKey,
            activeWordPosition: null,
            currentTimeSec: targetSec,
          };
          this.emit();
          this.updateMediaSession();
          this.persistState(true);
          return { surah: target.surah, ayah: target.ayah, page: target.page };
        }
      }
    }

    // 2) If inside an EveryAyah verse queue and target is in the queue, jump directly to it
    if (this.queue.length > 0) {
      const idx = this.queue.findIndex((q) => q.verseKey === targetKey);
      if (idx >= 0) {
        this.queueIndex = idx;
        await this.playCurrentQueueItem();
        return { surah: target.surah, ayah: target.ayah, page: target.page };
      }
    }

    // 3) If inside a multi-surah local segment queue and target is in another segment of that queue
    if (this.localSegmentQueue.length > 0) {
      const segIdx = this.localSegmentQueue.findIndex(
        (seg) => seg.surah === target.surah && target.ayah >= seg.startAyah && target.ayah <= seg.endAyah,
      );
      if (segIdx >= 0) {
        this.localSegmentIndex = segIdx;
        await this.playCurrentLocalSegment();
        const seg = this.localSegmentQueue[segIdx];
        const ts = seg?.timestamps.find((t) => t.verseKey === targetKey);
        if (ts && this.audio) {
          const sec = Math.max(0, ts.timestampFrom / 1000);
          if (this.audio.readyState >= 1) this.audio.currentTime = sec;
          else this.resumeSeekTargetSec = sec;
          this.state = {
            ...this.state,
            surahNumber: target.surah,
            ayahNumber: target.ayah,
            pageNumber: target.page,
            activeVerseKey: targetKey,
            currentTimeSec: sec,
          };
          this.emit();
        }
        return { surah: target.surah, ayah: target.ayah, page: target.page };
      }
    }

    // 4) Cross-surah or outside current segment: load target cleanly in the appropriate mode
    if (isKhatmaMode) {
      await this.playKhatma(target.surah, target.ayah);
    } else if (playbackMode === 'surah' || playbackMode === 'continuous') {
      await this.playSurah(target.surah, { startAyah: target.ayah, mode: playbackMode });
    } else if (playbackMode === 'page') {
      await this.playPage(target.page, targetKey);
    } else {
      await this.playAyah(target.surah, target.ayah);
    }
    return { surah: target.surah, ayah: target.ayah, page: target.page };
  }

  public async nextAyah() {
    return this.stepAyah(1);
  }

  public async prevAyah() {
    return this.stepAyah(-1);
  }

  public async nextStep() {
    this.cancelActiveNarration();
    if (this.localSegmentQueue.length > 0 && this.localSegmentIndex + 1 < this.localSegmentQueue.length) {
      this.localSegmentIndex += 1;
      await this.playCurrentLocalSegment();
      return;
    }
    if (this.queue.length > 0 && this.queueIndex + 1 < this.queue.length) {
      this.queueIndex += 1;
      await this.playCurrentQueueItem();
      return;
    }
    if (this.state.playbackMode === 'surah' || this.state.playbackMode === 'continuous') {
      const nextSurah = this.state.surahNumber >= TOTAL_SURAHS ? 1 : this.state.surahNumber + 1;
      await this.playSurah(nextSurah, { mode: this.state.playbackMode });
    } else if (this.state.playbackMode === 'page') {
      const nextPage = this.state.pageNumber >= 604 ? 1 : this.state.pageNumber + 1;
      await this.playPage(nextPage);
    }
  }

  public async prevStep() {
    this.cancelActiveNarration();
    if (this.localSegmentQueue.length > 0 && this.localSegmentIndex > 0) {
      this.localSegmentIndex -= 1;
      await this.playCurrentLocalSegment();
      return;
    }
    if (this.queue.length > 0 && this.queueIndex > 0) {
      this.queueIndex -= 1;
      await this.playCurrentQueueItem();
      return;
    }
    if (this.state.playbackMode === 'surah' || this.state.playbackMode === 'continuous') {
      const prevSurah = this.state.surahNumber <= 1 ? TOTAL_SURAHS : this.state.surahNumber - 1;
      await this.playSurah(prevSurah, { mode: this.state.playbackMode });
    } else if (this.state.playbackMode === 'page') {
      const prevPage = this.state.pageNumber <= 1 ? 604 : this.state.pageNumber - 1;
      await this.playPage(prevPage);
    }
  }

  /**
   * Resets audio playback, queues, and persisted position back to the start of Surah Al-Baqarah (2:1, Page 2).
   */
  public resetToBeginning(): void {
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    }
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
    this.queue = [];
    this.queueIndex = 0;
    this.localSegmentQueue = [];
    this.localSegmentIndex = 0;
    this.activeSegmentEndSec = null;
    this.advancingSegment = false;
    this.resumeSeekTargetSec = null;
    this.timestamps = [];

    this.cancelActiveNarration(true);
    this.clearHifzEchoInternal(false);
    this.state = {
      ...this.state,
      playbackMode: 'page',
      isPlaying: false,
      status: 'idle',
      errorMessage: null,
      surahNumber: 2,
      ayahNumber: 1,
      pageNumber: 2,
      activeVerseKey: '2:1',
      activeWordPosition: null,
      currentTimeSec: 0,
      durationSec: 0,
      currentRepeatIteration: 1,
      rangeStartPage: 2,
      rangeEndPage: 7,
      queueIndex: 0,
      queueLength: 0,
      activeWirdLabelAr: null,
      activeListeningContext: null,
      activeWirdHalfHizb: null,
      completedSegmentRounds: 0,
      isKhatmaMode: false,
      isNarratingTafsir: false,
      activeTafsirNarration: null,
      hifzEchoActive: false,
      hifzEchoPhase: 'idle',
      hifzEchoRemainingMs: 0,
      hifzEchoTotalMs: 0,
      hifzEchoAyahRepeatCount: 1,
      hifzEchoCurrentAyahRepeat: 1,
      hifzEchoTimeMultiplier: 1,
      hifzEchoLoopPassage: false,
      hifzEchoRange: null,
    };
    this.emit();
    this.updateMediaSession();
    this.persistState(true);
  }

  /**
   * Smart Sleep Timer (#4): stops playback after N minutes (with 10s smooth volume fade-out)
   * or cleanly at the end of the current Surah/segment.
   */
  public setSleepTimer(mode: 'off' | 'minutes' | 'end_of_surah', minutes = 0): void {
    if (this.sleepIntervalId) {
      clearInterval(this.sleepIntervalId);
      this.sleepIntervalId = null;
    }
    if (this.audio) {
      this.audio.volume = 1;
    }

    if (mode === 'off' || (mode === 'minutes' && minutes <= 0)) {
      this.state = {
        ...this.state,
        sleepTimerMode: 'off',
        sleepTimerEndAt: null,
        sleepTimerRemainingSec: 0,
      };
      this.emit();
      return;
    }

    if (mode === 'end_of_surah') {
      this.state = {
        ...this.state,
        sleepTimerMode: 'end_of_surah',
        sleepTimerEndAt: null,
        sleepTimerRemainingSec: 0,
      };
      this.emit();
      return;
    }

    const endAt = Date.now() + minutes * 60_000;
    this.state = {
      ...this.state,
      sleepTimerMode: 'minutes',
      sleepTimerEndAt: endAt,
      sleepTimerRemainingSec: minutes * 60,
    };
    this.emit();

    this.sleepIntervalId = setInterval(() => {
      const remMs = endAt - Date.now();
      const remSec = Math.max(0, Math.ceil(remMs / 1000));
      if (remSec <= 10 && remSec > 0 && this.audio) {
        this.audio.volume = Math.max(0.05, remSec / 10);
      }
      if (remMs <= 0) {
        if (this.sleepIntervalId) {
          clearInterval(this.sleepIntervalId);
          this.sleepIntervalId = null;
        }
        this.pause();
        if (this.audio) this.audio.volume = 1;
        this.state = {
          ...this.state,
          sleepTimerMode: 'off',
          sleepTimerEndAt: null,
          sleepTimerRemainingSec: 0,
        };
        this.emit();
        return;
      }
      this.state = { ...this.state, sleepTimerRemainingSec: remSec };
      this.emit();
    }, 1000);
  }

  // ---- HTMLAudioElement Event Handlers ----

  private handleLoadedMetadata = () => {
    if (!this.audio) return;
    let appliedSec = this.audio.currentTime || 0;
    if (this.resumeSeekTargetSec !== null && this.resumeSeekTargetSec > 0) {
      const safeTarget = Math.min(this.resumeSeekTargetSec, Math.max(0, (this.audio.duration || 0) - 0.5));
      this.audio.currentTime = safeTarget;
      appliedSec = safeTarget;
      this.resumeSeekTargetSec = null;
    }
    this.state = {
      ...this.state,
      currentTimeSec: appliedSec,
      durationSec: Number.isFinite(this.audio.duration) ? this.audio.duration : 0,
    };
    this.emit();
  };

  private handleTimeUpdate = () => {
    if (!this.audio) return;
    // Never overwrite the active ayah or saved Khatma position while waiting for an initial seek target to apply!
    if (this.resumeSeekTargetSec !== null || this.audio.seeking) return;
    const now = Date.now();
    let deltaListen = 0;
    if (this.state.isPlaying && this.lastTickAt > 0) {
      const dt = (now - this.lastTickAt) / 1000;
      if (dt > 0 && dt < 5) deltaListen = dt;
    }
    this.lastTickAt = now;

    const currentSec = this.audio.currentTime || 0;
    const currentMs = currentSec * 1000;

    // Hifz Echo / Shadowing exact end-of-ayah trigger -> pause immediately for the exact same duration!
    if (
      this.state.hifzEchoActive &&
      this.state.hifzEchoPhase === 'reciter' &&
      this.hifzAyahEndSec !== null &&
      !this.hifzFinishingAyah &&
      currentSec >= this.hifzAyahEndSec - 0.06
    ) {
      this.hifzFinishingAyah = true;
      this.startHifzUserRepeatTurn(this.hifzCurrentAyahDurationMs);
      return;
    }

    // Exact end-of-segment check when playing local Mishary surah slice (Ayah / Page / Half-Hizb / Juz)
    if (
      this.activeSegmentEndSec !== null &&
      !this.advancingSegment &&
      currentSec >= this.activeSegmentEndSec - 0.08
    ) {
      this.advancingSegment = true;
      void this.handleLocalSegmentComplete();
      return;
    }

    let activeVerseKey = this.state.activeVerseKey;
    let activeWordPosition = this.state.activeWordPosition;
    let ayahNumber = this.state.ayahNumber;
    let pageNumber = this.state.pageNumber;
    const prevVerseKey = this.state.activeVerseKey;
    const prevSurah = this.state.surahNumber;
    const prevAyah = this.state.ayahNumber;

    if (this.timestamps.length > 0 && !this.state.hifzEchoActive) {
      const match = this.timestamps.find((t) => currentMs >= t.timestampFrom && currentMs <= t.timestampTo);
      if (match) {
        activeVerseKey = match.verseKey;
        const [sStr, aStr] = match.verseKey.split(':');
        ayahNumber = Number(aStr);
        pageNumber = getPageForAyah(Number(sStr), ayahNumber);

        const seg = match.segments.find((s) => s.length >= 3 && currentMs >= s[1] && currentMs <= s[2]);
        activeWordPosition = seg ? seg[0] : null;

        // Auto-narrate Tafsir & authentic story at the exact boundary between verses!
        if (
          this.state.tafsirNarrationEnabled &&
          this.state.isPlaying &&
          !this.state.isNarratingTafsir &&
          !this.pausedForNarration &&
          prevVerseKey &&
          prevVerseKey !== match.verseKey &&
          prevVerseKey !== this.lastNarratedVerseKey &&
          Number(sStr) === prevSurah &&
          ayahNumber === prevAyah + 1
        ) {
          this.lastNarratedVerseKey = prevVerseKey;
          const acc = this.accumulateVerseForNarration(prevSurah, prevAyah);
          if (acc.ready) {
            const resumeAtSec = Math.max(0, match.timestampFrom / 1000);
            void this.runTafsirNarration(acc.surah, acc.fromAyah, acc.toAyah, async () => {
              if (this.audio && this.audio.src) {
                this.audio.currentTime = resumeAtSec;
                await this.audio.play().catch(() => {});
              }
            });
          }
        }
      }
    }

    if (deltaListen > 0) {
      // If playback crossed into a new Mushaf page, flush the previous page's real seconds first
      if (this.unflushedListenSec >= 3 && pageNumber !== this.unflushedPage) {
        void this.flushRealListeningLog(3);
      }
      this.unflushedPage = pageNumber;
      this.unflushedSurah = this.state.surahNumber;
      this.unflushedListenSec += deltaListen;

      // Auto-persist every 15 seconds of real listening so minutes survive refresh/close
      if (this.unflushedListenSec >= 15) {
        void this.flushRealListeningLog(15);
      }
    }

    this.state = {
      ...this.state,
      currentTimeSec: currentSec,
      durationSec: Number.isFinite(this.audio.duration) ? this.audio.duration : this.state.durationSec,
      activeVerseKey,
      activeWordPosition,
      ayahNumber,
      pageNumber,
      listeningSecondsThisSession: this.state.listeningSecondsThisSession + deltaListen,
      unflushedListenSec: this.unflushedListenSec,
    };
    if (this.state.isKhatmaMode && (ayahNumber !== prevAyah || this.state.surahNumber !== prevSurah)) {
      khatmaService.savePosition(this.state.surahNumber, ayahNumber, {
        reciterId: this.state.reciter.id,
      });
    }
    this.emit();
    this.persistState(false);
  };

  private async handleLocalSegmentComplete() {
    void this.flushRealListeningLog(3);
    const continueSegment = async () => {
      const { repeatCount, currentRepeatIteration, completedSegmentRounds } = this.state;
      if (this.localSegmentIndex + 1 < this.localSegmentQueue.length) {
        this.localSegmentIndex += 1;
        await this.playCurrentLocalSegment();
        return;
      }
      const nextCompleted = completedSegmentRounds + 1;
      if (repeatCount === 0 || currentRepeatIteration < repeatCount) {
        this.localSegmentIndex = 0;
        this.state = {
          ...this.state,
          currentRepeatIteration: currentRepeatIteration + 1,
          completedSegmentRounds: nextCompleted,
        };
        this.emit();
        await this.playCurrentLocalSegment();
        return;
      }
      this.audio?.pause();
      this.state = {
        ...this.state,
        isPlaying: false,
        status: 'paused',
        currentRepeatIteration: 1,
        completedSegmentRounds: nextCompleted,
      };
      this.emit();
      this.updateMediaSession();
      this.persistState(true);
    };

    if (
      this.state.tafsirNarrationEnabled &&
      !this.state.isNarratingTafsir &&
      this.state.activeVerseKey &&
      this.state.activeVerseKey !== this.lastNarratedVerseKey
    ) {
      this.lastNarratedVerseKey = this.state.activeVerseKey;
      const pending = this.pendingNarrationRange;
      const fromAyah =
        pending && pending.surah === this.state.surahNumber ? pending.fromAyah : this.state.ayahNumber;
      const toAyah = this.state.ayahNumber;
      this.pendingNarrationRange = null;
      await this.runTafsirNarration(this.state.surahNumber, fromAyah, toAyah, continueSegment);
      return;
    }

    await continueSegment();
  }

  private handleEnded = async () => {
    void this.flushRealListeningLog(3);
    if (this.state.sleepTimerMode === 'end_of_surah') {
      this.audio?.pause();
      this.state = {
        ...this.state,
        isPlaying: false,
        status: 'paused',
        sleepTimerMode: 'off',
        sleepTimerEndAt: null,
        sleepTimerRemainingSec: 0,
      };
      this.emit();
      this.updateMediaSession();
      this.persistState(true);
      return;
    }

    if (this.state.hifzEchoActive && this.state.hifzEchoPhase === 'reciter') {
      if (!this.hifzFinishingAyah) {
        this.hifzFinishingAyah = true;
        const measuredMs =
          this.hifzAyahEndSec !== null
            ? this.hifzCurrentAyahDurationMs
            : this.audio && Number.isFinite(this.audio.duration) && this.audio.duration > 0.5
              ? this.audio.duration * 1000
              : Math.max(1500, Date.now() - this.hifzAyahStartedAtMs);
        this.startHifzUserRepeatTurn(measuredMs);
      }
      return;
    }

    if (this.localSegmentQueue.length > 0) {
      if (!this.advancingSegment) {
        this.advancingSegment = true;
        await this.handleLocalSegmentComplete();
      }
      return;
    }

    const { playbackMode, repeatCount, currentRepeatIteration } = this.state;

    if (this.queue.length > 0) {
      const finishedItem = this.queue[this.queueIndex];
      const continueQueue = async () => {
        if (this.queueIndex + 1 < this.queue.length) {
          this.queueIndex += 1;
          await this.playCurrentQueueItem();
          return;
        }
        if (this.state.isKhatmaMode) {
          const wrappedKhatma = this.state.surahNumber >= TOTAL_SURAHS;
          const nextSurah = wrappedKhatma ? 1 : this.state.surahNumber + 1;
          khatmaService.savePosition(nextSurah, 1, {
            reciterId: this.state.reciter.id,
            completedKhatmaNow: wrappedKhatma,
          });
          await this.playKhatma(nextSurah, 1);
          return;
        }
        const nextCompleted = this.state.completedSegmentRounds + 1;
        if (repeatCount === 0 || currentRepeatIteration < repeatCount) {
          this.queueIndex = 0;
          this.state = {
            ...this.state,
            currentRepeatIteration: currentRepeatIteration + 1,
            completedSegmentRounds: nextCompleted,
          };
          this.emit();
          await this.playCurrentQueueItem();
          return;
        }
        this.state = {
          ...this.state,
          isPlaying: false,
          status: 'paused',
          currentRepeatIteration: 1,
          completedSegmentRounds: nextCompleted,
        };
        this.emit();
        this.updateMediaSession();
        this.persistState(true);
      };

      if (this.state.tafsirNarrationEnabled && finishedItem) {
        const isLastInQueue = this.queueIndex + 1 >= this.queue.length;
        const acc = this.accumulateVerseForNarration(finishedItem.surah, finishedItem.ayah);
        if (acc.ready || isLastInQueue) {
          this.pendingNarrationRange = null;
          await this.runTafsirNarration(acc.surah, acc.fromAyah, acc.toAyah, continueQueue);
          return;
        }
      }

      await continueQueue();
      return;
    }

    if (playbackMode === 'continuous') {
      const wrappedKhatma = this.state.surahNumber >= TOTAL_SURAHS;
      const nextSurah = wrappedKhatma ? 1 : this.state.surahNumber + 1;
      if (this.state.isKhatmaMode) {
        khatmaService.savePosition(nextSurah, 1, {
          reciterId: this.state.reciter.id,
          completedKhatmaNow: wrappedKhatma,
        });
        await this.playKhatma(nextSurah, 1);
      } else {
        await this.playSurah(nextSurah, { mode: 'continuous' });
      }
      return;
    }

    if (playbackMode === 'surah') {
      if (repeatCount === 0 || currentRepeatIteration < repeatCount) {
        this.state = { ...this.state, currentRepeatIteration: currentRepeatIteration + 1 };
        this.seekTo(0);
        await this.resume();
        return;
      }
    }

    this.state = { ...this.state, isPlaying: false, status: 'paused', currentRepeatIteration: 1 };
    this.emit();
    this.updateMediaSession();
    this.persistState(true);
  };

  private handlePlaying = () => {
    this.lastTickAt = Date.now();
    this.state = { ...this.state, isPlaying: true, status: 'playing', errorMessage: null };
    this.emit();
    this.updateMediaSession();
  };

  private handlePause = () => {
    if (this.pausedForNarration || this.pausedForHifzEcho) return;
    this.state = { ...this.state, isPlaying: false, status: 'paused' };
    if (this.state.isKhatmaMode) {
      khatmaService.savePosition(this.state.surahNumber, this.state.ayahNumber, {
        reciterId: this.state.reciter.id,
      });
    }
    this.emit();
    this.updateMediaSession();
    this.persistState(true);
    void this.flushRealListeningLog(3);
  };

  private handleWaiting = () => {
    this.state = { ...this.state, status: navigator.onLine ? 'loading' : 'offline' };
    this.emit();
  };

  private handleError = async () => {
    if (!navigator.onLine) {
      this.state = {
        ...this.state,
        isPlaying: false,
        status: 'offline',
        errorMessage: 'انقطع الاتصال بالإنترنت. المقاطع المحفوظة محلياً فقط تعمل دون شبكة.',
      };
      this.emit();
      return;
    }

    if (
      !this.triedFallbackUrl &&
      (this.state.playbackMode === 'surah' || this.state.playbackMode === 'continuous')
    ) {
      this.triedFallbackUrl = true;
      const fallbackUrl = getFallbackSurahAudioUrl(this.state.reciter, this.state.surahNumber);
      this.state = {
        ...this.state,
        status: 'reconnecting',
        errorMessage: 'جارٍ التحويل للخادم الصوتي البديل...',
      };
      this.emit();
      await this.loadAndPlaySource(fallbackUrl, this.state.currentTimeSec);
      return;
    }

    this.state = {
      ...this.state,
      isPlaying: false,
      status: 'error',
      errorMessage: 'تعذر تحميل المقطع الصوتي حالياً. جرّب إعادة المحاولة.',
    };
    this.emit();
  };

  private handleOffline = () => {
    this.state = {
      ...this.state,
      status: this.state.isFromOfflineCache ? this.state.status : 'offline',
      errorMessage: this.state.isFromOfflineCache
        ? null
        : 'أنت غير متصل حالياً — المكتبة المحلية تعمل دون إنترنت.',
    };
    this.emit();
  };

  private handleOnline = () => {
    if (this.state.status === 'offline' || this.state.status === 'reconnecting') {
      this.state = { ...this.state, status: 'reconnecting', errorMessage: 'عادت الشبكة — جارٍ استكمال التلاوة...' };
      this.emit();
      void this.resume();
    }
  };

  private handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      this.handleBeforeUnload();
    }
  };

  private handleBeforeUnload = () => {
    void this.flushRealListeningLog(3);
    if (this.state.isKhatmaMode) {
      khatmaService.savePosition(this.state.surahNumber, this.state.ayahNumber, {
        reciterId: this.state.reciter.id,
      });
    }
    this.persistState(true);
  };
}

export const audioEngine = new SmartQuranAudioEngine();
