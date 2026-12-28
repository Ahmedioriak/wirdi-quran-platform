import { findJuz, type AyahNo, type Surah } from 'quran-meta/hafs';
import { getKV, setKV } from '../db/wirdiDb';
import { ALL_SURAHS, getPageForAyah, getSurahInfo, TOTAL_SURAHS } from '../data/quranMeta';
import { DEFAULT_RECITER_ID } from '../data/reciters';

export const TOTAL_QURAN_AYAHS = ALL_SURAHS.reduce((sum, s) => sum + s.ayahCount, 0); // 6,236

const LS_KHATMA_KEY = 'yusr_full_khatma_v1';
const KV_KHATMA_KEY = 'fullKhatmaState';

// Cumulative ayah offsets before each surah (1-indexed: SURAH_OFFSET[1] = 0, SURAH_OFFSET[2] = 7, ...)
const SURAH_OFFSET: number[] = [0];
{
  let acc = 0;
  for (const s of ALL_SURAHS) {
    SURAH_OFFSET[s.number] = acc;
    acc += s.ayahCount;
  }
}

export interface FullKhatmaState {
  surahNumber: number; // 1..114
  ayahNumber: number; // 1..surah.ayahCount
  pageNumber: number; // 1..604
  juzNumber: number; // 1..30
  globalAyahIndex: number; // 1..6236
  khatmaNumber: number; // 1, 2, ...
  completedKhatmas: number; // 0, 1, ...
  reciterId: string;
  startedAt: number;
  updatedAt: number;
}

export function clampSurahAyah(surahNumber: number, ayahNumber: number): { surah: number; ayah: number } {
  const s = getSurahInfo(surahNumber);
  const a = Math.max(1, Math.min(s.ayahCount, Math.trunc(ayahNumber || 1)));
  return { surah: s.number, ayah: a };
}

export function getGlobalAyahIndex(surahNumber: number, ayahNumber: number): number {
  const { surah, ayah } = clampSurahAyah(surahNumber, ayahNumber);
  return (SURAH_OFFSET[surah] ?? 0) + ayah;
}

export function getJuzForAyah(surahNumber: number, ayahNumber: number): number {
  const { surah, ayah } = clampSurahAyah(surahNumber, ayahNumber);
  return findJuz(surah as Surah, ayah as AyahNo);
}

export function getNextAyah(
  surahNumber: number,
  ayahNumber: number,
): { surah: number; ayah: number; page: number; juz: number; wrappedKhatma: boolean } {
  const { surah, ayah } = clampSurahAyah(surahNumber, ayahNumber);
  const info = getSurahInfo(surah);
  if (ayah < info.ayahCount) {
    const nextA = ayah + 1;
    return {
      surah,
      ayah: nextA,
      page: getPageForAyah(surah, nextA),
      juz: getJuzForAyah(surah, nextA),
      wrappedKhatma: false,
    };
  }
  if (surah < TOTAL_SURAHS) {
    const nextS = surah + 1;
    return {
      surah: nextS,
      ayah: 1,
      page: getPageForAyah(nextS, 1),
      juz: getJuzForAyah(nextS, 1),
      wrappedKhatma: false,
    };
  }
  return {
    surah: 1,
    ayah: 1,
    page: 1,
    juz: 1,
    wrappedKhatma: true,
  };
}

export function getPrevAyah(
  surahNumber: number,
  ayahNumber: number,
): { surah: number; ayah: number; page: number; juz: number; atStart: boolean } {
  const { surah, ayah } = clampSurahAyah(surahNumber, ayahNumber);
  if (ayah > 1) {
    const prevA = ayah - 1;
    return {
      surah,
      ayah: prevA,
      page: getPageForAyah(surah, prevA),
      juz: getJuzForAyah(surah, prevA),
      atStart: false,
    };
  }
  if (surah > 1) {
    const prevS = getSurahInfo(surah - 1);
    return {
      surah: prevS.number,
      ayah: prevS.ayahCount,
      page: getPageForAyah(prevS.number, prevS.ayahCount),
      juz: getJuzForAyah(prevS.number, prevS.ayahCount),
      atStart: false,
    };
  }
  return {
    surah: 1,
    ayah: 1,
    page: 1,
    juz: 1,
    atStart: true,
  };
}

export function getKhatmaProgressPercent(surahNumber: number, ayahNumber: number): number {
  const idx = getGlobalAyahIndex(surahNumber, ayahNumber);
  // Start at 0% on 1:1 before advancing, 100% on 114:6
  if (idx <= 1) return 0;
  return Math.min(100, Math.round((idx / TOTAL_QURAN_AYAHS) * 1000) / 10);
}

export function createDefaultFullKhatmaState(now = Date.now()): FullKhatmaState {
  return {
    surahNumber: 1,
    ayahNumber: 1,
    pageNumber: 1,
    juzNumber: 1,
    globalAyahIndex: 1,
    khatmaNumber: 1,
    completedKhatmas: 0,
    reciterId: DEFAULT_RECITER_ID,
    startedAt: now,
    updatedAt: 0,
  };
}

function normalizeKhatmaState(raw: Partial<FullKhatmaState> | null | undefined): FullKhatmaState {
  const base = createDefaultFullKhatmaState();
  if (!raw || typeof raw !== 'object') return base;
  const { surah, ayah } = clampSurahAyah(raw.surahNumber ?? 1, raw.ayahNumber ?? 1);
  return {
    surahNumber: surah,
    ayahNumber: ayah,
    pageNumber: getPageForAyah(surah, ayah),
    juzNumber: getJuzForAyah(surah, ayah),
    globalAyahIndex: getGlobalAyahIndex(surah, ayah),
    khatmaNumber: Math.max(1, Math.trunc(raw.khatmaNumber ?? 1)),
    completedKhatmas: Math.max(0, Math.trunc(raw.completedKhatmas ?? 0)),
    reciterId: typeof raw.reciterId === 'string' && raw.reciterId ? raw.reciterId : DEFAULT_RECITER_ID,
    startedAt: typeof raw.startedAt === 'number' && raw.startedAt > 0 ? raw.startedAt : base.startedAt,
    updatedAt: typeof raw.updatedAt === 'number' && raw.updatedAt >= 0 ? raw.updatedAt : 0,
  };
}

function readSync(): FullKhatmaState {
  if (typeof window === 'undefined') return createDefaultFullKhatmaState();
  try {
    const raw = window.localStorage.getItem(LS_KHATMA_KEY);
    if (!raw) return createDefaultFullKhatmaState();
    return normalizeKhatmaState(JSON.parse(raw) as Partial<FullKhatmaState>);
  } catch {
    return createDefaultFullKhatmaState();
  }
}

function writeSync(state: FullKhatmaState) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_KHATMA_KEY, JSON.stringify(state));
  } catch {
    // Safe ignore in private browsing
  }
}

type Listener = (state: FullKhatmaState) => void;

class FullKhatmaService {
  private state: FullKhatmaState = readSync();
  private listeners = new Set<Listener>();

  public getState(): FullKhatmaState {
    return { ...this.state };
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    const copy = { ...this.state };
    for (const l of this.listeners) l(copy);
  }

  public async hydrateFromDb(): Promise<FullKhatmaState> {
    const localBefore = readSync();
    if (localBefore.updatedAt > this.state.updatedAt) {
      this.state = localBefore;
    }
    try {
      const fromDb = await getKV<Partial<FullKhatmaState>>(KV_KHATMA_KEY);
      if (fromDb) {
        const normalizedDb = normalizeKhatmaState(fromDb);
        // Only apply DB state if it is strictly newer than our live in-memory/localStorage state
        if (normalizedDb.updatedAt > this.state.updatedAt) {
          this.state = normalizedDb;
          writeSync(this.state);
          this.emit();
          return this.getState();
        }
      }
    } catch {
      // Fallback to localStorage
    }
    // Keep localStorage mirrored if memory is newer than DB
    writeSync(this.state);
    this.emit();
    return this.getState();
  }

  public savePosition(
    surahNumber: number,
    ayahNumber: number,
    options?: { reciterId?: string; completedKhatmaNow?: boolean },
  ): FullKhatmaState {
    const { surah, ayah } = clampSurahAyah(surahNumber, ayahNumber);
    const now = Date.now();
    const completedKhatmas = options?.completedKhatmaNow
      ? this.state.completedKhatmas + 1
      : this.state.completedKhatmas;
    const khatmaNumber = options?.completedKhatmaNow
      ? this.state.khatmaNumber + 1
      : this.state.khatmaNumber;

    this.state = {
      ...this.state,
      surahNumber: surah,
      ayahNumber: ayah,
      pageNumber: getPageForAyah(surah, ayah),
      juzNumber: getJuzForAyah(surah, ayah),
      globalAyahIndex: getGlobalAyahIndex(surah, ayah),
      khatmaNumber,
      completedKhatmas,
      reciterId: options?.reciterId ?? this.state.reciterId,
      updatedAt: now,
    };
    writeSync(this.state);
    if (typeof indexedDB !== 'undefined') {
      void setKV(KV_KHATMA_KEY, this.state).catch(() => {});
    }
    this.emit();
    return this.getState();
  }

  public stepNextAyah(): { state: FullKhatmaState; wrappedKhatma: boolean } {
    const next = getNextAyah(this.state.surahNumber, this.state.ayahNumber);
    const state = this.savePosition(next.surah, next.ayah, { completedKhatmaNow: next.wrappedKhatma });
    return { state, wrappedKhatma: next.wrappedKhatma };
  }

  public stepPrevAyah(): { state: FullKhatmaState; atStart: boolean } {
    const prev = getPrevAyah(this.state.surahNumber, this.state.ayahNumber);
    const state = this.savePosition(prev.surah, prev.ayah);
    return { state, atStart: prev.atStart };
  }

  public startNewKhatma(incrementCompleted = false): FullKhatmaState {
    const now = Date.now();
    const completedKhatmas = incrementCompleted
      ? this.state.completedKhatmas + 1
      : this.state.completedKhatmas;
    const khatmaNumber = incrementCompleted
      ? this.state.khatmaNumber + 1
      : this.state.khatmaNumber;

    this.state = {
      surahNumber: 1,
      ayahNumber: 1,
      pageNumber: 1,
      juzNumber: 1,
      globalAyahIndex: 1,
      khatmaNumber,
      completedKhatmas,
      reciterId: this.state.reciterId,
      startedAt: now,
      updatedAt: now,
    };
    writeSync(this.state);
    if (typeof indexedDB !== 'undefined') {
      void setKV(KV_KHATMA_KEY, this.state).catch(() => {});
    }
    this.emit();
    return this.getState();
  }
}

export const khatmaService = new FullKhatmaService();
