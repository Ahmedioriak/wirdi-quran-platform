/**
 * Arabic TTS Narrator powered by the browser's built-in Speech Synthesis
 * (Google العربية on Android/Chrome, Apple Maged/Tarik/Laila on iPhone/Mac, Microsoft Arabic on Windows).
 * Splits long text into natural sentences to avoid Chrome's 15-second utterance cutoff bug.
 */

export function supportsArabicTts(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function splitArabicIntoSpeechChunks(text: string, maxChunkLen = 155): string[] {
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
        // Hard-wrap long sentence cleanly at spaces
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
  // Prefer Google Arabic & natural Saudi/MSA voices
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

class ArabicTafsirNarrator {
  private activeRunId = 0;
  private activeTimer: ReturnType<typeof setTimeout> | null = null;
  private unlocked = false;

  /**
   * Call once inside a user click/tap handler so iOS Safari unlocks automatic speechSynthesis later.
   */
  public unlockOnUserGesture(): void {
    if (this.unlocked || !supportsArabicTts()) return;
    this.unlocked = true;
    try {
      const u = new SpeechSynthesisUtterance('');
      u.lang = 'ar-SA';
      u.volume = 0;
      window.speechSynthesis.speak(u);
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
    if (supportsArabicTts()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Safe no-op
      }
    }
  }

  /**
   * Speaks Arabic explanation text chunk-by-chunk and resolves `true` when finished normally,
   * or `false` if interrupted/cancelled by `stop()`.
   * If the device has no Arabic TTS voice or SpeechSynthesis errors immediately,
   * gracefully holds the live explanation card on screen for a natural readable duration
   * so the user can read it or tap "تخطي الشرح".
   */
  public async speak(text: string, options?: { rate?: number }): Promise<boolean> {
    this.stop();
    const runId = this.activeRunId;
    const chunks = splitArabicIntoSpeechChunks(text);
    if (chunks.length === 0) return true;

    const rate = Math.max(0.75, Math.min(1.5, options?.rate ?? 1));
    const readableFallbackWait = (sample: string): Promise<boolean> => {
      const waitMs = Math.min(9000, Math.max(3800, Math.round((sample.length * 42) / rate)));
      return new Promise((resolve) => {
        this.activeTimer = setTimeout(() => {
          this.activeTimer = null;
          resolve(runId === this.activeRunId);
        }, waitMs);
      });
    };

    if (!supportsArabicTts()) {
      return readableFallbackWait(text);
    }

    const voice = pickBestArabicVoice();
    // If browser loaded voices and none are Arabic, keep the explanation readable instead of failing silently
    const availableVoices = window.speechSynthesis.getVoices();
    if (availableVoices.length > 0 && !voice) {
      return readableFallbackWait(text);
    }

    for (const chunk of chunks) {
      if (runId !== this.activeRunId) return false;
      const startedAt = Date.now();
      const finishedChunk = await this.speakSingleChunk(chunk, voice, rate, runId);
      if (runId !== this.activeRunId) return false;
      const elapsed = Date.now() - startedAt;
      // No real Arabic voice can pronounce a full phrase in <400ms (Chromium/Electron fires silent onend/onerror
      // immediately when no Arabic OS voice pack is installed) — fall back cleanly to readable timed display!
      if (elapsed < 400 && chunk.length >= 12) {
        return readableFallbackWait(text);
      }
      if (!finishedChunk) return false;
    }
    return runId === this.activeRunId;
  }

  private speakSingleChunk(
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

        // Safety watchdog: never hang recitation forever if mobile OS silently drops an utterance
        const maxWaitMs = Math.max(6000, Math.round((chunk.length * 140) / rate));
        this.activeTimer = setTimeout(() => finish(true), maxWaitMs);

        window.speechSynthesis.speak(u);
      } catch {
        finish(false);
      }
    });
  }
}

export const tafsirNarrator = new ArabicTafsirNarrator();
