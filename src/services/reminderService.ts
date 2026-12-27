export type TaskSlotId = 'after_fajr' | 'during_work' | 'after_dhuhr' | 'evening';

export interface TaskSlotReminderConfig {
  enabled: boolean;
  time: string; // "HH:MM" 24h
  autoAssigned: boolean;
}

export interface SmartTaskTimePreset {
  slotId: TaskSlotId;
  time: string;
  labelAr: string;
  reasonAr: string;
}

export const SMART_DEFAULT_TASK_TIMES: Record<TaskSlotId, SmartTaskTimePreset> = {
  after_fajr: {
    slotId: 'after_fajr',
    time: '05:30',
    labelAr: 'بعد الفجر',
    reasonAr: 'أصفى وقت للذهن للاستماع المركز للمقطع الجديد',
  },
  during_work: {
    slotId: 'during_work',
    time: '10:00',
    labelAr: 'أثناء العمل',
    reasonAr: 'منتصف الصباح لإعادة المقطع الجديد استماعاً خلفياً',
  },
  after_dhuhr: {
    slotId: 'after_dhuhr',
    time: '13:30',
    labelAr: 'بعد الظهر',
    reasonAr: 'استراحة ما بعد الظهر لمراجعة المقطع السابق',
  },
  evening: {
    slotId: 'evening',
    time: '20:30',
    labelAr: 'أثناء المساء',
    reasonAr: 'وقت هادئ مساءً للمراجعة والاسترجاع قبل النوم',
  },
};

export const TASK_SLOT_ORDER: readonly TaskSlotId[] = [
  'after_fajr',
  'during_work',
  'after_dhuhr',
  'evening',
] as const;

export function createDefaultTaskSlotReminders(): Record<TaskSlotId, TaskSlotReminderConfig> {
  return {
    after_fajr: { enabled: true, time: SMART_DEFAULT_TASK_TIMES.after_fajr.time, autoAssigned: true },
    during_work: { enabled: true, time: SMART_DEFAULT_TASK_TIMES.during_work.time, autoAssigned: true },
    after_dhuhr: { enabled: true, time: SMART_DEFAULT_TASK_TIMES.after_dhuhr.time, autoAssigned: true },
    evening: { enabled: true, time: SMART_DEFAULT_TASK_TIMES.evening.time, autoAssigned: true },
  };
}

export interface ReminderConfig {
  enabled: boolean;
  dailyTime: string; // Legacy fallback "HH:MM" 24h
  dueReviewAlertEnabled: boolean;
  soundEnabled: boolean;
  lastNotifiedDate: string | null; // "YYYY-MM-DD"
  taskSlots: Record<TaskSlotId, TaskSlotReminderConfig>;
  /** Tracks which slotIds have already fired today: { "YYYY-MM-DD": ["after_fajr", ...] } */
  notifiedSlotsByDate: Record<string, string[]>;
}

export const DEFAULT_REMINDER_CONFIG: ReminderConfig = {
  enabled: true,
  dailyTime: '05:30',
  dueReviewAlertEnabled: true,
  soundEnabled: true,
  lastNotifiedDate: null,
  taskSlots: createDefaultTaskSlotReminders(),
  notifiedSlotsByDate: {},
};

export function normalizeReminderConfig(raw?: Partial<ReminderConfig> | null): ReminderConfig {
  const defaults = createDefaultTaskSlotReminders();
  const incomingSlots = raw?.taskSlots ?? {};
  const mergedSlots: Record<TaskSlotId, TaskSlotReminderConfig> = {
    after_fajr: { ...defaults.after_fajr, ...(incomingSlots as Partial<Record<TaskSlotId, TaskSlotReminderConfig>>).after_fajr },
    during_work: { ...defaults.during_work, ...(incomingSlots as Partial<Record<TaskSlotId, TaskSlotReminderConfig>>).during_work },
    after_dhuhr: { ...defaults.after_dhuhr, ...(incomingSlots as Partial<Record<TaskSlotId, TaskSlotReminderConfig>>).after_dhuhr },
    evening: { ...defaults.evening, ...(incomingSlots as Partial<Record<TaskSlotId, TaskSlotReminderConfig>>).evening },
  };

  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : DEFAULT_REMINDER_CONFIG.enabled,
    dailyTime: raw?.dailyTime || DEFAULT_REMINDER_CONFIG.dailyTime,
    dueReviewAlertEnabled:
      typeof raw?.dueReviewAlertEnabled === 'boolean'
        ? raw.dueReviewAlertEnabled
        : DEFAULT_REMINDER_CONFIG.dueReviewAlertEnabled,
    soundEnabled:
      typeof raw?.soundEnabled === 'boolean' ? raw.soundEnabled : DEFAULT_REMINDER_CONFIG.soundEnabled,
    lastNotifiedDate: raw?.lastNotifiedDate ?? null,
    taskSlots: mergedSlots,
    notifiedSlotsByDate: raw?.notifiedSlotsByDate && typeof raw.notifiedSlotsByDate === 'object' ? raw.notifiedSlotsByDate : {},
  };
}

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

export function sendLocalNotification(title: string, body: string, tag?: string): boolean {
  if (!supportsBrowserNotifications() || Notification.permission !== 'granted') return false;
  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    dir: 'rtl',
    lang: 'ar',
    tag,
  };
  try {
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      void navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(title, options))
        .catch(() => {
          try {
            new Notification(title, options);
          } catch {}
        });
      return true;
    }
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

/**
 * Plays a gentle, pleasant two-note chime using Web Audio API (works offline, zero audio file needed).
 */
export function playGentleReminderChime(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [523.25, 659.25]; // C5 -> E5 soft harmonic chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.09, now + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.6);
    });
    setTimeout(() => void ctx.close().catch(() => {}), 1100);
  } catch {
    // Ignore autoplay restriction if user hasn't interacted yet
  }
}

export function getTodayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseTimeToMinutes(hhmm: string): number {
  const [hStr, mStr] = (hhmm || '00:00').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return Math.max(0, Math.min(23 * 60 + 59, h * 60 + m));
}

export function formatTime12hAr(hhmm: string): string {
  const [hStr, mStr] = (hhmm || '00:00').split(':');
  const h24 = Number(hStr) || 0;
  const m = Number(mStr) || 0;
  const period = h24 < 12 ? 'ص' : 'م';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatCountdownAr(deltaMinutes: number): string {
  const mins = Math.max(0, Math.round(deltaMinutes));
  if (mins <= 0) return 'الآن';
  if (mins < 60) return `بعد ${mins} د`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  if (rem === 0) return `بعد ${h} س`;
  return `بعد ${h} س ${rem} د`;
}

export interface SchedulableTaskLike {
  id: string;
  slotId: TaskSlotId;
  slotLabelAr: string;
  title: string;
  subtitle: string;
  startHalfHizb: number;
  spanHalfHizbs: 1 | 2 | 3 | 4;
  startPage: number;
  endPage: number;
  completed: boolean;
}

export interface DueTaskReminder<T extends SchedulableTaskLike = SchedulableTaskLike> {
  task: T;
  scheduledTime: string;
  formattedTimeAr: string;
}

/**
 * Finds uncompleted tasks whose automatic/custom reminder time has arrived today and hasn't fired yet.
 * Only fires within a 90-minute grace window after the scheduled time so opening the app at night
 * doesn't flood you with Fajr's morning alert.
 */
export function getDueTaskReminders<T extends SchedulableTaskLike>(
  config: ReminderConfig,
  tasks: T[],
  now = new Date(),
  graceWindowMinutes = 90,
): DueTaskReminder<T>[] {
  const normalized = normalizeReminderConfig(config);
  if (!normalized.enabled) return [];

  const today = getTodayKey(now);
  const alreadyNotified = new Set(normalized.notifiedSlotsByDate[today] ?? []);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const due: DueTaskReminder<T>[] = [];
  for (const task of tasks) {
    if (task.completed) continue;
    if (alreadyNotified.has(task.slotId)) continue;
    const slotCfg = normalized.taskSlots[task.slotId];
    if (!slotCfg || !slotCfg.enabled) continue;

    const targetMinutes = parseTimeToMinutes(slotCfg.time);
    const diff = nowMinutes - targetMinutes;
    if (diff >= 0 && diff <= graceWindowMinutes) {
      due.push({
        task,
        scheduledTime: slotCfg.time,
        formattedTimeAr: formatTime12hAr(slotCfg.time),
      });
    }
  }
  return due;
}

export interface NextTaskReminderInfo {
  slotId: TaskSlotId;
  slotLabelAr: string;
  taskTitle: string;
  time: string;
  formattedTimeAr: string;
  countdownAr: string;
  isTomorrow: boolean;
}

export function getNextUpcomingTaskReminder<T extends SchedulableTaskLike>(
  config: ReminderConfig,
  tasks: T[],
  now = new Date(),
): NextTaskReminderInfo | null {
  const normalized = normalizeReminderConfig(config);
  if (!normalized.enabled || tasks.length === 0) return null;

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const candidates = tasks
    .filter((t) => !t.completed && normalized.taskSlots[t.slotId]?.enabled)
    .map((t) => {
      const time = normalized.taskSlots[t.slotId].time;
      const targetMin = parseTimeToMinutes(time);
      return { task: t, time, targetMin };
    })
    .sort((a, b) => a.targetMin - b.targetMin);

  if (candidates.length === 0) return null;

  // Next uncompleted task later today (or within the last 15 min as "الآن")
  const todayNext = candidates.find((c) => c.targetMin >= nowMinutes - 15);
  if (todayNext) {
    const delta = todayNext.targetMin - nowMinutes;
    return {
      slotId: todayNext.task.slotId,
      slotLabelAr: todayNext.task.slotLabelAr,
      taskTitle: todayNext.task.title,
      time: todayNext.time,
      formattedTimeAr: formatTime12hAr(todayNext.time),
      countdownAr: delta <= 0 ? 'حان موعدها الآن' : formatCountdownAr(delta),
      isTomorrow: false,
    };
  }

  // Otherwise, first enabled slot tomorrow morning
  const firstTomorrow = candidates[0];
  return {
    slotId: firstTomorrow.task.slotId,
    slotLabelAr: firstTomorrow.task.slotLabelAr,
    taskTitle: firstTomorrow.task.title,
    time: firstTomorrow.time,
    formattedTimeAr: formatTime12hAr(firstTomorrow.time),
    countdownAr: `غداً ${formatTime12hAr(firstTomorrow.time)}`,
    isTomorrow: true,
  };
}

export function markSlotsNotifiedToday(
  config: ReminderConfig,
  slotIds: TaskSlotId[],
  now = new Date(),
): ReminderConfig {
  const normalized = normalizeReminderConfig(config);
  const today = getTodayKey(now);
  const existing = new Set(normalized.notifiedSlotsByDate[today] ?? []);
  for (const id of slotIds) existing.add(id);
  // Keep only today's key so storage stays tiny
  return {
    ...normalized,
    lastNotifiedDate: today,
    notifiedSlotsByDate: {
      [today]: Array.from(existing),
    },
  };
}

export function isDailyReminderDue(config: ReminderConfig, now = new Date()): boolean {
  const normalized = normalizeReminderConfig(config);
  if (!normalized.enabled) return false;
  const today = getTodayKey(now);
  if (normalized.lastNotifiedDate === today) return false;
  const targetMinutes = parseTimeToMinutes(normalized.dailyTime);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  return currentMinutes >= targetMinutes;
}

/**
 * Generates an RFC 5545 recurring daily iCalendar (.ics) file with native VALARM alerts
 * for all enabled Wirdi task slots + Friday Surah Al-Kahf weekly reminder.
 * Works natively on iPhone (Apple Calendar), Android (Google Calendar), and Desktop even when closed.
 */
export function buildDailyTasksIcsCalendar(config: ReminderConfig, now = new Date()): string {
  const normalized = normalizeReminderConfig(config);
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = now.getFullYear();
  const mo = pad(now.getMonth() + 1);
  const d = pad(now.getDate());
  const dateStamp = `${y}${mo}${d}`;
  const dtStampUtc = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Wirdi Quran Platform//Smart Task Reminders//AR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:تنبيهات وِردي القرآنية',
  ];

  for (const slotId of TASK_SLOT_ORDER) {
    const slotCfg = normalized.taskSlots[slotId];
    if (!slotCfg?.enabled) continue;
    const preset = SMART_DEFAULT_TASK_TIMES[slotId];
    const [hStr, mStr] = slotCfg.time.split(':');
    const h = Number(hStr) || 0;
    const m = Number(mStr) || 0;
    const endTotalMin = Math.min(23 * 60 + 59, h * 60 + m + 15);
    const endH = Math.floor(endTotalMin / 60);
    const endM = endTotalMin % 60;

    lines.push(
      'BEGIN:VEVENT',
      `UID:wirdi-daily-${slotId}@wirdi.app`,
      `DTSTAMP:${dtStampUtc}`,
      `DTSTART:${dateStamp}T${pad(h)}${pad(m)}00`,
      `DTEND:${dateStamp}T${pad(endH)}${pad(endM)}00`,
      'RRULE:FREQ=DAILY',
      `SUMMARY:وِردي — مهمة ${preset.labelAr}`,
      `DESCRIPTION:${preset.reasonAr} — افتح تطبيق وِردي للاستماع والمتابعة في مصحف المدينة.`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:حان وقت مهمة وِردي (${preset.labelAr})`,
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
    );
  }

  // Weekly Friday Surah Al-Kahf & Weekly Review reminder (09:00)
  lines.push(
    'BEGIN:VEVENT',
    'UID:wirdi-weekly-kahf@wirdi.app',
    `DTSTAMP:${dtStampUtc}`,
    `DTSTART:${dateStamp}T090000`,
    `DTEND:${dateStamp}T093000`,
    'RRULE:FREQ=WEEKLY;BYDAY=FR',
    'SUMMARY:وِردي — سورة الكهف ومراجعة الأسبوع',
    'DESCRIPTION:استمع لسورة الكهف وراجع حصيلة الأسبوع في تطبيق وِردي.',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:تذكير الجمعة: سورة الكهف ومراجعة الأسبوع في وِردي',
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
  );

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadDailyTasksIcs(config: ReminderConfig): void {
  if (typeof window === 'undefined') return;
  const content = buildDailyTasksIcsCalendar(config);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'wirdi-task-reminders.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
