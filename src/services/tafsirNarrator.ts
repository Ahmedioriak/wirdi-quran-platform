/**
 * Arabic Tafsir & Story Narrator powered by **Google TTS** (`/api/tts` returning real MP3 audio)
 * with 3-layer permanent offline storage:
 *  1) Local disk library (`/audio/tafsir-google-tts/SSS/AAA.mp3` when downloaded on host via `npm run download:tafsir-tts`)
 *  2) Permanent Browser Cache Storage (`yusr-tts-audio-v1` — persists across reloads & works 100% offline on phone & PC!)
 *  3) Live Google TTS endpoint (`/api/tts`) that automatically caches every played MP3 into `yusr-tts-audio-v1`!
 */

import { getSpokenTafsirForRange } from './tafsirService';

export type TtsProviderUsed =
  | 'ms-neural-tts'
  | 'google-cloud-tts'
  | 'local-disk'
  | 'offline-cache'
  | 'google-tts'
  | 'device-tts'
  | 'visual';

export interface GoogleTtsVoiceOption {
  id: string;
  labelAr: string;
  tier: 'ms_neural' | 'cloud_hd' | 'cloud_wavenet' | 'free';
  gender: 'male' | 'female';
  hintAr: string;
}

export const DEFAULT_NARRATOR_VOICE_ID = 'ar-KW-FahedNeural';

export const GOOGLE_TTS_VOICES: readonly GoogleTtsVoiceOption[] = [
  {
    id: 'ar-KW-FahedNeural',
    labelAr: 'فهد — كويتي واضح (رجالي — الافتراضي)',
    tier: 'ms_neural',
    gender: 'male',
    hintAr: 'إيقاع متوازن ونطق عربي فصيح وواضح — يعمل مجاناً بلا مفتاح',
  },
  {
    id: 'ar-SA-HamedNeural',
    labelAr: 'حامد — سعودي فصيح فخم (رجالي)',
    tier: 'ms_neural',
    gender: 'male',
    hintAr: 'نبرة وقورة وواضحة جداً للشرح القرآني والقصص — مجاني بلا مفتاح',
  },
  {
    id: 'ar-AE-HamdanNeural',
    labelAr: 'حمدان — خليجي هادئ (رجالي)',
    tier: 'ms_neural',
    gender: 'male',
    hintAr: 'هادئ ودافئ للاستماع الطويل أثناء القيادة والعمل — مجاني بلا مفتاح',
  },
  {
    id: 'ar-EG-ShakirNeural',
    labelAr: 'شاكر — إذاعي فصيح (رجالي)',
    tier: 'ms_neural',
    gender: 'male',
    hintAr: 'أسلوب إذاعي وثائقي مميز في سرد القصص — مجاني بلا مفتاح',
  },
  {
    id: 'ar-SA-ZariyahNeural',
    labelAr: 'زارية — سعودي فصيح (نسائي)',
    tier: 'ms_neural',
    gender: 'female',
    hintAr: 'صوت نسائي فصيح وواضح جداً — مجاني بلا مفتاح',
  },
  {
    id: 'google-free',
    labelAr: 'صوت قوقل العربي المجاني (Google TTS)',
    tier: 'free',
    gender: 'female',
    hintAr: 'يعمل مباشرة مجاناً مع الحفظ المحلي على الجهاز',
  },
  {
    id: 'ar-XA-Chirp3-HD-Charon',
    labelAr: 'Google Chirp 3 HD — شارون (يتطلب مفتاح Cloud)',
    tier: 'cloud_hd',
    gender: 'male',
    hintAr: 'صوت Google Cloud الطبيعي — يتطلب مفتاح Google Cloud TTS',
  },
  {
    id: 'ar-XA-Wavenet-B',
    labelAr: 'Google WaveNet B — رجالي (يتطلب مفتاح Cloud)',
    tier: 'cloud_wavenet',
    gender: 'male',
    hintAr: 'مجاني حتى مليون حرف/شهر بمفتاح Google Cloud TTS',
  },
] as const;

const LS_VOICE_KEY = 'yusr_tts_voice_v2';
const LS_CLOUD_KEY = 'yusr_google_tts_api_key_v1';

export function getSavedGoogleTtsVoice(): string {
  if (typeof window === 'undefined') return DEFAULT_NARRATOR_VOICE_ID;
  try {
    const raw = window.localStorage.getItem(LS_VOICE_KEY);
    if (raw && GOOGLE_TTS_VOICES.some((v) => v.id === raw)) return raw;
  } catch {
    // ignore
  }
  return DEFAULT_NARRATOR_VOICE_ID;
}

export function saveGoogleTtsVoice(voiceId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_VOICE_KEY, voiceId);
  } catch {
    // ignore
  }
}

export function getSavedGoogleCloudTtsKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(LS_CLOUD_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function saveGoogleCloudTtsKey(apiKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = apiKey.trim();
    if (clean) window.localStorage.setItem(LS_CLOUD_KEY, clean);
    else window.localStorage.removeItem(LS_CLOUD_KEY);
  } catch {
    // ignore
  }
}

export async function checkServerGoogleCloudTtsStatus(): Promise<{ googleCloudConfigured: boolean }> {
  try {
    const res = await fetch('/api/tts?status=1', { cache: 'no-cache' });
    if (!res.ok) return { googleCloudConfigured: false };
    const json = (await res.json()) as { googleCloudConfigured?: boolean };
    return { googleCloudConfigured: Boolean(json.googleCloudConfigured) };
  } catch {
    return { googleCloudConfigured: false };
  }
}

export const OFFLINE_TTS_CACHE_NAME = 'yusr-tts-audio-v1';

export interface OfflineTafsirCacheStats {
  browserCachedClips: number;
  diskDownloadedAyahs: number;
}

export interface BulkDownloadProgress {
  completedAyahs: number;
  totalAyahs: number;
  cachedClips: number;
  failedAyahs: number;
}

interface DiskTafsirManifest {
  ayahKeys?: string[];
  totalFiles?: number;
  updatedAt?: string;
}

let diskManifestPromise: Promise<Set<string>> | null = null;
let diskManifestSet: Set<string> | null = null;

export async function probeDiskTafsirTtsManifest(forceRefresh = false): Promise<Set<string>> {
  if (!forceRefresh && diskManifestSet) return diskManifestSet;
  if (!forceRefresh && diskManifestPromise) return diskManifestPromise;
  if (typeof window === 'undefined') return new Set();

  diskManifestPromise = (async () => {
    try {
      const res = await fetch('/audio/tafsir-fahed-kw/manifest.json', { cache: 'no-cache' });
      if (!res.ok) {
        diskManifestSet = new Set();
        return diskManifestSet;
      }
      const json = (await res.json()) as DiskTafsirManifest;
      diskManifestSet = new Set(Array.isArray(json.ayahKeys) ? json.ayahKeys : []);
      return diskManifestSet;
    } catch {
      diskManifestSet = new Set();
      return diskManifestSet;
    }
  })();
  return diskManifestPromise;
}

export function getDiskTafsirMp3Url(surah: number, ayah: number): string {
  return `/audio/tafsir-fahed-kw/${String(surah).padStart(3, '0')}/${String(ayah).padStart(3, '0')}.mp3`;
}

export function supportsArabicTts(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function buildGoogleTtsUrl(chunk: string, lang = 'ar', voiceId?: string): string {
  const v = voiceId || getSavedGoogleTtsVoice();
  const maxChars = v.endsWith('Neural') ? 520 : 195;
  return `/api/tts?lang=${encodeURIComponent(lang)}&voice=${encodeURIComponent(v)}&q=${encodeURIComponent(chunk.slice(0, maxChars))}`;
}

export function splitArabicIntoSpeechChunks(text: string, maxChunkLen = 170): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkLen) return [normalized];

  const sentences = normalized
    .split(/(?<=[.!؟،؛:])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  for (const s of sentences) {
    if (!current) {
      if (s.length <= maxChunkLen) {
        current = s;
      } else {
        const words = s.split(' ');
        let buf = '';
        for (const w of words) {
          if (buf && buf.length + 1 + w.length > maxChunkLen) {
            chunks.push(buf);
            buf = w;
          } else {
            buf = buf ? `${buf} ${w}` : w;
          }
        }
        if (buf) current = buf;
      }
    } else if (current.length + 1 + s.length <= maxChunkLen) {
      current = `${current} ${s}`;
    } else {
      chunks.push(current);
      current = s;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function scoreArabicVoice(voice: SpeechSynthesisVoice): number {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();
  if (!lang.startsWith('ar') && !name.includes('arab') && !name.includes('عرب')) return -1;

  let score = 10;
  if (name.includes('google')) score += 40;
  if (name.includes('natural') || name.includes('neural') || name.includes('online')) score += 35;
  if (name.includes('maged') || name.includes('tarik') || name.includes('hamed') || name.includes('zariyah')) score += 25;
  if (lang === 'ar-sa' || lang === 'ar_sa') score += 20;
  else if (lang === 'ar' || lang === 'ar-001') score += 15;
  else if (lang.startsWith('ar-')) score += 10;
  if (!voice.localService) score += 5;
  return score;
}

export function pickBestArabicVoice(): SpeechSynthesisVoice | null {
  if (!supportsArabicTts()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1;
  for (const v of voices) {
    const s = scoreArabicVoice(v);
    if (s > bestScore) {
      bestScore = s;
      best = v;
    }
  }
  return bestScore > 0 ? best : null;
}

export async function getOfflineTafsirCacheStats(): Promise<OfflineTafsirCacheStats> {
  let browserCachedClips = 0;
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(OFFLINE_TTS_CACHE_NAME);
      const keys = await cache.keys();
      browserCachedClips = keys.length;
    } catch {
      // Ignore cache quota errors
    }
  }
  const diskSet = await probeDiskTafsirTtsManifest();
  return {
    browserCachedClips,
    diskDownloadedAyahs: diskSet.size,
  };
}

export async function clearOfflineTafsirCache(): Promise<void> {
  if (typeof caches !== 'undefined') {
    try {
      await caches.delete(OFFLINE_TTS_CACHE_NAME);
    } catch {
      // Safe no-op
    }
  }
}

// Tiny silent WAV data URI to unlock HTMLAudioElement on iOS Safari inside a user gesture
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

class GoogleArabicTafsirNarrator {
  private activeRunId = 0;
  private activeTimer: ReturnType<typeof setTimeout> | null = null;
  private ttsAudio: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private chunkBlobCache = new Map<string, Blob>();
  private unlocked = false;
  public lastProvider: TtsProviderUsed = 'google-tts';

  private ensureAudioElement(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!this.ttsAudio) {
      this.ttsAudio = new Audio();
      this.ttsAudio.preload = 'auto';
    }
    return this.ttsAudio;
  }

  public unlockOnUserGesture(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    try {
      const el = this.ensureAudioElement();
      if (el) {
        el.src = SILENT_WAV_DATA_URI;
        el.volume = 0;
        const p = el.play();
        if (p) {
          void p
            .then(() => {
              el.pause();
              el.volume = 1;
            })
            .catch(() => {
              el.volume = 1;
            });
        }
      }
    } catch {
      // Safe no-op
    }
  }

  public stop(): void {
    this.activeRunId += 1;
    if (this.activeTimer) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.ttsAudio) {
      try {
        this.ttsAudio.onended = null;
        this.ttsAudio.onerror = null;
        this.ttsAudio.pause();
        this.ttsAudio.removeAttribute('src');
        this.ttsAudio.load();
      } catch {
        // Safe no-op
      }
    }
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
    if (supportsArabicTts()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Safe no-op
      }
    }
  }

  /**
   * Resolves a Google TTS chunk Blob from:
   *  1) RAM cache
   *  2) Permanent Browser Cache Storage (`yusr-tts-audio-v1` — 100% offline!)
   *  3) Live `/api/tts` (and permanently saves it into `yusr-tts-audio-v1`)
   */
  public async fetchAndCacheGoogleTtsChunk(
    chunk: string,
    voiceOverride?: string,
  ): Promise<{ blob: Blob; fromCache: boolean; provider: TtsProviderUsed } | null> {
    const voiceId = voiceOverride || getSavedGoogleTtsVoice();
    const cacheKey = `${voiceId}::${chunk}`;
    const ramHit = this.chunkBlobCache.get(cacheKey);
    if (ramHit) return { blob: ramHit, fromCache: true, provider: 'offline-cache' };

    const url = buildGoogleTtsUrl(chunk, 'ar', voiceId);

    // Check permanent browser offline Cache Storage first (works even in Airplane Mode!)
    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(OFFLINE_TTS_CACHE_NAME);
        const cachedRes = await cache.match(url);
        if (cachedRes && cachedRes.ok) {
          const blob = await cachedRes.blob();
          if (blob && blob.size >= 200) {
            this.rememberInRam(cacheKey, blob);
            return { blob, fromCache: true, provider: 'offline-cache' };
          }
        }
      } catch {
        // Continue to network
      }
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return null;
    }

    try {
      const userKey = getSavedGoogleCloudTtsKey();
      const headers: Record<string, string> = {};
      if (userKey) headers['x-google-tts-key'] = userKey;

      const res = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
      if (!res.ok) return null;
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('audio')) return null;
      const hdrProvider = res.headers.get('x-tts-provider') || '';
      const provider: TtsProviderUsed =
        hdrProvider === 'ms-neural-tts'
          ? 'ms-neural-tts'
          : hdrProvider === 'google-cloud-tts'
            ? 'google-cloud-tts'
            : 'google-tts';

      // Save permanently into browser Cache Storage before reading body
      if (typeof caches !== 'undefined') {
        try {
          const cache = await caches.open(OFFLINE_TTS_CACHE_NAME);
          await cache.put(url, res.clone());
        } catch {
          // Ignore storage quota warning
        }
      }

      const blob = await res.blob();
      if (!blob || blob.size < 200) return null;
      this.rememberInRam(cacheKey, blob);
      return { blob, fromCache: false, provider };
    } catch {
      return null;
    }
  }

  private rememberInRam(chunk: string, blob: Blob) {
    if (this.chunkBlobCache.size >= 100) {
      const firstKey = this.chunkBlobCache.keys().next().value;
      if (firstKey) this.chunkBlobCache.delete(firstKey);
    }
    this.chunkBlobCache.set(chunk, blob);
  }

  private playAudioUrlOrBlob(source: string | Blob, rate: number, runId: number): Promise<boolean> {
    return new Promise((resolve) => {
      const el = this.ensureAudioElement();
      if (!el || runId !== this.activeRunId) {
        resolve(false);
        return;
      }

      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (this.activeTimer) {
          clearTimeout(this.activeTimer);
          this.activeTimer = null;
        }
        el.onended = null;
        el.onerror = null;
        resolve(ok && runId === this.activeRunId);
      };

      try {
        if (this.activeObjectUrl) {
          URL.revokeObjectURL(this.activeObjectUrl);
          this.activeObjectUrl = null;
        }
        let playableUrl: string;
        if (typeof source === 'string') {
          playableUrl = source;
        } else {
          playableUrl = URL.createObjectURL(source);
          this.activeObjectUrl = playableUrl;
        }

        el.onended = () => finish(true);
        el.onerror = () => finish(false);
        el.volume = 1;
        el.src = playableUrl;
        el.playbackRate = rate;

        this.activeTimer = setTimeout(() => finish(true), 45_000);

        const playPromise = el.play();
        if (playPromise) {
          playPromise.catch(() => finish(false));
        }
      } catch {
        finish(false);
      }
    });
  }

  /**
   * Bulk-downloads Tafsir text + Google TTS MP3 chunks for a list of Ayahs into permanent
   * Browser Cache Storage (`yusr-tts-audio-v1`) so they play 100% offline with zero network delay!
   */
  public async downloadForAyahs(
    ayahs: Array<{ surah: number; ayah: number }>,
    onProgress?: (progress: BulkDownloadProgress) => void,
    signal?: AbortSignal,
  ): Promise<BulkDownloadProgress> {
    const progress: BulkDownloadProgress = {
      completedAyahs: 0,
      totalAyahs: ayahs.length,
      cachedClips: 0,
      failedAyahs: 0,
    };
    onProgress?.({ ...progress });

    for (const item of ayahs) {
      if (signal?.aborted) break;
      try {
        const script = await getSpokenTafsirForRange(item.surah, item.ayah, item.ayah);
        if (signal?.aborted) break;
        if (!script?.text) {
          progress.failedAyahs += 1;
          progress.completedAyahs += 1;
          onProgress?.({ ...progress });
          continue;
        }
        const activeVoice = getSavedGoogleTtsVoice();
        const chunks = splitArabicIntoSpeechChunks(script.text, activeVoice.endsWith('Neural') ? 440 : 170);
        let ayahOk = chunks.length > 0;
        for (const chunk of chunks) {
          if (signal?.aborted) break;
          const hit = await this.fetchAndCacheGoogleTtsChunk(chunk, activeVoice);
          if (hit) {
            progress.cachedClips += 1;
          } else {
            ayahOk = false;
          }
        }
        if (!ayahOk) progress.failedAyahs += 1;
      } catch {
        progress.failedAyahs += 1;
      }
      progress.completedAyahs += 1;
      onProgress?.({ ...progress });
    }

    return progress;
  }

  /**
   * Speaks Arabic explanation text preferring:
   *  1) Pre-downloaded local disk MP3 (`/audio/tafsir-google-tts/SSS/AAA.mp3`)
   *  2) Permanent offline Cache Storage (`yusr-tts-audio-v1`) + live Google TTS MP3 (`/api/tts`)
   *  3) Device SpeechSynthesis fallback
   *  4) Timed readable display fallback
   */
  public async speak(
    text: string,
    options?: { rate?: number; surah?: number; fromAyah?: number; toAyah?: number },
  ): Promise<boolean> {
    this.stop();
    const runId = this.activeRunId;
    const rate = Math.max(0.75, Math.min(1.5, options?.rate ?? 1));

    const selectedVoice = getSavedGoogleTtsVoice();
    const useDiskFahedPack = selectedVoice === DEFAULT_NARRATOR_VOICE_ID;

    // Tier 0: Local pre-downloaded Fahed (ar-KW-FahedNeural) MP3 on disk (instant & 100% offline!)
    if (
      useDiskFahedPack &&
      typeof window !== 'undefined' &&
      typeof Audio !== 'undefined' &&
      options?.surah &&
      options?.fromAyah &&
      options?.toAyah === options.fromAyah
    ) {
      const diskSet = await probeDiskTafsirTtsManifest();
      if (runId !== this.activeRunId) return false;
      const key = `${options.surah}:${options.fromAyah}`;
      if (diskSet.has(key)) {
        this.lastProvider = 'local-disk';
        const diskUrl = getDiskTafsirMp3Url(options.surah, options.fromAyah);
        const ok = await this.playAudioUrlOrBlob(diskUrl, rate, runId);
        if (ok) return runId === this.activeRunId;
        if (runId !== this.activeRunId) return false;
      }
    }

    const chunkLimit = selectedVoice.endsWith('Neural') ? 440 : 170;
    const chunks = splitArabicIntoSpeechChunks(text, chunkLimit);
    if (chunks.length === 0) return true;

    const readableFallbackWait = (sample: string): Promise<boolean> => {
      this.lastProvider = 'visual';
      const waitMs = Math.min(9000, Math.max(3800, Math.round((sample.length * 42) / rate)));
      return new Promise((resolve) => {
        this.activeTimer = setTimeout(() => {
          this.activeTimer = null;
          resolve(runId === this.activeRunId);
        }, waitMs);
      });
    };

    // Tier 1: Permanent Browser Offline Cache + Live Google TTS MP3 (`/api/tts`)
    if (typeof window !== 'undefined' && typeof Audio !== 'undefined') {
      let nextChunkPromise: Promise<{ blob: Blob; fromCache: boolean; provider: TtsProviderUsed } | null> | null =
        this.fetchAndCacheGoogleTtsChunk(chunks[0], selectedVoice);
      let googleSucceededAll = true;

      for (let i = 0; i < chunks.length; i++) {
        if (runId !== this.activeRunId) return false;
        const result = await nextChunkPromise;
        if (runId !== this.activeRunId) return false;

        nextChunkPromise =
          i + 1 < chunks.length ? this.fetchAndCacheGoogleTtsChunk(chunks[i + 1], selectedVoice) : null;

        if (!result?.blob) {
          googleSucceededAll = false;
          break;
        }

        this.lastProvider = result.provider;
        const played = await this.playAudioUrlOrBlob(result.blob, rate, runId);
        if (runId !== this.activeRunId) return false;
        if (!played) {
          googleSucceededAll = false;
          break;
        }
      }

      if (googleSucceededAll) return runId === this.activeRunId;
      if (runId !== this.activeRunId) return false;
    }

    // Tier 2: Offline fallback via Browser SpeechSynthesis
    if (!supportsArabicTts()) {
      return readableFallbackWait(text);
    }

    const voice = pickBestArabicVoice();
    const availableVoices = window.speechSynthesis.getVoices();
    if (availableVoices.length > 0 && !voice) {
      return readableFallbackWait(text);
    }

    this.lastProvider = 'device-tts';
    for (const chunk of chunks) {
      if (runId !== this.activeRunId) return false;
      const startedAt = Date.now();
      const finishedChunk = await this.speakSingleUtterance(chunk, voice, rate, runId);
      if (runId !== this.activeRunId) return false;
      if (Date.now() - startedAt < 400 && chunk.length >= 12) {
        return readableFallbackWait(text);
      }
      if (!finishedChunk) return false;
    }
    return runId === this.activeRunId;
  }

  private speakSingleUtterance(
    chunk: string,
    voice: SpeechSynthesisVoice | null,
    rate: number,
    runId: number,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        if (this.activeTimer) {
          clearTimeout(this.activeTimer);
          this.activeTimer = null;
        }
        resolve(ok && runId === this.activeRunId);
      };

      try {
        const u = new SpeechSynthesisUtterance(chunk);
        u.lang = voice?.lang || 'ar-SA';
        if (voice) u.voice = voice;
        u.rate = rate;
        u.pitch = 1;
        u.volume = 1;
        u.onend = () => finish(true);
        u.onerror = () => finish(false);

        const maxWaitMs = Math.max(6000, Math.round((chunk.length * 140) / rate));
        this.activeTimer = setTimeout(() => finish(true), maxWaitMs);

        window.speechSynthesis.speak(u);
      } catch {
        finish(false);
      }
    });
  }
}

export const tafsirNarrator = new GoogleArabicTafsirNarrator();
