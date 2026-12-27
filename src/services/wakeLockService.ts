/**
 * Silent automatic Screen Wake Lock manager for comfortable Quran reading & audio playback
 * so iPhone/Android screens do not dim or lock mid-page.
 */

class ScreenWakeLockManager {
  private sentinel: WakeLockSentinel | null = null;
  private wanted = false;
  private listening = false;

  public isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }

  public async setActive(active: boolean): Promise<boolean> {
    this.wanted = active;
    if (typeof document !== 'undefined' && !this.listening) {
      this.listening = true;
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (!active) {
      await this.release();
      return false;
    }
    return this.acquire();
  }

  private handleVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'visible' && this.wanted && (!this.sentinel || this.sentinel.released)) {
      void this.acquire();
    }
  };

  private async acquire(): Promise<boolean> {
    if (!this.isSupported()) return false;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;
    if (this.sentinel && !this.sentinel.released) return true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (lock) {
        this.sentinel = lock;
        lock.addEventListener('release', () => {
          if (this.sentinel === lock) this.sentinel = null;
        });
        return true;
      }
    } catch {
      // Safe fallback when OS blocks wake lock (e.g. Low Power Mode)
    }
    return false;
  }

  private async release(): Promise<void> {
    if (!this.sentinel) return;
    try {
      await this.sentinel.release();
    } catch {
      // Ignore
    } finally {
      this.sentinel = null;
    }
  }
}

export const wakeLockManager = new ScreenWakeLockManager();
