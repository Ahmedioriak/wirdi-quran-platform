export interface ReminderConfig {
  enabled: boolean;
  dailyTime: string; // "HH:MM" 24h
  dueReviewAlertEnabled: boolean;
  lastNotifiedDate: string | null; // "YYYY-MM-DD"
}

export const DEFAULT_REMINDER_CONFIG: ReminderConfig = {
  enabled: false,
  dailyTime: '06:00',
  dueReviewAlertEnabled: true,
  lastNotifiedDate: null,
};

export function supportsBrowserNotifications(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!supportsBrowserNotifications()) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function sendLocalNotification(title: string, body: string): boolean {
  if (!supportsBrowserNotifications() || Notification.permission !== 'granted') return false;
  try {
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      dir: 'rtl',
      lang: 'ar',
    });
    return true;
  } catch {
    return false;
  }
}

export function getTodayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isDailyReminderDue(config: ReminderConfig, now = new Date()): boolean {
  if (!config.enabled) return false;
  const today = getTodayKey(now);
  if (config.lastNotifiedDate === today) return false;
  const [hStr, mStr] = config.dailyTime.split(':');
  const targetMinutes = Number(hStr) * 60 + Number(mStr);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  return currentMinutes >= targetMinutes;
}
