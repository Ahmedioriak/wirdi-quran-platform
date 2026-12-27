import { audioEngine } from './audioEngine';

export const WELCOME_AYAH = {
  surahNumber: 54,
  ayahNumber: 17,
  verseKey: '54:17',
  textAr: 'وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ فَهَلْ مِن مُّدَّكِرٍ',
  referenceAr: 'سورة القمر: ١٧',
  primaryUrl: 'https://everyayah.com/data/Alafasy_128kbps/054017.mp3',
  fallbackUrl: 'https://everyayah.com/data/Alafasy_64kbps/054017.mp3',
} as const;

export type WelcomeAyahStatus = 'idle' | 'waiting_gesture' | 'playing' | 'ended';

export interface WelcomeAyahSnapshot {
  enabled: boolean;
  status: WelcomeAyahStatus;
  visible: boolean;
}

type Listener = (snap: WelcomeAyahSnapshot) => void;

const LS_ENABLED_KEY = 'yusr_welcome_ayah_enabled_v1';
const SS_PLAYED_KEY = 'yusr_welcome_ayah_played_v1';

function readEnabledSync(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(LS_ENABLED_KEY) !== 'false';
  } catch {
    return true;
  }
}

class WelcomeAyahController {
  private audio: HTMLAudioElement | null = null;
  private listeners = new Set<Listener>();
  private gestureAttached = false;
  private triedFallback = false;
  private mainUnsub: (() => void) | null = null;
  private state: WelcomeAyahSnapshot = {
    enabled: readEnabledSync(),
    status: 'idle',
    visible: false,
  };

  private emit() {
    const copy = { ...this.state };
    for (const l of this.listeners) l(copy);
  }

  public getSnapshot(): WelcomeAyahSnapshot {
    return { ...this.state };
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setEnabled(enabled: boolean): void {
    try {
      window.localStorage.setItem(LS_ENABLED_KEY, enabled ? 'true' : 'false');
    } catch {}
    if (!enabled) {
      this.stop(true);
    }
    this.state = { ...this.state, enabled };
    this.emit();
  }

  private ensureAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (!this.audio) {
      const a = new Audio(WELCOME_AYAH.primaryUrl);
      a.preload = 'auto';
      a.volume = 0.85;
      a.addEventListener('ended', () => {
        this.state = { ...this.state, status: 'ended' };
        this.emit();
        setTimeout(() => {
          if (this.state.status === 'ended') {
            this.state = { ...this.state, visible: false };
            this.emit();
          }
        }, 3200);
      });
      a.addEventListener('error', () => {
        if (!this.triedFallback && this.audio) {
          this.triedFallback = true;
          this.audio.src = WELCOME_AYAH.fallbackUrl;
          void this.audio.play().catch(() => {});
        } else {
          this.state = { ...this.state, status: 'ended', visible: false };
          this.emit();
        }
      });
      this.audio = a;
    }
    if (!this.mainUnsub) {
      // Stop opening Ayah immediately if user starts playing their Wird so audio never overlaps
      this.mainUnsub = audioEngine.subscribe((snap) => {
        if (snap.isPlaying && (this.state.status === 'playing' || this.state.status === 'waiting_gesture')) {
          this.stop(true);
        }
      });
    }
    return this.audio;
  }

  private detachGestureUnlock() {
    if (!this.gestureAttached || typeof window === 'undefined') return;
    this.gestureAttached = false;
    window.removeEventListener('pointerdown', this.handleFirstGesture, true);
    window.removeEventListener('keydown', this.handleFirstGesture, true);
  }

  private handleFirstGesture = () => {
    this.detachGestureUnlock();
    if (!this.state.enabled) return;
    if (audioEngine.getSnapshot().isPlaying) {
      this.stop(true);
      return;
    }
    void this.playNow(false);
  };

  /**
   * Attempts to play Surah Al-Qamar 54:17 gently in the background upon entering the app (once per session).
   * If iOS Safari / Chrome blocks unmuted autoplay before first interaction, seamlessly plays on first touch.
   */
  public async triggerOnAppEnter(): Promise<void> {
    if (typeof window === 'undefined' || !this.state.enabled) return;
    if (audioEngine.getSnapshot().isPlaying) return;
    try {
      if (window.sessionStorage.getItem(SS_PLAYED_KEY) === '1') return;
    } catch {}

    await this.playNow(true);
  }

  public async replay(): Promise<void> {
    this.detachGestureUnlock();
    if (audioEngine.getSnapshot().isPlaying) {
      audioEngine.pause();
    }
    await this.playNow(false);
  }

  private async playNow(allowGestureFallback: boolean): Promise<void> {
    const audio = this.ensureAudio();
    if (!audio) return;

    try {
      audio.currentTime = 0;
      await audio.play();
      try {
        window.sessionStorage.setItem(SS_PLAYED_KEY, '1');
      } catch {}
      this.state = { ...this.state, status: 'playing', visible: true };
      this.emit();
    } catch {
      if (allowGestureFallback && typeof window !== 'undefined' && !this.gestureAttached) {
        this.gestureAttached = true;
        this.state = { ...this.state, status: 'waiting_gesture', visible: true };
        this.emit();
        window.addEventListener('pointerdown', this.handleFirstGesture, { once: true, capture: true });
        window.addEventListener('keydown', this.handleFirstGesture, { once: true, capture: true });
      }
    }
  }

  public stop(hide = true): void {
    this.detachGestureUnlock();
    if (this.audio) {
      this.audio.pause();
      this.audio.currentTime = 0;
    }
    try {
      window.sessionStorage.setItem(SS_PLAYED_KEY, '1');
    } catch {}
    this.state = {
      ...this.state,
      status: 'ended',
      visible: hide ? false : this.state.visible,
    };
    this.emit();
  }
}

export const welcomeAyahService = new WelcomeAyahController();
