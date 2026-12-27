import React, { useState } from 'react';
import { Copy, Download, Upload } from 'lucide-react';
import { exportUserSnapshot, importUserSnapshot } from '../db/wirdiDb';
import {
  generatePortableSyncCode,
  getCloudSyncStatus,
  pullSnapshotFromSupabase,
  pushSnapshotToSupabase,
  restoreFromPortableSyncCode,
} from '../services/syncService';
import { Button, Notice, Section } from './ui';

export const BackupPanel: React.FC = () => {
  const [syncCode, setSyncCode] = useState('');
  const [pasteCode, setPasteCode] = useState('');
  const [cloudKey, setCloudKey] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const cloud = getCloudSyncStatus();

  const ok = (text: string) => setMsg({ tone: 'ok', text });
  const fail = (err: unknown, fallback: string) =>
    setMsg({
      tone: 'error',
      text: err instanceof Error && /[\u0600-\u06FF]/.test(err.message) ? err.message : fallback,
    });

  const handleExport = async () => {
    const snap = await exportUserSnapshot();
    const url = URL.createObjectURL(new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `wirdi-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    ok('نزّلت النسخة الاحتياطية. احفظها في مكان آمن.');
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const s = await importUserSnapshot(JSON.parse(await file.text()));
      ok(
        `استعدت تقدمك. الصفحات المراجعة: ${s.importedCards}، الجلسات: ${s.importedLogs}، العلامات: ${s.importedBookmarks}، الملاحظات: ${s.importedNotes}.`,
      );
    } catch (err) {
      fail(err, 'هذا الملف ليس نسخة احتياطية من يُسر. اختر ملفاً اسمه يبدأ بـ yusr-backup أو wirdi-backup.');
    } finally {
      input.value = '';
    }
  };

  const handleGenerate = async () => {
    const code = await generatePortableSyncCode();
    setSyncCode(code);
    try {
      await navigator.clipboard.writeText(code);
      ok('نُسخ الرمز. الصقه في يُسر على جهازك الآخر.');
    } catch {
      ok('الرمز جاهز. انسخه من الحقل إلى جهازك الآخر.');
    }
  };

  const handleRestore = async () => {
    try {
      const s = await restoreFromPortableSyncCode(pasteCode);
      setPasteCode('');
      ok(`انتقل تقدمك إلى هذا الجهاز. الصفحات المراجعة: ${s.importedCards}، العلامات: ${s.importedBookmarks}.`);
    } catch (err) {
      fail(err, 'الرمز غير مكتمل. انسخه كاملاً من جهازك الآخر، ويبدأ بـ WIRDI1.');
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}

      <Section title="نسخة احتياطية" hint="ملف فيه خطتك ومراجعاتك وعلاماتك وملاحظاتك.">
        <div className="flex flex-wrap gap-2">
          <Button icon={<Download className="size-4" />} onClick={() => void handleExport()}>
            نزّل نسخة
          </Button>
          <label className="relative inline-flex h-11 cursor-pointer items-center gap-2 rounded-ctl border border-line-strong bg-surface px-4.5 text-sm font-medium focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary hover:border-primary">
            <Upload className="size-4" />
            استعد من ملف
            <input
              type="file"
              accept="application/json"
              onChange={(e) => void handleImport(e)}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
        </div>
      </Section>

      <Section title="انقل تقدمك إلى جهاز آخر">
        <div className="card divide-y divide-line">
          <div className="p-4">
            <h3 className="text-sm font-medium">من هذا الجهاز</h3>
            <Button variant="tonal" className="mt-2.5" icon={<Copy className="size-4" />} onClick={() => void handleGenerate()}>
              انسخ رمز النقل
            </Button>
            {syncCode ? (
              <textarea
                readOnly
                rows={2}
                dir="ltr"
                value={syncCode}
                aria-label="رمز النقل"
                onFocus={(e) => e.target.select()}
                className="field mt-3 w-full py-2 text-xs! break-all"
              />
            ) : null}
          </div>
          <form
            className="p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void handleRestore();
            }}
          >
            <label htmlFor="paste-code" className="text-sm font-medium">
              إلى هذا الجهاز
            </label>
            <div className="mt-2.5 flex gap-2">
              <input
                id="paste-code"
                type="text"
                dir="ltr"
                spellCheck={false}
                autoComplete="off"
                value={pasteCode}
                onChange={(e) => setPasteCode(e.target.value)}
                placeholder="WIRDI1:…"
                className="field min-w-0 flex-1"
              />
              <Button type="submit" disabled={!pasteCode.trim()}>
                استعد
              </Button>
            </div>
          </form>
        </div>
      </Section>

      <Section title="المزامنة السحابية">
        <div className="card p-4">
          <p className="text-sm leading-relaxed">
            {cloud.configured
              ? 'اكتب مفتاحاً خاصاً بك، واستخدمه نفسه على كل أجهزتك.'
              : 'غير مفعّلة. كل بياناتك محفوظة على هذا الجهاز فقط، فاحتفظ بنسخة احتياطية.'}
          </p>
          {cloud.configured ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                type="text"
                value={cloudKey}
                onChange={(e) => setCloudKey(e.target.value)}
                aria-label="مفتاح المزامنة"
                placeholder="مفتاح المزامنة…"
                className="field min-w-48 flex-1"
              />
              <Button
                onClick={async () => {
                  try {
                    await pushSnapshotToSupabase(cloudKey);
                    ok('رُفع تقدمك إلى السحابة.');
                  } catch (e) {
                    fail(e, 'لم يكتمل الرفع. تحقق من المفتاح واتصالك.');
                  }
                }}
              >
                ارفع تقدمي
              </Button>
              <Button
                variant="outline"
                onClick={async () => {
                  try {
                    const s = await pullSnapshotFromSupabase(cloudKey);
                    ok(`وصل تقدمك من السحابة. الصفحات المراجعة: ${s.importedCards}.`);
                  } catch (e) {
                    fail(e, 'لم يصل التقدم. تحقق من المفتاح واتصالك.');
                  }
                }}
              >
                هات تقدمي
              </Button>
            </div>
          ) : (
            <details className="mt-3 text-[13px] text-ink-2">
              <summary className="font-medium text-primary-ink">للمطوّر</summary>
              <p className="mt-2 leading-relaxed">{cloud.messageAr}</p>
            </details>
          )}
        </div>
      </Section>
    </div>
  );
};
