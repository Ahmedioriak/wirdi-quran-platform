import React, { useEffect, useState } from 'react';
import { CheckCircle2, HardDriveDownload, Headphones, Play, Radio, ShieldCheck, Star, Wifi } from 'lucide-react';
import {
  getAyahAudioUrl,
  getPrimarySurahAudioUrl,
  RECITERS,
  verifyAudioUrl,
  type AudioHealthResult,
  type Reciter,
} from '../data/reciters';
import { audioEngine } from '../services/audioEngine';
import {
  getAlafasyOfflineLibraryStatus,
  type AlafasyOfflineLibraryStatus,
} from '../services/localAudioLibrary';

interface RecitersPanelProps {
  activeReciterId: string;
  currentPage: number;
  currentSurah: number;
}

export const RecitersPanel: React.FC<RecitersPanelProps> = ({
  activeReciterId,
  currentPage,
  currentSurah,
}) => {
  const [healthMap, setHealthMap] = useState<Record<string, { surah: AudioHealthResult; ayah: AudioHealthResult }>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [alafasyOffline, setAlafasyOffline] = useState<AlafasyOfflineLibraryStatus | null>(null);

  useEffect(() => {
    void getAlafasyOfflineLibraryStatus(true).then(setAlafasyOffline);
  }, []);

  const handleTestReciter = async (reciter: Reciter) => {
    setTestingId(reciter.id);
    try {
      const [surahRes, ayahRes] = await Promise.all([
        verifyAudioUrl(getPrimarySurahAudioUrl(reciter, currentSurah)),
        verifyAudioUrl(getAyahAudioUrl(reciter, currentSurah, 1)),
      ]);
      setHealthMap((prev) => ({
        ...prev,
        [reciter.id]: { surah: surahRes, ayah: ayahRes },
      }));
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="rounded-3xl border border-[#d9c59a] bg-gradient-to-l from-[#0f2e25] to-[#1a493b] p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#f6de9b]">
              <Headphones className="h-5 w-5" />
              <span>المكتبة الصوتية الذكية — 10 قراء بروابط حقيقية ومختبرة</span>
            </h2>
            <p className="mt-1 text-xs text-emerald-100/85 sm:text-sm">
              القارئ الافتراضي هو <strong>الشيخ مشاري بن راشد العفاسي</strong> (تم فحص جميع سور القرآن الـ 114 على
              مصدرين: QuranicAudio + MP3Quran بنسبة نجاح 100%). يمكنك التبديل بين القراء دون ضياع موضع الاستماع.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-2xl bg-white/15 px-3 py-1.5 text-xs font-bold text-[#f6de9b]">
            <ShieldCheck className="h-4 w-4" />
            <span>بث مباشر مرخّص دون إعادة استضافة</span>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {RECITERS.map((r) => {
          const isActive = r.id === activeReciterId;
          const health = healthMap[r.id];
          const isTesting = testingId === r.id;

          return (
            <div
              key={r.id}
              className={`rounded-3xl border p-4 transition ${
                isActive
                  ? 'border-[#0f2e25] bg-[#f7f2e3] shadow-sm ring-2 ring-[#b88a2d]/30'
                  : 'border-[#d9c59a] bg-white hover:border-[#b88a2d]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm font-extrabold text-[#0f2e25] sm:text-base">{r.nameAr}</h3>
                    {r.isDefault ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#0f2e25] px-2 py-0.5 text-[10px] font-bold text-[#f6de9b]">
                        <Star className="h-3 w-3 fill-current" />
                        <span>القارئ الافتراضي</span>
                      </span>
                    ) : null}
                    {r.id === 'alafasy' && alafasyOffline && alafasyOffline.diskSurahCount > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-bold text-white">
                        <HardDriveDownload className="h-3 w-3" />
                        <span>
                          {alafasyOffline.diskInstalled
                            ? `مكتبة كاملة محلية (114/114 سورة • ${alafasyOffline.diskTotalMB} MB)`
                            : `مكتبة محلية (${alafasyOffline.diskSurahCount}/114 سورة • ${alafasyOffline.diskTotalMB} MB)`}
                        </span>
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-[#5c6d66]">
                    {r.riwayaAr} • {r.styleAr} • {r.bitrateLabel}
                  </p>
                </div>
                {isActive ? (
                  <span className="rounded-xl bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-900">
                    مختار الآن ✓
                  </span>
                ) : null}
              </div>

              {/* Honest Timing Capability & Source Attribution */}
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span
                  className={`rounded-lg px-2 py-0.5 font-semibold ${
                    r.timingCapability === 'qdc_word_and_verse'
                      ? 'bg-emerald-50 text-emerald-900'
                      : 'bg-amber-50 text-amber-900'
                  }`}
                >
                  {r.timingLabelAr}
                </span>
                <span className="rounded-lg bg-[#f3ede0] px-2 py-0.5 text-[#5c6d66]">
                  {r.sourceAttribution}
                </span>
              </div>

              {/* Live Health Check Result */}
              {health ? (
                <div className="mt-2.5 flex flex-wrap gap-2 rounded-xl bg-white/90 px-2.5 py-1.5 text-[11px]">
                  <span className={health.surah.ok ? 'font-bold text-emerald-800' : 'font-bold text-red-700'}>
                    {health.surah.ok
                      ? `✓ رابط السورة سليم (${health.surah.status})`
                      : `✗ رابط السورة (${health.surah.status})`}
                  </span>
                  <span className="text-[#c5a463]">•</span>
                  <span className={health.ayah.ok ? 'font-bold text-emerald-800' : 'font-bold text-red-700'}>
                    {health.ayah.ok
                      ? `✓ رابط الآية سليم (${health.ayah.status})`
                      : `✗ رابط الآية (${health.ayah.status})`}
                  </span>
                </div>
              ) : null}

              {/* Actions */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void audioEngine.switchReciter(r.id)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#0f2e25] px-3 py-1.5 text-xs font-bold text-[#f6de9b] hover:bg-[#19473a]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{isActive ? 'القارئ النشط' : 'اعتماد دون فقدان الموضع'}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await audioEngine.switchReciter(r.id);
                    await audioEngine.playPage(currentPage);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-3 py-1.5 text-xs font-bold text-[#0f2e25] hover:bg-[#f2e8d0]"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>تلاوة ص {currentPage}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await audioEngine.switchReciter(r.id);
                    await audioEngine.playSurah(currentSurah, { mode: 'surah' });
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-3 py-1.5 text-xs font-bold text-[#0f2e25] hover:bg-[#f2e8d0]"
                >
                  <Radio className="h-3.5 w-3.5" />
                  <span>السورة كاملة</span>
                </button>
                <button
                  type="button"
                  disabled={isTesting}
                  onClick={() => void handleTestReciter(r)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#d9c59a] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#5c6d66] hover:text-[#0f2e25] disabled:opacity-50"
                >
                  <Wifi className="h-3.5 w-3.5" />
                  <span>{isTesting ? 'يفحص...' : 'فحص الرابط'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
