import React, { useEffect } from 'react';
import { Car, Pause, Play, RotateCcw, SkipBack, X } from 'lucide-react';
import { getSurahInfo } from '../data/quranMeta';
import { audioEngine, type AudioEngineSnapshot } from '../services/audioEngine';

interface DrivingModeModalProps {
  open: boolean;
  onClose: () => void;
  snapshot: AudioEngineSnapshot;
}

/**
 * Safe, zero-reading Driving & Walking Mode ("وضع القيادة والمشي")
 * with only 3 giant thumb-friendly buttons for effortless control in the car or on a walk.
 */
export const DrivingModeModal: React.FC<DrivingModeModalProps> = ({ open, onClose, snapshot }) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const surah = getSurahInfo(snapshot.surahNumber);

  return (
    <div
      className="wirdi-sheet-enter fixed inset-0 z-50 flex flex-col justify-between bg-[#071511] px-5 pt-[calc(env(safe-area-inset-top)+1.25rem)] pb-[calc(env(safe-area-inset-bottom)+1.5rem)] text-white"
      role="dialog"
      aria-modal="true"
      aria-label="وضع القيادة والمشي"
    >
      {/* Top Bar */}
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-extrabold text-[#f6de9b]">
          <Car className="h-4 w-4" />
          <span>وضع القيادة والمشي</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-2xl bg-white/15 px-4 py-2 text-sm font-extrabold text-white hover:bg-white/25"
        >
          <X className="h-5 w-5" />
          <span>إغلاق</span>
        </button>
      </div>

      {/* Center Recitation Info */}
      <div className="mx-auto flex w-full max-w-md flex-col items-center text-center">
        <span className="rounded-full bg-[#d9ae4e]/20 px-4 py-1 text-sm font-bold text-[#f6de9b]">
          الشيخ {snapshot.reciter.nameAr}
        </span>
        <h2 className="mt-4 text-3xl font-extrabold text-white sm:text-4xl">سورة {surah.nameAr}</h2>
        <p className="mt-2 text-lg font-semibold text-emerald-100/80">
          الآية {snapshot.ayahNumber} • صفحة {snapshot.pageNumber}
        </p>
        {snapshot.sleepTimerMode !== 'off' ? (
          <p className="mt-2 rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-[#f6de9b]">
            {snapshot.sleepTimerMode === 'end_of_surah'
              ? 'مؤقت النوم: نهاية السورة'
              : `مؤقت النوم: متبقي ${Math.ceil(snapshot.sleepTimerRemainingSec / 60)} د`}
          </p>
        ) : null}
      </div>

      {/* ONLY 3 Giant Controls */}
      <div className="mx-auto flex w-full max-w-md flex-col gap-4">
        {/* Giant Play / Pause */}
        <button
          type="button"
          onClick={() => void audioEngine.togglePlayPause()}
          className="flex h-28 w-full items-center justify-center gap-3 rounded-3xl bg-[#d9ae4e] text-2xl font-extrabold text-[#0a211a] shadow-2xl transition active:scale-97"
        >
          {snapshot.isPlaying ? (
            <>
              <Pause className="h-10 w-10 fill-current" />
              <span>إيقاف مؤقت</span>
            </>
          ) : (
            <>
              <Play className="h-10 w-10 fill-current" />
              <span>تشغيل التلاوة</span>
            </>
          )}
        </button>

        {/* Bottom 2 Giant Side-by-Side Buttons */}
        <div className="grid grid-cols-2 gap-3.5">
          <button
            type="button"
            onClick={() => {
              if (snapshot.currentTimeSec > 4) {
                audioEngine.seekBy(-10);
              } else {
                void audioEngine.prevStep();
              }
            }}
            className="flex h-24 flex-col items-center justify-center gap-1.5 rounded-3xl border border-white/15 bg-white/10 text-base font-extrabold text-white transition active:scale-97"
          >
            <RotateCcw className="h-7 w-7 text-[#f6de9b]" />
            <span>إعادة آخر آية</span>
          </button>

          <button
            type="button"
            onClick={() => void audioEngine.nextStep()}
            className="flex h-24 flex-col items-center justify-center gap-1.5 rounded-3xl border border-white/15 bg-white/10 text-base font-extrabold text-white transition active:scale-97"
          >
            <SkipBack className="h-7 w-7 text-[#f6de9b]" />
            <span>المقطع التالي</span>
          </button>
        </div>
      </div>
    </div>
  );
};
