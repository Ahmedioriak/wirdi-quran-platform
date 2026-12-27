import React, { useState } from 'react';
import { BellRing, CalendarPlus } from 'lucide-react';
import {
  createDefaultTaskSlotReminders,
  downloadDailyTasksIcs,
  normalizeReminderConfig,
  playGentleReminderChime,
  requestNotificationPermission,
  sendLocalNotification,
  SMART_DEFAULT_TASK_TIMES,
  supportsBrowserNotifications,
  TASK_SLOT_ORDER,
  type ReminderConfig,
} from '../services/reminderService';
import { Button, Notice, Section, Switch, SwitchRow, toast } from './ui';

export const RemindersPanel: React.FC<{
  reminder: ReminderConfig;
  onUpdateReminder: (next: ReminderConfig) => void;
}> = ({ reminder, onUpdateReminder }) => {
  const cfg = normalizeReminderConfig(reminder);
  const [permission, setPermission] = useState<string>(
    supportsBrowserNotifications() ? Notification.permission : 'unsupported',
  );

  const handleSystemNotifications = async () => {
    const perm = await requestNotificationPermission();
    setPermission(perm);
    if (perm === 'granted') {
      onUpdateReminder({ ...cfg, enabled: true });
      sendLocalNotification('تنبيهات وِردي مفعّلة', 'ننبهك عند حلول وقت كل محطة من ورد اليوم.');
      toast('إشعارات الجهاز مفعّلة.');
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="card divide-y divide-line">
        <SwitchRow
          title="تنبيهات الورد"
          hint="تنبيه عند وقت كل محطة"
          checked={cfg.enabled}
          onChange={(enabled) => onUpdateReminder({ ...cfg, enabled })}
        />
        <SwitchRow
          title="نغمة هادئة"
          hint="تُسمع والتطبيق مفتوح"
          checked={cfg.soundEnabled}
          onChange={(soundEnabled) => onUpdateReminder({ ...cfg, soundEnabled })}
        />
      </div>

      <Section
        title="أوقات المحطات"
        action={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onUpdateReminder({ ...cfg, enabled: true, taskSlots: createDefaultTaskSlotReminders() });
              toast('عادت الأوقات المقترحة.');
            }}
          >
            أعد الأوقات المقترحة
          </Button>
        }
      >
        <ul className="card divide-y divide-line">
          {TASK_SLOT_ORDER.map((slotId) => {
            const slot = cfg.taskSlots[slotId];
            const preset = SMART_DEFAULT_TASK_TIMES[slotId];
            const update = (patch: Partial<typeof slot>) =>
              onUpdateReminder({ ...cfg, taskSlots: { ...cfg.taskSlots, [slotId]: { ...slot, ...patch } } });
            return (
              <li key={slotId} className="flex items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{preset.labelAr}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-2">{preset.reasonAr}</p>
                </div>
                <input
                  type="time"
                  value={slot.time}
                  aria-label={`وقت ${preset.labelAr}`}
                  onChange={(e) => {
                    if (e.target.value) update({ time: e.target.value, autoAssigned: e.target.value === preset.time });
                  }}
                  className="field tabular"
                />
                <Switch
                  aria-label={`تنبيه ${preset.labelAr}`}
                  checked={slot.enabled}
                  onChange={(enabled) => update({ enabled })}
                />
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="لتصلك والتطبيق مغلق" hint="أضف المحطات إلى تقويم هاتفك، فينبهك التقويم على شاشة القفل.">
        <div className="flex flex-wrap gap-2">
          <Button
            icon={<CalendarPlus className="size-4" />}
            onClick={() => {
              downloadDailyTasksIcs(cfg);
              toast('نزّلت ملف التقويم. افتحه لتضيف التنبيهات إلى هاتفك.');
            }}
          >
            أضف إلى التقويم
          </Button>
          {permission !== 'granted' && permission !== 'unsupported' ? (
            <Button variant="outline" onClick={() => void handleSystemNotifications()}>
              فعّل إشعارات الجهاز
            </Button>
          ) : null}
          <Button
            variant="outline"
            icon={<BellRing className="size-4" />}
            onClick={() => {
              playGentleReminderChime();
              sendLocalNotification('تجربة تنبيه وِردي', 'هكذا يصلك تنبيه كل محطة في وقتها.');
              toast('هكذا يصلك التنبيه.');
            }}
          >
            جرّب التنبيه
          </Button>
        </div>
        {permission === 'denied' ? (
          <div className="mt-3">
            <Notice tone="warn">الإشعارات محظورة لهذا الموقع. اسمح بها من إعدادات المتصفح ثم عُد إلى هنا.</Notice>
          </div>
        ) : null}
      </Section>
    </div>
  );
};
