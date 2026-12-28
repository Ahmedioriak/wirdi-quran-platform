import React, { useEffect, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { ALL_SURAHS, getSurahInfo, TOTAL_PAGES } from '../data/quranMeta';
import { RECITERS } from '../data/reciters';
import { audioEngine, type AudioEngineSnapshot } from '../services/audioEngine';
import { authService } from '../services/authService';
import {
  getKhatmaProgressPercent,
  khatmaService,
  TOTAL_QURAN_AYAHS,
  type FullKhatmaState,
} from '../services/khatmaService';
import { getMushafPage } from '../services/quranApi';
import { surahName } from '../lib/format';
import { Button, NumberField, Section, Sheet, toast } from './ui';

interface FullKhatmaPanelProps {
  audioSnap: AudioEngineSnapshot;
  khatma: FullKhatmaState;
  onOpenMushafPage: (page: number) => void;
}

export const FullKhatmaPanel: React.FC<FullKhatmaPanelProps> = ({
  audioSnap,
  khatma,
  onOpenMushafPage,
}) => {
  const [ayahText, setAyahText] = useState<string | null>(null);
  const [loadingText, setLoadingText] = useState(false);
  const [jumpSurah, setJumpSurah] = useState<number>(khatma.surahNumber);
  const [jumpAyah, setJumpAyah] = useState<number>(khatma.ayahNumber);
  const [confirmReset, setConfirmReset] = useState(false);

  const surahInfo = getSurahInfo(khatma.surahNumber);
  const jumpSurahInfo = getSurahInfo(jumpSurah);
  const pct = getKhatmaProgressPercent(khatma.surahNumber, khatma.ayahNumber);
  const isPlayingKhatma = audioSnap.isKhatmaMode && audioSnap.isPlaying;

  useEffect(() => {
    setJumpSurah(khatma.surahNumber);
    setJumpAyah(khatma.ayahNumber);
  }, [khatma.surahNumber, khatma.ayahNumber]);

  useEffect(() => {
    let cancelled = false;
    setLoadingText(true);
    void getMushafPage(khatma.pageNumber)
      .then((page) => {
        if (cancelled) return;
        const verse = page.verses.find(
          (v) => v.surahNumber === khatma.surahNumber && v.ayahNumber === khatma.ayahNumber,
        );
        setAyahText(verse?.textUthmani ?? null);
      })
      .catch(() => {
        if (!cancelled) setAyahText(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingText(false);
      });
    return () => {
      cancelled = true;
    };
  }, [khatma.surahNumber, khatma.ayahNumber, khatma.pageNumber]);

  const handleTogglePlay = async () => {
    if (isPlayingKhatma) {
      audioEngine.pause();
      const cur = khatmaService.getState();
      toast(`حُفظ مكان وقوفك: سورة ${surahName(cur.surahNumber)} — الآية ${cur.ayahNumber} لتكمل منها لاحقاً.`);
      return;
    }
    await audioEngine.playKhatma(khatma.surahNumber, khatma.ayahNumber);
  };

  const handlePrevAyah = async () => {
    if (audioSnap.isKhatmaMode) {
      const res = await audioEngine.prevAyah();
      toast(`رجعت إلى سورة ${surahName(res.surah)} — الآية ${res.ayah}`);
      return;
    }
    const { state, atStart } = khatmaService.stepPrevAyah();
    if (atStart) {
      toast('أنت عند أول آية في المصحف (الفاتحة: 1).');
      return;
    }
    toast(`رجعت إلى سورة ${surahName(state.surahNumber)} — الآية ${state.ayahNumber}`);
  };

  const handleNextAyah = async () => {
    if (audioSnap.isKhatmaMode) {
      const res = await audioEngine.nextAyah();
      toast(`تقدّمت إلى سورة ${surahName(res.surah)} — الآية ${res.ayah}`);
      return;
    }
    const { state, wrappedKhatma } = khatmaService.stepNextAyah();
    if (wrappedKhatma) {
      toast(`تقبّل الله! أتممت الختمة وبدأت الختمة رقم ${state.khatmaNumber}.`);
      return;
    }
    toast(`تقدّمت إلى سورة ${surahName(state.surahNumber)} — الآية ${state.ayahNumber}`);
  };

  const handleSaveManualPosition = () => {
    const saved = khatmaService.savePosition(khatma.surahNumber, khatma.ayahNumber, {
      reciterId: audioSnap.reciter.id,
    });
    authService.scheduleAutoCloudSync();
    toast(`تم حفظ موضعك عند سورة ${surahName(saved.surahNumber)} — الآية ${saved.ayahNumber} (ص ${saved.pageNumber}).`);
  };

  const handleJump = async () => {
    const clampedAyah = Math.max(1, Math.min(jumpSurahInfo.ayahCount, Math.trunc(jumpAyah || 1)));
    const saved = khatmaService.savePosition(jumpSurahInfo.number, clampedAyah, {
      reciterId: audioSnap.reciter.id,
    });
    authService.scheduleAutoCloudSync();
    if (audioSnap.isKhatmaMode && audioSnap.isPlaying) {
      await audioEngine.playKhatma(saved.surahNumber, saved.ayahNumber);
    }
    toast(`حُفظ موضع الختمة عند سورة ${surahName(saved.surahNumber)} — الآية ${saved.ayahNumber}.`);
  };

  const handleResetKhatma = () => {
    khatmaService.startNewKhatma(false);
    setConfirmReset(false);
    authService.scheduleAutoCloudSync();
    toast('بدأت الختمة من أول سورة الفاتحة (الآية 1).');
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Main Khatma Hero */}
      <section className="on-ground overflow-hidden rounded-[1.75rem] bg-ground px-5 py-6 text-on-ground shadow-float sm:px-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3 py-1 text-xs font-semibold text-accent">
            <BookMarked className="size-3.5" />
            الختمة الكاملة رقم {khatma.khatmaNumber}
            {khatma.completedKhatmas > 0 ? ` • أتممت ${khatma.completedKhatmas}` : ''}
          </span>
          <span className="inline-flex items-center gap-1 text-xs text-on-ground-2">
            <Check className="size-3.5 text-accent" />
            يحفظ موضعك تلقائياً
          </span>
        </div>

        <div className="mt-4">
          <h2 className="font-kufi text-3xl font-semibold sm:text-4xl">سورة {surahInfo.nameAr}</h2>
          <p className="tabular mt-1.5 text-sm text-on-ground-2">
            الآية <span className="font-semibold text-on-ground">{khatma.ayahNumber}</span> من {surahInfo.ayahCount}
            <span className="mx-1.5 opacity-60">•</span>
            صفحة <span className="font-semibold text-on-ground">{khatma.pageNumber}</span> من {TOTAL_PAGES}
            <span className="mx-1.5 opacity-60">•</span>
            الجزء {khatma.juzNumber} من 30
          </p>
        </div>

        {/* Full-Quran progress bar */}
        <div className="mt-4">
          <div className="tabular mb-1.5 flex items-center justify-between text-xs text-on-ground-2">
            <span>
              التقدم في المصحف: {khatma.globalAyahIndex.toLocaleString('ar-SA')} / {TOTAL_QURAN_AYAHS.toLocaleString('ar-SA')} آية
            </span>
            <span className="font-semibold text-accent">{pct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/15" dir="rtl">
            <div
              className="h-full rounded-full bg-accent transition-all duration-300"
              style={{ width: `${Math.max(1.5, pct)}%` }}
            />
          </div>
        </div>

        {/* Current Ayah Uthmani text preview */}
        <div className="mt-5 rounded-2xl bg-white/8 px-4 py-3.5">
          {loadingText ? (
            <p className="text-center text-xs text-on-ground-2">جارٍ عرض نص الآية…</p>
          ) : ayahText ? (
            <p className="font-uthmani text-center text-xl leading-[2.1] text-on-ground">
              ﴿{ayahText}﴾
            </p>
          ) : (
            <p className="text-center text-xs text-on-ground-2">
              سورة {surahInfo.nameAr} — الآية {khatma.ayahNumber} (صفحة {khatma.pageNumber})
            </p>
          )}
        </div>

        {/* Primary Play + Prev Ayah / Next Ayah Controls */}
        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-[auto_1fr_auto]">
          <Button
            variant="glass"
            size="lg"
            onClick={() => void handlePrevAyah()}
            disabled={khatma.surahNumber === 1 && khatma.ayahNumber === 1}
            icon={<ChevronRight className="size-5" />}
            className="order-2 sm:order-1"
          >
            ارجع آية
          </Button>

          <Button
            variant="accent"
            size="lg"
            onClick={() => void handleTogglePlay()}
            icon={
              isPlayingKhatma ? (
                <Pause className="size-5 fill-current" />
              ) : (
                <Play className="size-5 fill-current" />
              )
            }
            className="order-1 sm:order-2"
          >
            {isPlayingKhatma
              ? 'إيقاف مؤقت'
              : khatma.globalAyahIndex > 1
                ? 'أكمل الختمة من هنا'
                : 'ابدأ الختمة الكاملة'}
          </Button>

          <Button
            variant="glass"
            size="lg"
            onClick={() => void handleNextAyah()}
            className="order-3"
          >
            قدّم آية
            <ChevronLeft className="size-5" />
          </Button>
        </div>

        {/* Secondary actions */}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="glass"
            size="sm"
            icon={<BookOpen className="size-4" />}
            onClick={() => onOpenMushafPage(khatma.pageNumber)}
          >
            افتح صفحة {khatma.pageNumber} في المصحف
          </Button>
          <Button
            variant="glass"
            size="sm"
            icon={<Sparkles className="size-4" />}
            onClick={handleSaveManualPosition}
          >
            تأكيد حفظ الموضع
          </Button>
        </div>
      </section>

      {/* Reciter for Khatma */}
      <Section title="القارئ" hint="تغيير القارئ يحافظ على نفس السورة والآية بالضبط">
        <div className="card p-4">
          <label className="block">
            <span className="mb-2 block text-xs font-medium text-ink-2">اختر قارئ الختمة</span>
            <select
              value={audioSnap.reciter.id}
              onChange={(e) => void audioEngine.switchReciter(e.target.value)}
              className="field w-full"
            >
              {RECITERS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nameAr}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Section>

      {/* Jump to any Surah & Ayah */}
      <Section
        title="الانتقال لموضع محدد في الختمة"
        hint="إذا كنت قد بدأت ختمتك سابقاً من سورة معينة، اختر السورة والآية لتكمل منها"
      >
        <div className="card space-y-3.5 p-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-ink-2">السورة</span>
              <select
                value={jumpSurah}
                onChange={(e) => {
                  const sNum = Number(e.target.value);
                  setJumpSurah(sNum);
                  setJumpAyah(1);
                }}
                className="field w-full"
              >
                {ALL_SURAHS.map((s) => (
                  <option key={s.number} value={s.number}>
                    {s.number}. {s.nameAr} ({s.ayahCount} آية)
                  </option>
                ))}
              </select>
            </label>

            <NumberField
              label={`الآية (1–${jumpSurahInfo.ayahCount})`}
              value={jumpAyah}
              min={1}
              max={jumpSurahInfo.ayahCount}
              onChange={setJumpAyah}
            />
          </div>

          <Button variant="tonal" className="w-full" onClick={() => void handleJump()}>
            انتقل واحفظ هذا الموضع للختمة
          </Button>
        </div>
      </Section>

      {/* Reset Khatma */}
      <div className="flex justify-center pt-1">
        <Button
          variant="ghost"
          size="sm"
          icon={<RotateCcw className="size-4" />}
          onClick={() => setConfirmReset(true)}
        >
          البدء بختمة جديدة من سورة الفاتحة…
        </Button>
      </div>

      <Sheet
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="بدء ختمة جديدة من البداية؟"
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-ink-2">
            سيُعاد موضع الختمة الكاملة إلى سورة الفاتحة — الآية 1 (دون المساس بخطة وردك اليومي أو المراجعات).
          </p>
          <div className="flex flex-col gap-2">
            <Button variant="accent" size="lg" onClick={handleResetKhatma}>
              نعم، ابدأ من الفاتحة (1:1)
            </Button>
            <Button variant="outline" size="lg" onClick={() => setConfirmReset(false)}>
              إلغاء
            </Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
};
