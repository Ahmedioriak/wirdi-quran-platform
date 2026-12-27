import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, Play, ScrollText, Wifi } from 'lucide-react';
import {
  getAyahAudioUrl,
  getPrimarySurahAudioUrl,
  RECITERS,
  verifyAudioUrl,
  type AudioHealthResult,
  type Reciter,
} from '../data/reciters';
import { audioEngine } from '../services/audioEngine';
import { getAlafasyOfflineLibraryStatus, type AlafasyOfflineLibraryStatus } from '../services/localAudioLibrary';
import { surahName } from '../lib/format';
import { Button, cx, IconButton } from './ui';

interface RecitersPanelProps {
  activeReciterId: string;
  currentPage: number;
  currentSurah: number;
}

export const RecitersPanel: React.FC<RecitersPanelProps> = ({ activeReciterId, currentPage, currentSurah }) => {
  const [healthMap, setHealthMap] = useState<Record<string, { surah: AudioHealthResult; ayah: AudioHealthResult }>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [alafasyOffline, setAlafasyOffline] = useState<AlafasyOfflineLibraryStatus | null>(null);

  useEffect(() => {
    void getAlafasyOfflineLibraryStatus(true).then(setAlafasyOffline);
  }, []);

  const handleTestReciter = async (reciter: Reciter) => {
    setTestingId(reciter.id);
    try {
      const [surah, ayah] = await Promise.all([
        verifyAudioUrl(getPrimarySurahAudioUrl(reciter, currentSurah)),
        verifyAudioUrl(getAyahAudioUrl(reciter, currentSurah, 1)),
      ]);
      setHealthMap((prev) => ({ ...prev, [reciter.id]: { surah, ayah } }));
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <p className="mb-4 px-1 text-sm leading-relaxed text-ink-2">
        اختر القارئ، ويبقى موضعك في التلاوة كما هو.
      </p>
      <ul className="card divide-y divide-line overflow-hidden">
        {RECITERS.map((r) => {
          const active = r.id === activeReciterId;
          const expanded = openId === r.id;
          const health = healthMap[r.id];
          const onDevice = r.id === 'alafasy' ? (alafasyOffline?.diskSurahCount ?? 0) : 0;

          return (
            <li key={r.id} className={active ? 'bg-primary-soft' : ''}>
              <div className="flex items-center gap-1 pe-2">
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => void audioEngine.switchReciter(r.id)}
                  className="flex min-w-0 flex-1 items-center gap-3 py-3.5 ps-4 text-start active:scale-100!"
                >
                  <span
                    aria-hidden="true"
                    className={cx(
                      'flex size-6 shrink-0 items-center justify-center rounded-full border-2',
                      active ? 'border-primary bg-primary text-on-primary' : 'border-line-strong',
                    )}
                  >
                    {active ? <Check className="size-3.5 stroke-[3.5]" /> : null}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">{r.nameAr}</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-ink-2">
                      {r.riwayaAr}، {r.styleAr}
                      {r.timingCapability === 'qdc_word_and_verse' ? '، يظلل الكلمة أثناء التلاوة' : '، يظلل الآية أثناء التلاوة'}
                      {onDevice > 0 ? `، على جهازك ${onDevice} من 114 سورة` : ''}
                    </span>
                  </span>
                </button>
                <IconButton
                  label={`اسمع صفحة ${currentPage} بصوت ${r.nameAr}`}
                  onClick={async () => {
                    await audioEngine.switchReciter(r.id);
                    await audioEngine.playPage(currentPage);
                  }}
                >
                  <Play className="size-4.5 fill-current" />
                </IconButton>
                <IconButton
                  label={`المزيد عن ${r.nameAr}`}
                  aria-expanded={expanded}
                  onClick={() => setOpenId(expanded ? null : r.id)}
                >
                  <ChevronDown className={cx('size-5 transition-transform', expanded && 'rotate-180')} />
                </IconButton>
              </div>

              {expanded ? (
                <div className="space-y-3 px-4 pb-4 sm:ps-13">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
                    <dt className="text-ink-2">التوقيت</dt>
                    <dd>{r.timingLabelAr}</dd>
                    <dt className="text-ink-2">الجودة</dt>
                    <dd dir="ltr" className="text-end">
                      {r.bitrateLabel}
                    </dd>
                    <dt className="text-ink-2">المصدر</dt>
                    <dd dir="ltr" className="text-end">
                      {r.sourceAttribution}
                    </dd>
                  </dl>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<ScrollText className="size-4" />}
                      onClick={async () => {
                        await audioEngine.switchReciter(r.id);
                        await audioEngine.playSurah(currentSurah, { mode: 'surah' });
                      }}
                    >
                      سورة {surahName(currentSurah)} كاملة
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      icon={<Wifi className="size-4" />}
                      loading={testingId === r.id}
                      onClick={() => void handleTestReciter(r)}
                    >
                      افحص الاتصال
                    </Button>
                  </div>
                  {health ? (
                    <p
                      role="status"
                      className={cx('text-[13px]', health.surah.ok && health.ayah.ok ? 'text-primary-ink' : 'text-danger')}
                    >
                      {health.surah.ok && health.ayah.ok
                        ? 'تلاوات هذا القارئ متاحة الآن.'
                        : `تعذّر الوصول إلى ${!health.surah.ok ? 'السور الكاملة' : ''}${!health.surah.ok && !health.ayah.ok ? ' و' : ''}${!health.ayah.ok ? 'الآيات المفردة' : ''}. جرّب قارئاً آخر أو أعد الفحص لاحقاً.`}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
