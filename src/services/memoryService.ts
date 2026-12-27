import { getKV, setKV } from '../db/wirdiDb';
import { getPageStructuralMeta, getSurahInfo, TOTAL_PAGES } from '../data/quranMeta';
import { DEFAULT_RECITER_ID } from '../data/reciters';

export interface WirdiMemoryState {
  version: 1;
  lastPage: number;
  lastSurah: number;
  lastAyah: number;
  lastVerseKey: string;
  lastAudioTimeSec: number;
  lastReciterId: string;
  lastTab: 'home' | 'mushaf' | 'schedule' | 'review' | 'more';
  updatedAt: number;
}

const LS_MEMORY_KEY = 'wirdi_memory_v1';
const LS_PLAN_MIRROR_KEY = 'wirdi_plan_mirror_v2';

export const DEFAULT_MEMORY: WirdiMemoryState = {
  version: 1,
  lastPage: 2,
  lastSurah: 2,
  lastAyah: 1,
  lastVerseKey: '2:1',
  lastAudioTimeSec: 0,
  lastReciterId: DEFAULT_RECITER_ID,
  lastTab: 'home',
  updatedAt: 0,
};

/**
 * Reads saved position SYNCHRONOUSLY on frame 0 from localStorage so mobile Safari/Chrome
 * immediately opens on the exact page/surah/ayah the user reached without flashing Page 1.
 */
export function readMemorySync(): WirdiMemoryState {
  if (typeof window === 'undefined') return DEFAULT_MEMORY;
  try {
    const raw = window.localStorage.getItem(LS_MEMORY_KEY);
    if (!raw) return DEFAULT_MEMORY;
    const parsed = JSON.parse(raw) as Partial<WirdiMemoryState>;
    const page =
      typeof parsed.lastPage === 'number' && parsed.lastPage >= 1 && parsed.lastPage <= TOTAL_PAGES
        ? Math.trunc(parsed.lastPage)
        : 2;
    return {
      ...DEFAULT_MEMORY,
      ...parsed,
      lastPage: page,
    };
  } catch {
    return DEFAULT_MEMORY;
  }
}

/**
 * Saves where the user reached BOTH synchronously in localStorage (survives instant phone tab close)
 * AND durably in IndexedDB (Dexie).
 */
export function saveMemoryPatch(patch: Partial<Omit<WirdiMemoryState, 'version' | 'updatedAt'>>): WirdiMemoryState {
  const current = readMemorySync();
  let nextSurah = patch.lastSurah ?? current.lastSurah;
  let nextAyah = patch.lastAyah ?? current.lastAyah;
  const nextPage =
    typeof patch.lastPage === 'number'
      ? Math.max(1, Math.min(TOTAL_PAGES, Math.trunc(patch.lastPage)))
      : current.lastPage;

  // If page changed without explicit surah/ayah, derive accurate surah/ayah from Madani Mushaf metadata
  if (patch.lastPage !== undefined && patch.lastSurah === undefined) {
    const meta = getPageStructuralMeta(nextPage);
    nextSurah = meta.firstSurah;
    nextAyah = meta.firstAyah;
  }

  const next: WirdiMemoryState = {
    ...current,
    ...patch,
    version: 1,
    lastPage: nextPage,
    lastSurah: nextSurah,
    lastAyah: nextAyah,
    lastVerseKey: patch.lastVerseKey ?? `${nextSurah}:${nextAyah}`,
    updatedAt: Date.now(),
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LS_MEMORY_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors in private browsing
    }
  }

  // Also persist durably to IndexedDB
  void setKV('wirdiMemory', next).catch(() => {});
  return next;
}

/**
 * Hydrates from IndexedDB if newer than localStorage (e.g. after JSON backup import).
 */
export async function hydrateMemoryFromDb(): Promise<WirdiMemoryState> {
  const local = readMemorySync();
  try {
    const dbMem = await getKV<WirdiMemoryState>('wirdiMemory');
    if (dbMem && (dbMem.updatedAt || 0) > (local.updatedAt || 0)) {
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(LS_MEMORY_KEY, JSON.stringify(dbMem));
        } catch {}
      }
      return dbMem;
    }
  } catch {
    // Keep local
  }
  return local;
}

export function formatMemorySummaryAr(mem: WirdiMemoryState): string {
  const surah = getSurahInfo(mem.lastSurah);
  return `صفحة ${mem.lastPage} • سورة ${surah.nameAr} (آية ${mem.lastAyah})`;
}

export function savePlanMirrorSync<T>(plan: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_PLAN_MIRROR_KEY, JSON.stringify(plan));
  } catch {}
}

export function readPlanMirrorSync<T>(): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LS_PLAN_MIRROR_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}
