import React, { useEffect, useRef } from 'react';
import { Pause, Play, Repeat, RotateCcw, SkipForward, Volume2, X } from 'lucide-react';
import {
  audioEngine,
  formatCompletedRoundsAr,
  type AudioEngineSnapshot,
} from '../services/audioEngine';
import { countAr, MINUTES, surahName } from '../lib/format';

interface DrivingModeModalProps {
  open: boolean;
  onClose: () => void;
  snapshot: AudioEngineSnapshot;
}

/** Three controls large enough to hit without looking. Nothing here needs reading. */
export const DrivingModeModal: React.FC<DrivingModeModalProps> = ({ open, onClose, snapshot }) => {
  const ref = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label="وضع القيادة"
      className="on-ground fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-[#061f19] text-white"
    >
      {open ? (
        <div className="mx-auto flex h-full max-w-lg flex-col gap-4 px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          <div className="flex items-center justify-between">
            <span className="text-base font-medium text-on-ground-2">وضع القيادة</span>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-14 items-center gap-2 rounded-2xl bg-white/12 px-5 text-base font-medium hover:bg-white/20"
            >
              <X className="size-6" />
              إغلاق
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col items-center justify-center text-center">
            {snapshot.activeWirdLabelAr ? (
              <div className="tabular mb-4 inline-flex flex-col items-center gap-1 rounded-2xl bg-white/10 px-4 py-2.5">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent">
                  <Repeat className="size-4" />
                  ورد اليوم: {snapshot.activeWirdLabelAr} • الجولة {snapshot.currentRepeatIteration}
                </span>
                <span className="text-xs text-on-ground-2">
                  {snapshot.completedSegmentRounds === 0
                    ? 'يعيد ورد اليوم تلقائياً بعد الانتهاء'
                    : `${formatCompletedRoundsAr(snapshot.completedSegmentRounds)} — يعيد الورد الآن`}
                </span>
              </div>
            ) : null}
            <p className="font-kufi text-5xl leading-tight font-semibold">{surahName(snapshot.surahNumber)}</p>
            <p className="tabular mt-3 text-xl text-on-ground-2">الآية {snapshot.ayahNumber}</p>
            {snapshot.isNarratingTafsir && snapshot.activeTafsirNarration ? (
              <div className="mt-4 w-full max-w-md rounded-2xl bg-white/12 px-4 py-3 text-start">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-accent">
                  <span className="inline-flex items-center gap-1.5">
                    <Volume2 className="size-4 animate-pulse" />
                    {snapshot.activeTafsirNarration.storyTitleAr ||
                      `يشرح الآية ${snapshot.activeTafsirNarration.fromAyah}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => audioEngine.skipCurrentNarration()}
                    className="rounded-full bg-white/15 px-3 py-1 text-white"
                  >
                    تخطي الشرح
                  </button>
                </div>
                <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-white/90">
                  {snapshot.activeTafsirNarration.text}
                </p>
              </div>
            ) : null}
            {snapshot.sleepTimerMode !== 'off' ? (
              <p className="tabular mt-2 text-base text-accent">
                {snapshot.sleepTimerMode === 'end_of_surah'
                  ? 'تتوقف التلاوة آخر السورة'
                  : `بقي ${countAr(Math.ceil(snapshot.sleepTimerRemainingSec / 60), MINUTES)} على التوقف`}
              </p>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => void audioEngine.togglePlayPause()}
            className="flex h-[30dvh] min-h-36 w-full flex-col items-center justify-center gap-3 rounded-[2rem] bg-accent text-3xl font-semibold text-on-accent"
          >
            {snapshot.isPlaying ? <Pause className="size-16 fill-current" /> : <Play className="size-16 fill-current" />}
            {snapshot.isPlaying ? 'إيقاف' : 'تشغيل'}
          </button>

          <div className="grid grid-cols-2 gap-4" dir="ltr">
            <button
              type="button"
              dir="rtl"
              onClick={() => {
                if (snapshot.currentTimeSec > 4) audioEngine.seekBy(-10);
                else void audioEngine.prevStep();
              }}
              className="flex h-32 flex-col items-center justify-center gap-2 rounded-[2rem] bg-white/10 text-xl font-medium"
            >
              <RotateCcw className="size-10" />
              أعد الآية
            </button>
            <button
              type="button"
              dir="rtl"
              onClick={() => void audioEngine.nextStep()}
              className="flex h-32 flex-col items-center justify-center gap-2 rounded-[2rem] bg-white/10 text-xl font-medium"
            >
              <SkipForward className="size-10" />
              التالي
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
};
