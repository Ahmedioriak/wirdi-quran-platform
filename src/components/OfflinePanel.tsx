import React, { useEffect, useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { db, type OfflinePackRecord } from '../db/wirdiDb';
import { RECITERS, getReciterById } from '../data/reciters';
import { TOTAL_PAGES } from '../data/quranMeta';
import { deleteOfflineWirdPack, downloadOfflineWirdPack } from '../services/quranApi';
import {
  downloadFullAlafasyToBrowserCache,
  getAlafasyOfflineLibraryStatus,
  type AlafasyOfflineLibraryStatus,
} from '../services/localAudioLibrary';
import { arabicError, plain } from '../lib/format';
import { Button, IconButton, Notice, NumberField, Progress, Section } from './ui';

export const OfflinePanel: React.FC<{ currentPage: number; activeReciterId: string }> = ({
  currentPage,
  activeReciterId,
}) => {
  const [fromPage, setFromPage] = useState(currentPage);
  const [toPage, setToPage] = useState(Math.min(TOTAL_PAGES, currentPage + 1));
  const [packReciterId, setPackReciterId] = useState(activeReciterId);
  const [downloading, setDownloading] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [packs, setPacks] = useState<OfflinePackRecord[]>([]);
  const [library, setLibrary] = useState<AlafasyOfflineLibraryStatus | null>(null);
  const [full, setFull] = useState<{ done: number; mb: number; surah: number } | null>(null);
  const [abort, setAbort] = useState<AbortController | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const load = async () => {
    const [p, st] = await Promise.all([
      db.offlinePacks.orderBy('downloadedAt').reverse().toArray(),
      getAlafasyOfflineLibraryStatus(true),
    ]);
    setPacks(p);
    setLibrary(st);
  };

  useEffect(() => {
    void load();
  }, []);

  const handleFullDownload = async () => {
    const ctrl = new AbortController();
    setAbort(ctrl);
    setFull({ done: 0, mb: 0, surah: 1 });
    setMsg(null);
    try {
      const res = await downloadFullAlafasyToBrowserCache(
        (done, _total, surah, mb) => setFull({ done, mb, surah }),
        ctrl.signal,
      );
      setMsg({ tone: 'ok', text: `حُفظت ${res.cachedCount} من 114 سورة على جهازك (${res.totalMB} MB).` });
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setMsg({ tone: 'error', text: arabicError(e, 'توقف التنزيل. أعد المحاولة ليكمل ما بقي.') });
      }
    } finally {
      await load();
      setFull(null);
      setAbort(null);
    }
  };

  const handlePackDownload = async () => {
    const from = Math.min(fromPage, toPage);
    const to = Math.max(fromPage, toPage);
    setDownloading(true);
    setProgressPct(0);
    setProgressText('يبدأ التنزيل…');
    setMsg(null);
    try {
      await downloadOfflineWirdPack(from, to, packReciterId, (done, total, label) => {
        setProgressPct(total > 0 ? Math.round((done / total) * 100) : 0);
        setProgressText(label);
      });
      await load();
      setMsg({ tone: 'ok', text: `الصفحات ${from} إلى ${to} جاهزة للاستماع والقراءة دون إنترنت.` });
    } catch (e) {
      setMsg({ tone: 'error', text: arabicError(e, 'لم يكتمل التنزيل. تحقق من اتصالك وأعد المحاولة.') });
    } finally {
      setDownloading(false);
    }
  };

  const cached = library?.browserCachedSurahCount ?? 0;
  const onDisk = library?.diskSurahCount ?? 0;
  const have = Math.max(cached, onDisk);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}

      <Section title="صفحات من وردك" hint="تُحفظ صفحات المصحف وتلاوتها على جهازك.">
        <div className="card space-y-4 p-4">
          <div className="flex gap-2.5">
            <NumberField label="من صفحة" value={fromPage} min={1} max={TOTAL_PAGES} onChange={setFromPage} />
            <NumberField label="إلى صفحة" value={toPage} min={1} max={TOTAL_PAGES} onChange={setToPage} />
          </div>
          <label className="block">
            <span className="mb-1.5 block text-xs text-ink-2">القارئ</span>
            <select value={packReciterId} onChange={(e) => setPackReciterId(e.target.value)} className="field w-full">
              {RECITERS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nameAr}
                </option>
              ))}
            </select>
          </label>
          {downloading ? (
            <div aria-live="polite">
              <Progress value={progressPct} label="تقدم التنزيل" />
              <p className="tabular mt-2 text-xs text-ink-2">
                {progressPct}%، {progressText}
              </p>
            </div>
          ) : null}
          <Button
            className="w-full"
            loading={downloading}
            icon={<Download className="size-4" />}
            onClick={() => void handlePackDownload()}
          >
            نزّل الصفحات
          </Button>
        </div>
      </Section>

      {packs.length > 0 ? (
        <Section title="على جهازك">
          <ul className="card divide-y divide-line">
            {packs.map((p) => (
              <li key={p.packId} className="flex items-center gap-3 py-2.5 ps-4 pe-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{plain(p.title)}</p>
                  <p className="tabular mt-0.5 text-xs text-ink-2">
                    {getReciterById(p.reciterId).nameAr}، عدد المقاطع {p.audioCount}
                  </p>
                </div>
                <IconButton
                  label={`احذف ${plain(p.title)}`}
                  className="text-danger"
                  onClick={async () => {
                    await deleteOfflineWirdPack(p.packId);
                    await load();
                  }}
                >
                  <Trash2 className="size-5" />
                </IconButton>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="القرآن كاملاً بصوت مشاري العفاسي" hint="114 سورة مع توقيت الآيات، وحجمها نحو 1.6 GB. نزّلها على شبكة Wi‑Fi.">
        <div className="card space-y-3 p-4">
          <Progress value={((full?.done ?? have) / 114) * 100} label="السور المحفوظة" />
          <p className="tabular text-[13px] text-ink-2" aria-live="polite">
            {full
              ? `ينزّل السورة ${full.surah}، اكتمل ${full.done} من 114 (${full.mb} MB)`
              : `على جهازك ${have} من 114 سورة`}
          </p>
          {full ? (
            <Button variant="danger" onClick={() => abort?.abort()}>
              أوقف التنزيل
            </Button>
          ) : have >= 114 ? (
            <Notice>المكتبة كاملة على جهازك وتعمل دون إنترنت.</Notice>
          ) : (
            <Button variant="tonal" icon={<Download className="size-4" />} onClick={() => void handleFullDownload()}>
              {have > 0 ? 'أكمل التنزيل' : 'نزّل القرآن كاملاً'}
            </Button>
          )}
        </div>
      </Section>
    </div>
  );
};
