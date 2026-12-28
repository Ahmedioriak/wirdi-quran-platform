/**
 * Arabic Tafsir & Story Narrator powered by **Google TTS** (`/api/tts` returning real MP3 audio).
 * - Uses a dedicated HTMLAudioElement unlocked on user interaction (works on iPhone, Android, Desktop).
 * - Splits long Tafsir text into clean <= 170-char Arabic sentence chunks.
 * - Pre-fetches the next chunk in RAM while the current chunk plays for seamless flow.
 * - Falls back gracefully to local browser Arabic TTS when offline, or timed readable display
 *   when neither network nor OS Arabic voices are available.
 */

export type TtsProviderUsed = 'google-tts' | 'device-tts' | 'visual';

export function supportsArabicTts(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function buildGoogleTtsUrl(chunk: string, lang = 'ar'): string {
  return `/api/tts?lang=${encodeURIComponent(lang)}&q=${encodeURIComponent(chunk.slice(0, 195))}`;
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

  /**
   * Unlocks HTMLAudioElement (for Google TTS MP3) inside a user click/tap so iOS Safari
   * allows automatic spoken narration when the Sheikh finishes an Ayah.
   */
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

  private async fetchGoogleTtsChunkBlob(chunk: string): Promise<Blob | null> {
    const cached = this.chunkBlobCache.get(chunk);
    if (cached) return cached;

    try {
      const res = await fetch(buildGoogleTtsUrl(chunk, 'ar'), {
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return null;
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('audio')) return null;
      const blob = await res.blob();
      if (!blob || blob.size < 200) return null;

      // Bound in-memory cache to 80 recent chunks (~3 MB max)
      if (this.chunkBlobCache.size >= 80) {
        const firstKey = this.chunkBlobCache.keys().next().value;
        if (firstKey) this.chunkBlobCache.delete(firstKey);
      }
      this.chunkBlobCache.set(chunk, blob);
      return blob;
    } catch {
      return null;
    }
  }

  private playAudioBlob(blob: Blob, rate: number, runId: number): Promise<boolean> {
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
        const objUrl = URL.createObjectURL(blob);
        this.activeObjectUrl = objUrl;

        el.onended = () => finish(true);
        el.onerror = () => finish(false);
        el.volume = 1;
        el.src = objUrl;
        el.playbackRate = rate;

        // Watchdog timer so audio never hangs indefinitely
        this.activeTimer = setTimeout(() => finish(true), 25_000);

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
   * Speaks Arabic explanation text via **Google TTS MP3** (`/api/tts`) chunk-by-chunk
   * (pre-fetching the next chunk while the current chunk plays).
   * Falls back to device Web Speech API when offline, or readable timed display if no TTS available.
   */
  public async speak(text: string, options?: { rate?: number }): Promise<boolean> {
    this.stop();
    const runId = this.activeRunId;
    const chunks = splitArabicIntoSpeechChunks(text, 170);
    if (chunks.length === 0) return true;

    const rate = Math.max(0.75, Math.min(1.5, options?.rate ?? 1));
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

    // Tier 1: Real Google TTS MP3 audio stream (`/api/tts`)
    if (typeof window !== 'undefined' && typeof Audio !== 'undefined' && navigator.onLine !== false) {
      let nextBlobPromise: Promise<Blob | null> | null = this.fetchGoogleTtsChunkBlob(chunks[0]);
      let googleSucceededAll = true;

      for (let i = 0; i < chunks.length; i++) {
        if (runId !== this.activeRunId) return false;
        const blob = await nextBlobPromise;
        if (runId !== this.activeRunId) return false;

        // Pre-fetch the next chunk in parallel while this chunk plays!
        nextBlobPromise = i + 1 < chunks.length ? this.fetchGoogleTtsChunkBlob(chunks[i + 1]) : null;

        if (!blob) {
          googleSucceededAll = false;
          break;
        }

        this.lastProvider = 'google-tts';
        const played = await this.playAudioBlob(blob, rate, runId);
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
