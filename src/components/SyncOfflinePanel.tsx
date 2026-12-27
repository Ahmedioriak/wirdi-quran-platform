import React, { useEffect, useState } from 'react';
import {
  Bell,
  Cloud,
  Copy,
  Download,
  HardDriveDownload,
  Scale,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  db,
  exportUserSnapshot,
  importUserSnapshot,
  type OfflinePackRecord,
} from '../db/wirdiDb';
import { RECITERS, getReciterById } from '../data/reciters';
import { TOTAL_PAGES } from '../data/quranMeta';
import { deleteOfflineWirdPack, downloadOfflineWirdPack } from '../services/quranApi';
import {
  downloadFullAlafasyToBrowserCache,
  getAlafasyOfflineLibraryStatus,
  type AlafasyOfflineLibraryStatus,
} from '../services/localAudioLibrary';
import {
  generatePortableSyncCode,
  getCloudSyncStatus,
  pullSnapshotFromSupabase,
  pushSnapshotToSupabase,
  restoreFromPortableSyncCode,
} from '../services/syncService';
import {
  createDefaultTaskSlotReminders,
  downloadDailyTasksIcs,
  formatTime12hAr,
  normalizeReminderConfig,
  playGentleReminderChime,
  requestNotificationPermission,
  sendLocalNotification,
  SMART_DEFAULT_TASK_TIMES,
  supportsBrowserNotifications,
  TASK_SLOT_ORDER,
  type ReminderConfig,
} from '../services/reminderService';

interface SyncOfflinePanelProps {
  currentPage: number;
  activeReciterId: string;
  reminder: ReminderConfig;
  onUpdateReminder: (next: ReminderConfig) => void;
}

export const SyncOfflinePanel: React.FC<SyncOfflinePanelProps> = ({
  currentPage,
  activeReciterId,
  reminder,
  onUpdateReminder,
}) => {
  const [fromPage, setFromPage] = useState(currentPage);
  const [toPage, setToPage] = useState(Math.min(TOTAL_PAGES, currentPage + 1));
  const [packReciterId, setPackReciterId] = useState(activeReciterId);
  const [downloading, setDownloading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [packs, setPacks] = useState<OfflinePackRecord[]>([]);
  const [alafasyStatus, setAlafasyStatus] = useState<AlafasyOfflineLibraryStatus | null>(null);
  const [fullDownloading, setFullDownloading] = useState(false);
  const [fullProgress, setFullProgress] = useState({ done: 0, total: 114, mb: 0, surah: 0 });
  const [fullAbort, setFullAbort] = useState<AbortController | null>(null);

  const [syncCode, setSyncCode] = useState('');
  const [pasteCode, setPasteCode] = useState('');
  const [supabaseKey, setSupabaseKey] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<string>(
    supportsBrowserNotifications() ? Notification.permission : 'unsupported',
  );

  const cloudStatus = getCloudSyncStatus();

  const loadPacks = async () => {
    const [p, st] = await Promise.all([
      db.offlinePacks.orderBy('downloadedAt').reverse().toArray(),
      getAlafasyOfflineLibraryStatus(true),
    ]);
    setPacks(p);
    setAlafasyStatus(st);
  };

  const handleDownloadFullAlafasyInBrowser = async () => {
    const ctrl = new AbortController();
    setFullAbort(ctrl);
    setFullDownloading(true);
    try {
      const res = await downloadFullAlafasyToBrowserCache(
        (done, total, surah, mb) => setFullProgress({ done, total, mb, surah }),
        ctrl.signal,
      );
      await loadPacks();
      setStatusMsg(`تم حفظ ${res.cachedCount}/114 سورة للشيخ مشاري العفاسي في المتصفح (${res.totalMB} MB).`);
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setStatusMsg(e instanceof Error ? e.message : 'توقف التنزيل.');
      }
    } finally {
      setFullDownloading(false);
      setFullAbort(null);
    }
  };

  useEffect(() => {
    void loadPacks();
  }, []);

  const handleDownloadPack = async () => {
    setDownloading(true);
    setProgressPct(0);
    setProgressText('بدء التنزيل...');
    try {
      await downloadOfflineWirdPack(fromPage, toPage, packReciterId, (done, total, label) => {
        setProgressPct(total > 0 ? Math.round((done / total) * 100) : 0);
        setProgressText(label);
      });
      await loadPacks();
      setStatusMsg(`تم تنزيل الصفحات ${fromPage} – ${toPage} بنجاح للعمل دون إنترنت.`);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : 'فشل تنزيل حزمة العمل دون إنترنت.');
    } finally {
      setDownloading(false);
    }
  };

  const handleExportJson = async () => {
    const snap = await exportUserSnapshot();
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wirdi-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('تم تصدير ملف النسخة الاحتياطية (JSON) بنجاح.');
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const summary = await importUserSnapshot(JSON.parse(txt));
      setStatusMsg(
        `تم الاستيراد بنجاح: ${summary.importedCards} بطاقة مراجعة، ${summary.importedLogs} جلسة، ${summary.importedBookmarks} علامة، ${summary.importedNotes} ملاحظة.`,
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'فشل استيراد الملف.');
    }
  };

  const handleGenerateSyncCode = async () => {
    const code = await generatePortableSyncCode();
    setSyncCode(code);
    try {
      await navigator.clipboard.writeText(code);
      setStatusMsg('تم إنشاء ونسخ رمز المزامنة — الصقه في جهازك الآخر لاستكمال التقدم.');
    } catch {
      setStatusMsg('تم إنشاء رمز المزامنة — انسخه يدوياً إلى جهازك الآخر.');
    }
  };

  const handleRestoreSyncCode = async () => {
    try {
      const summary = await restoreFromPortableSyncCode(pasteCode);
      setPasteCode('');
      setStatusMsg(
        `تمت مزامنة التقدم من الرمز: ${summary.importedCards} بطاقة و${summary.importedBookmarks} علامة.`,
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'رمز المزامنة غير صالح.');
    }
  };

  const handleEnableNotifications = async () => {
    const perm = await requestNotificationPermission();
    setNotifPermission(perm);
    if (perm === 'granted') {
      onUpdateReminder({ ...reminder, enabled: true });
      sendLocalNotification('تذكير وِردي مفعّل', 'سيتم تنبيهك عند حلول وقت الورد اليومي ومواعيد المراجعة.');
      setStatusMsg('تم تفعيل تنبيهات المتصفح للورد اليومي.');
    } else {
      setStatusMsg('لم يتم منح إذن الإشعارات في المتصفح؛ ستظهر التنبيهات داخل شريط التطبيق.');
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {statusMsg ? (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-950">
          {statusMsg}
        </div>
      ) : null}

      {/* 0. Complete Sheikh Mishary Alafasy 114-Surah Offline Library Card */}
      <div className="rounded-3xl border border-[#c8a863] bg-gradient-to-l from-[#0f2e25] to-[#1a4b3d] p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-base font-extrabold text-[#f6de9b]">
              <HardDriveDownload className="h-5 w-5" />
              <span>مكتبة الشيخ مشاري بن راشد العفاسي الكاملة (114 سورة + توقيتات الآيات والكلمات)</span>
            </h3>
            {alafasyStatus && alafasyStatus.diskSurahCount > 0 ? (
              <p className="mt-1 text-xs text-emerald-100">
                ✓{' '}
                <strong>
                  {alafasyStatus.diskInstalled
                    ? 'المكتبة الكاملة منزّلة ومفعّلة محلياً داخل التطبيق الآن!'
                    : 'جارٍ/تم حفظ المكتبة المحلية داخل التطبيق!'}
                </strong>{' '}
                ({alafasyStatus.diskSurahCount} / 114 سورة • {alafasyStatus.diskTotalMB} MB + جميع توقيتات الآيات
                والكلمات الـ 114 — تعمل دون إنترنت).
              </p>
            ) : (
              <p className="mt-1 text-xs text-emerald-100/85">
                نزّل جميع سور القرآن الـ 114 بصوت الشيخ مشاري العفاسي (~1.6 GB) مباشرة في متصفح جهازك/هاتفك للاستماع دون
                إنترنت في أي وقت. (المحفوظ حالياً في المتصفح: {alafasyStatus?.browserCachedSurahCount ?? 0} / 114 سورة).
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {fullDownloading ? (
              <button
                type="button"
                onClick={() => fullAbort?.abort()}
                className="rounded-xl bg-red-500 px-4 py-2 text-xs font-extrabold text-white"
              >
                إيقاف التنزيل ({fullProgress.done}/114)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleDownloadFullAlafasyInBrowser()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#d9ae4e] px-4 py-2 text-xs font-extrabold text-[#0d2820] hover:bg-[#e8bf63]"
              >
                <Download className="h-4 w-4" />
                <span>
                  {alafasyStatus?.browserCachedSurahCount === 114
                    ? 'محفوظة في المتصفح (114/114) ✓'
                    : 'تنزيل الـ 114 سورة في المتصفح'}
                </span>
              </button>
            )}
          </div>
        </div>

        {fullDownloading ? (
          <div className="mt-3 space-y-1">
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full bg-[#d9ae4e] transition-all"
                style={{ width: `${Math.round((fullProgress.done / fullProgress.total) * 100)}%` }}
              />
            </div>
            <div className="text-[11px] text-emerald-100">
              جارٍ تنزيل السورة {fullProgress.surah} — اكتمل {fullProgress.done} / 114 ({fullProgress.mb} MB)
            </div>
          </div>
        ) : null}
      </div>

      {/* 1. Offline Download Manager (Feature #12) */}
      <div className="rounded-3xl border border-[#d9c59a] bg-white p-5 shadow-xs">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-[#0f2e25]">
          <HardDriveDownload className="h-5 w-5 text-[#b88a2d]" />
          <span>تنزيل مهام الورد للاستخدام دون إنترنت</span>
        </h3>
        <p className="mt-1 text-xs text-[#5c6d66]">
          يحفظ صفحات مصحف المدينة، خطوط QCF V2، ومقاطع التلاوة محلياً في جهازك (IndexedDB + Cache API) لتعمل بلا شبكة.
        </p>

        <div className="mt-4 flex flex-wrap items-end gap-2.5 text-xs">
          <label className="flex flex-col gap-1">
            <span className="font-bold text-[#0f2e25]">من صفحة</span>
            <input
              type="number"
              min={1}
              max={TOTAL_PAGES}
              value={fromPage}
              onChange={(e) => setFromPage(Math.max(1, Math.min(TOTAL_PAGES, Number(e.target.value) || 1)))}
              className="w-20 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-2.5 py-1.5 font-bold"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-bold text-[#0f2e25]">إلى صفحة</span>
            <input
              type="number"
              min={1}
              max={TOTAL_PAGES}
              value={toPage}
              onChange={(e) => setToPage(Math.max(fromPage, Math.min(TOTAL_PAGES, Number(e.target.value) || fromPage)))}
              className="w-20 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-2.5 py-1.5 font-bold"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-bold text-[#0f2e25]">القارئ</span>
            <select
              value={packReciterId}
              onChange={(e) => setPackReciterId(e.target.value)}
              className="rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-2.5 py-1.5 font-bold text-[#0f2e25]"
            >
              {RECITERS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nameAr}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownloadPack()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f2e25] px-4 py-2 font-bold text-[#f6de9b] hover:bg-[#19473a] disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            <span>{downloading ? `جارٍ التنزيل (${progressPct}%)` : 'تنزيل الحزمة محلياً'}</span>
          </button>
        </div>

        {downloading ? (
          <div className="mt-3 space-y-1">
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#efe7d5]">
              <div className="h-full bg-[#0f2e25] transition-all" style={{ width: `${progressPct}%` }} />
            </div>
            <p className="text-[11px] text-[#5c6d66]">{progressText}</p>
          </div>
        ) : null}

        {packs.length > 0 ? (
          <div className="mt-4 space-y-2">
            <h4 className="text-xs font-bold text-[#5c6d66]">الحزم المحفوظة دون إنترنت ({packs.length}):</h4>
            {packs.map((p) => (
              <div
                key={p.packId}
                className="flex items-center justify-between rounded-2xl border border-[#d9c59a]/70 bg-[#fdfaf2] px-3 py-2 text-xs"
              >
                <div>
                  <span className="font-extrabold text-[#0f2e25]">{p.title}</span>
                  <span className="mx-2 text-[#b88a2d]">•</span>
                  <span className="text-[#5c6d66]">
                    {getReciterById(p.reciterId).nameAr} ({p.audioCount} مقطع صوتي)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteOfflineWirdPack(p.packId);
                    await loadPacks();
                  }}
                  className="rounded-lg p-1.5 text-red-700 hover:bg-red-50"
                  title="حذف الحزمة"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* 2. Smart Automatic Per-Task Reminders (Features #7 & #15) */}
      <div className="rounded-3xl border border-[#d9c59a] bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-[#0f2e25]">
            <Bell className="h-5 w-5 text-[#b88a2d]" />
            <span>التنبيهات التلقائية لكل مهمة يومية</span>
          </h3>
          <button
            type="button"
            onClick={() => {
              const norm = normalizeReminderConfig(reminder);
              onUpdateReminder({
                ...norm,
                enabled: true,
                taskSlots: createDefaultTaskSlotReminders(),
              });
              setStatusMsg('تمت إعادة ضبط أوقات جميع المهام تلقائياً (5:30 ص، 10:00 ص، 1:30 م، 8:30 م).');
            }}
            className="rounded-xl bg-[#f2e8d0] px-3 py-1.5 text-xs font-bold text-[#0f2e25] hover:bg-[#e8d9b4]"
          >
            إعادة الأوقات التلقائية
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {TASK_SLOT_ORDER.map((slotId) => {
            const norm = normalizeReminderConfig(reminder);
            const slotCfg = norm.taskSlots[slotId];
            const preset = SMART_DEFAULT_TASK_TIMES[slotId];
            return (
              <div
                key={slotId}
                className="flex items-center justify-between gap-2 rounded-2xl border border-[#d9c59a]/70 bg-[#fdfaf2] px-3 py-2 text-xs"
              >
                <label className="flex min-w-0 cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={slotCfg.enabled}
                    onChange={(e) =>
                      onUpdateReminder({
                        ...norm,
                        taskSlots: {
                          ...norm.taskSlots,
                          [slotId]: { ...slotCfg, enabled: e.target.checked },
                        },
                      })
                    }
                    className="accent-[#0f2e25]"
                  />
                  <div className="min-w-0">
                    <div className="font-extrabold text-[#0f2e25]">{preset.labelAr}</div>
                    <div className="truncate text-[10px] text-[#5c6d66]">
                      {slotCfg.autoAssigned ? `تلقائي (${formatTime12hAr(slotCfg.time)})` : 'وقت مخصص'}
                    </div>
                  </div>
                </label>
                <input
                  type="time"
                  value={slotCfg.time}
                  onChange={(e) =>
                    onUpdateReminder({
                      ...norm,
                      taskSlots: {
                        ...norm.taskSlots,
                        [slotId]: {
                          ...slotCfg,
                          time: e.target.value,
                          autoAssigned: e.target.value === preset.time,
                        },
                      },
                    })
                  }
                  className="rounded-lg border border-[#d9c59a] bg-white px-2 py-1 font-mono text-xs font-bold text-[#0f2e25]"
                />
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2.5 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-3 py-2 font-bold text-[#0f2e25]">
            <input
              type="checkbox"
              checked={normalizeReminderConfig(reminder).enabled}
              onChange={(e) => onUpdateReminder({ ...normalizeReminderConfig(reminder), enabled: e.target.checked })}
              className="accent-[#0f2e25]"
            />
            <span>تفعيل التنبيهات</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-3 py-2 font-bold text-[#0f2e25]">
            <input
              type="checkbox"
              checked={normalizeReminderConfig(reminder).soundEnabled}
              onChange={(e) =>
                onUpdateReminder({ ...normalizeReminderConfig(reminder), soundEnabled: e.target.checked })
              }
              className="accent-[#0f2e25]"
            />
            <span>نغمة تنبيه هادئة</span>
          </label>
          <button
            type="button"
            onClick={() => void handleEnableNotifications()}
            className="rounded-xl bg-[#0f2e25] px-3.5 py-2 font-bold text-[#f6de9b] hover:bg-[#19473a]"
          >
            {notifPermission === 'granted' ? 'إشعارات المتصفح مفعّلة ✓' : 'تفعيل إشعارات النظام'}
          </button>
          <button
            type="button"
            onClick={() => {
              playGentleReminderChime();
              sendLocalNotification('تجربة تنبيه وِردي', 'هكذا يصلك تنبيه كل مهمة تلقائياً في وقتها المناسب.');
              setStatusMsg('تم إرسال تنبيه تجريبي بنجاح ✓');
            }}
            className="rounded-xl border border-[#0f2e25]/30 bg-white px-3 py-2 font-bold text-[#0f2e25] hover:bg-[#f2e8d0]"
          >
            تجربة التنبيه
          </button>
          <button
            type="button"
            onClick={() => {
              downloadDailyTasksIcs(normalizeReminderConfig(reminder));
              setStatusMsg('تم تنزيل ملف تقويم التنبيهات (.ics) — افتحه لإضافة تنبيهات يومية أصلية في تقويم الهاتف.');
            }}
            className="rounded-xl bg-[#b88a2d] px-3.5 py-2 font-bold text-white hover:bg-[#a07621]"
          >
            تصدير لتقويم الهاتف (.ics)
          </button>
        </div>
        <p className="mt-2 text-[11px] text-[#5c6d66]">
          تعمل التنبيهات والنغمة الهادئة تلقائياً عند فتح التطبيق أو تثبيته كـ PWA؛ وللحصول على تنبيهات أصلية على
          شاشة القفل في iPhone/Android حتى عند إغلاق التطبيق تماماً، استخدم زر «تصدير لتقويم الهاتف (.ics)».
        </p>
      </div>

      {/* 3. Export / Import & Multi-Device Sync (Features #10 & #11) */}
      <div className="rounded-3xl border border-[#d9c59a] bg-white p-5 shadow-xs">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-[#0f2e25]">
          <Smartphone className="h-5 w-5 text-[#b88a2d]" />
          <span>النسخ الاحتياطي وتعدد الأجهزة (تصدير / استيراد / مزامنة)</span>
        </h3>

        <div className="mt-3 flex flex-wrap items-center gap-2.5 text-xs">
          <button
            type="button"
            onClick={() => void handleExportJson()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f2e25] px-4 py-2 font-bold text-[#f6de9b] hover:bg-[#19473a]"
          >
            <Download className="h-4 w-4" />
            <span>تصدير التقدم (JSON)</span>
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-4 py-2 font-bold text-[#0f2e25] hover:bg-[#f2e8d0]">
            <Upload className="h-4 w-4" />
            <span>استيراد ملف تقدم (JSON)</span>
            <input type="file" accept="application/json" onChange={(e) => void handleImportJsonFile(e)} className="hidden" />
          </label>
          <button
            type="button"
            onClick={() => void handleGenerateSyncCode()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-4 py-2 font-bold text-[#0f2e25] hover:bg-[#f2e8d0]"
          >
            <Copy className="h-4 w-4" />
            <span>إنشاء رمز مزامنة لجهاز آخر</span>
          </button>
        </div>

        {syncCode ? (
          <textarea
            readOnly
            rows={2}
            value={syncCode}
            className="mt-3 w-full rounded-xl border border-[#d9c59a] bg-[#fdfaf2] p-2 font-mono text-[10px] text-[#0f2e25]"
          />
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="text"
            value={pasteCode}
            onChange={(e) => setPasteCode(e.target.value)}
            placeholder="الصق رمز المزامنة (WIRDI1:...) من جهازك الآخر هنا..."
            className="min-w-[240px] flex-1 rounded-xl border border-[#d9c59a] bg-white px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={!pasteCode.trim()}
            onClick={() => void handleRestoreSyncCode()}
            className="rounded-xl bg-[#b88a2d] px-4 py-2 text-xs font-bold text-white disabled:opacity-40"
          >
            استعادة من الرمز
          </button>
        </div>

        {/* Transparent Cloud Sync Status */}
        <div className="mt-4 rounded-2xl border border-[#d9c59a]/70 bg-[#fdfaf2] p-3 text-xs">
          <div className="flex items-center gap-1.5 font-extrabold text-[#0f2e25]">
            <Cloud className="h-4 w-4 text-[#b88a2d]" />
            <span>حالة المزامنة السحابية الآلية: {cloudStatus.configured ? 'مفعّلة (Supabase)' : 'وضع محلي فقط'}</span>
          </div>
          <p className="mt-1 text-[11px] text-[#5c6d66]">{cloudStatus.messageAr}</p>
          {cloudStatus.configured ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <input
                type="text"
                value={supabaseKey}
                onChange={(e) => setSupabaseKey(e.target.value)}
                placeholder="أدخل مفتاح المزامنة الشخصي..."
                className="rounded-xl border border-[#d9c59a] bg-white px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await pushSnapshotToSupabase(supabaseKey);
                    setStatusMsg('تم رفع نسخة التقدم إلى Supabase بنجاح.');
                  } catch (e) {
                    setStatusMsg(e instanceof Error ? e.message : 'فشل الرفع');
                  }
                }}
                className="rounded-xl bg-[#0f2e25] px-3 py-1.5 font-bold text-[#f6de9b]"
              >
                رفع للسحابة
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const s = await pullSnapshotFromSupabase(supabaseKey);
                    setStatusMsg(`تم جلب النسخة السحابية (${s.importedCards} بطاقة).`);
                  } catch (e) {
                    setStatusMsg(e instanceof Error ? e.message : 'فشل الجلب');
                  }
                }}
                className="rounded-xl border border-[#0f2e25] px-3 py-1.5 font-bold text-[#0f2e25]"
              >
                جلب من السحابة
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {/* 4. Sources & Licensing Attribution (Section 8) */}
      <div className="rounded-3xl border border-[#d9c59a] bg-white p-5 shadow-xs">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-[#0f2e25]">
          <Scale className="h-5 w-5 text-[#b88a2d]" />
          <span>المصادر والتراخيص وحقوق الإسناد</span>
        </h3>
        <ul className="mt-2.5 space-y-1.5 text-xs text-[#3b4c45]">
          <li>
            • <strong>النص القرآني وتخطيط مصحف المدينة (15 سطراً) وخطوط QCF V2:</strong> عبر{' '}
            <a href="https://quran.com" target="_blank" rel="noreferrer" className="font-bold text-[#0f2e25] underline">
              Quran Foundation / Quran.com API v4
            </a>{' '}
            مع الحفاظ الكامل على سلامة النص العثماني.
          </li>
          <li>
            • <strong>مرجع النص العثماني وهيكل الصفحات:</strong>{' '}
            <a href="https://tanzil.net" target="_blank" rel="noreferrer" className="font-bold text-[#0f2e25] underline">
              Tanzil Project (CC BY 3.0)
            </a>{' '}
            و{' '}
            <a href="https://alquran.cloud" target="_blank" rel="noreferrer" className="font-bold text-[#0f2e25] underline">
              AlQuran Cloud API
            </a>{' '}
            ومكتبة <code className="rounded bg-[#f2e8d0] px-1">quran-meta</code> (MIT).
          </li>
          <li>
            • <strong>التلاوات الصوتية (بث مباشر دون إعادة استضافة):</strong>{' '}
            <a href="https://quranicaudio.com" target="_blank" rel="noreferrer" className="font-bold text-[#0f2e25] underline">
              QuranicAudio
            </a>{' '}
            و{' '}
            <a href="https://mp3quran.net" target="_blank" rel="noreferrer" className="font-bold text-[#0f2e25] underline">
              MP3Quran
            </a>{' '}
            و{' '}
            <a href="https://everyayah.com" target="_blank" rel="noreferrer" className="font-bold text-[#0f2e25] underline">
              EveryAyah
            </a>
            .
          </li>
          <li>
            • <strong>المكتبات البرمجية المفتوحة المصدر:</strong> React (MIT) • Vite &amp; Vite PWA (MIT) • ts-fsrs
            (MIT) • Dexie.js (Apache-2.0) • quran-meta (MIT) • Tailwind CSS (MIT).
          </li>
        </ul>
      </div>
    </div>
  );
};
