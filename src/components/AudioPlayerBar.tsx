import React, { useState } from 'react';
import {
  BookOpen,
  Car,
  ChevronDown,
  ChevronUp,
  Headphones,
  Moon,
  Pause,
  Play,
  Radio,
  Repeat,
  SkipBack,
  SkipForward,
  WifiOff,
} from 'lucide-react';
import { RECITERS } from '../data/reciters';
import { getSurahInfo, TOTAL_PAGES } from '../data/quranMeta';
import { audioEngine, type AudioEngineSnapshot } from '../services/audioEngine';

interface AudioPlayerBarProps {
  snapshot: AudioEngineSnapshot;
  currentMushafPage: number;
  docked?: boolean;
  onJumpToAudioPage?: (page: number) => void;
  onOpenDrivingMode?: () => void;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const REPEAT_OPTIONS = [
  { value: 1, label: '1×' },
  { value: 3, label: '3×' },
  { value: 5, label: '5×' },
  { value: 10, label: '10×' },
  { value: 0, label: '∞' },
];

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];

export const AudioPlayerBar: React.FC<AudioPlayerBarProps> = ({
  snapshot,
  currentMushafPage,
  docked = false,
  onJumpToAudioPage,
  onOpenDrivingMode,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [rangeStart, setRangeStart] = useState(snapshot.rangeStartPage || currentMushafPage);
  const [rangeEnd, setRangeEnd] = useState(
    Math.min(TOTAL_PAGES, (snapshot.rangeStartPage || currentMushafPage) + 2),
  );

  const surah = getSurahInfo(snapshot.surahNumber);

  const modeLabelAr =
    snapshot.playbackMode === 'surah'
      ? 'سورة كاملة'
      : snapshot.playbackMode === 'ayah'
        ? 'آية محددة'
        : snapshot.playbackMode === 'page'
          ? 'صفحة محددة'
          : snapshot.playbackMode === 'range'
            ? `مقطع (ص ${snapshot.rangeStartPage}–${snapshot.rangeEndPage})`
            : 'تشغيل متواصل أثناء العمل';

  return (
    <div
      className={`${
        docked ? 'relative z-40 shrink-0' : 'fixed inset-x-0 bottom-0 z-40'
      } border-t border-[#d9ae4e]/25 bg-[#091e17]/95 pb-[env(safe-area-inset-bottom)] text-white shadow-[0_-8px_28px_-12px_rgba(0,0,0,0.45)] backdrop-blur-xl`}
    >
      <div className="mx-auto max-w-5xl px-3 py-1.5 sm:px-5 sm:py-2">
        {/* Status or Error Banner */}
        {snapshot.errorMessage ? (
          <div className="mb-1.5 flex items-center gap-2 rounded-xl bg-amber-500/20 px-2.5 py-1 text-[11px] text-amber-200">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>{snapshot.errorMessage}</span>
          </div>
        ) : null}

        {/* Ultra-Compact Single-Row Primary Bar (never wraps into 3 tall lines on iPhone) */}
        <div className="flex items-center justify-between gap-2">
          {/* Reciter & Current Position Info */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-extrabold text-[#f6de9b] sm:text-sm">
                {snapshot.reciter.nameAr}
              </span>
              <span className="hidden rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-100 sm:inline-block">
                {modeLabelAr}
              </span>
              {snapshot.isFromOfflineCache ? (
                <span className="hidden rounded-md bg-emerald-400/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200 sm:inline-block">
                  {snapshot.localLibraryReady && snapshot.reciter.id === 'alafasy'
                    ? 'محلي 114/114 ✓'
                    : 'دون إنترنت ✓'}
                </span>
              ) : null}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-emerald-100/80">
              <button
                type="button"
                onClick={() => onJumpToAudioPage?.(snapshot.pageNumber)}
                className="inline-flex min-w-0 items-center gap-1 truncate text-right hover:text-[#f6de9b]"
                title="الانتقال إلى صفحة المصحف المرتبطة بموضع الصوت"
              >
                <BookOpen className="h-3 w-3 shrink-0 text-[#f6de9b]" />
                <span className="truncate">
                  {surah.nameAr} • آية {snapshot.ayahNumber} • ص {snapshot.pageNumber}
                </span>
              </button>
              {snapshot.queueLength > 1 ? (
                <span className="shrink-0 text-[10px] text-[#f6de9b]">
                  ({snapshot.queueIndex + 1}/{snapshot.queueLength})
                </span>
              ) : null}
              {snapshot.repeatCount !== 1 ? (
                <span className="shrink-0 text-[10px] text-[#f6de9b]">
                  ×{snapshot.repeatCount === 0 ? '∞' : snapshot.repeatCount}
                </span>
              ) : null}
              {snapshot.sleepTimerMode !== 'off' ? (
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-white/10 px-1 py-0.5 text-[10px] font-bold text-[#f6de9b]">
                  <Moon className="h-2.5 w-2.5" />
                  <span>
                    {snapshot.sleepTimerMode === 'end_of_surah'
                      ? 'نهاية السورة'
                      : formatTime(snapshot.sleepTimerRemainingSec)}
                  </span>
                </span>
              ) : null}
            </div>
          </div>

          {/* Core Playback Controls */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => void audioEngine.prevStep()}
              className="rounded-full p-1.5 text-emerald-100 transition hover:bg-white/10"
              title="السابق"
            >
              <SkipForward className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => void audioEngine.togglePlayPause()}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#d9ae4e] text-[#0d2820] shadow-md transition hover:bg-[#e8bf63] active:scale-95 sm:h-10 sm:w-10"
              title={snapshot.isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
            >
              {snapshot.status === 'loading' ? (
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-[#0d2820] border-t-transparent" />
              ) : snapshot.isPlaying ? (
                <Pause className="h-4 w-4 fill-current sm:h-5 sm:w-5" />
              ) : (
                <Play className="h-4 w-4 fill-current sm:h-5 sm:w-5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void audioEngine.nextStep()}
              className="rounded-full p-1.5 text-emerald-100 transition hover:bg-white/10"
              title="التالي"
            >
              <SkipBack className="h-4 w-4" />
            </button>

            {/* Quick Reciter Switcher (Desktop) */}
            <select
              aria-label="تغيير القارئ دون ضياع الموضع"
              value={snapshot.reciter.id}
              onChange={(e) => void audioEngine.switchReciter(e.target.value)}
              className="hidden max-w-[160px] rounded-xl border border-white/15 bg-white/10 px-2 py-1 text-xs font-semibold text-white focus:border-[#d9ae4e] focus:outline-hidden md:block"
            >
              {RECITERS.map((r) => (
                <option key={r.id} value={r.id} className="bg-[#0d2820] text-white">
                  {r.nameAr}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-0.5 rounded-xl border border-white/15 bg-white/10 px-2 py-1 text-[11px] font-semibold text-[#f6de9b] hover:bg-white/20"
            >
              <span>خيارات</span>
              {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* Precision Custom Golden Progress Scrubber */}
        <div className="tabular-nums mt-1 flex items-center gap-2 text-[10px] text-emerald-100/70" dir="ltr">
          <span className="w-8 text-right font-medium">{formatTime(snapshot.currentTimeSec)}</span>
          <input
            type="range"
            min={0}
            max={Math.max(1, snapshot.durationSec || 1)}
            step={0.25}
            value={Math.min(snapshot.currentTimeSec, snapshot.durationSec || 1)}
            onChange={(e) => audioEngine.seekTo(Number(e.target.value))}
            aria-label="شريط تقدم التلاوة"
            className="wirdi-scrubber flex-1 cursor-pointer"
          />
          <span className="w-8 font-medium">{formatTime(snapshot.durationSec)}</span>
        </div>

        {/* Expanded Smart Controls Drawer */}
        {expanded ? (
          <div className="wirdi-sheet-enter mt-3 space-y-3 border-t border-white/15 pt-3 text-xs">
            {/* Mobile Reciter Switcher + Modes */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-emerald-100/80">تغيير القارئ (مع الحفاظ على نفس الآية والموضع):</span>
                <select
                  value={snapshot.reciter.id}
                  onChange={(e) => void audioEngine.switchReciter(e.target.value)}
                  className="rounded-xl border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white"
                >
                  {RECITERS.map((r) => (
                    <option key={r.id} value={r.id} className="bg-[#0d2820] text-white">
                      {r.nameAr} — {r.timingLabelAr}
                    </option>
                  ))}
                </select>
              </label>

              {/* Quick Playback Scope Triggers */}
              <div className="flex flex-wrap items-end gap-1.5">
                <button
                  type="button"
                  onClick={() => void audioEngine.playPage(currentMushafPage)}
                  className="rounded-xl bg-white/15 px-3 py-1.5 font-semibold hover:bg-white/25"
                >
                  تشغيل ص {currentMushafPage}
                </button>
                <button
                  type="button"
                  onClick={() => void audioEngine.playSurah(snapshot.surahNumber, { mode: 'surah' })}
                  className="rounded-xl bg-white/15 px-3 py-1.5 font-semibold hover:bg-white/25"
                >
                  السورة كاملة
                </button>
                <button
                  type="button"
                  onClick={() => void audioEngine.playSurah(snapshot.surahNumber, { mode: 'continuous' })}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#d9ae4e]/25 px-3 py-1.5 font-bold text-[#f6de9b] hover:bg-[#d9ae4e]/35"
                >
                  <Radio className="h-3.5 w-3.5" />
                  <span>تشغيل متواصل للعمل</span>
                </button>
              </div>
            </div>

            {/* Multi-page Range Playback + Repeat + Speed + Auto-Follow */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Multi-page range */}
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-white/10 px-2.5 py-1.5">
                <Headphones className="h-3.5 w-3.5 text-[#f6de9b]" />
                <span>مقطع من ص</span>
                <input
                  type="number"
                  min={1}
                  max={TOTAL_PAGES}
                  value={rangeStart}
                  onChange={(e) => setRangeStart(Number(e.target.value))}
                  className="w-12 rounded-md bg-white/15 px-1.5 py-0.5 text-center font-bold text-white"
                />
                <span>إلى ص</span>
                <input
                  type="number"
                  min={1}
                  max={TOTAL_PAGES}
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(Number(e.target.value))}
                  className="w-12 rounded-md bg-white/15 px-1.5 py-0.5 text-center font-bold text-white"
                />
                <button
                  type="button"
                  onClick={() => void audioEngine.playPageRange(rangeStart, rangeEnd)}
                  className="rounded-lg bg-[#d9ae4e] px-2.5 py-0.5 font-bold text-[#0d2820]"
                >
                  تشغيل
                </button>
              </div>

              {/* Repeat & Speed & Auto-follow */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1">
                  <Repeat className="h-3.5 w-3.5 text-[#f6de9b]" />
                  {REPEAT_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => audioEngine.setRepeatCount(opt.value)}
                      className={`rounded-lg px-2 py-1 font-bold ${
                        snapshot.repeatCount === opt.value
                          ? 'bg-[#d9ae4e] text-[#0d2820]'
                          : 'bg-white/10 text-white hover:bg-white/20'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1">
                  {SPEED_OPTIONS.map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => audioEngine.setPlaybackRate(spd)}
                      className={`rounded-lg px-2 py-1 font-mono font-bold ${
                        snapshot.playbackRate === spd
                          ? 'bg-emerald-500 text-white'
                          : 'bg-white/10 text-white hover:bg-white/20'
                      }`}
                    >
                      {spd}×
                    </button>
                  ))}
                </div>

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white/10 px-2.5 py-1">
                  <input
                    type="checkbox"
                    checked={snapshot.autoFollowMushaf}
                    onChange={(e) => audioEngine.setAutoFollowMushaf(e.target.checked)}
                    className="accent-[#d9ae4e]"
                  />
                  <span>متابعة المصحف تلقائياً</span>
                </label>
              </div>
            </div>

            {/* Smart Sleep Timer (#4) + Driving Mode (#6) */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#f6de9b]">
                  <Moon className="h-3.5 w-3.5" />
                  <span>مؤقت النوم:</span>
                </span>
                {[
                  { id: 'off', label: 'إيقاف', onClick: () => audioEngine.setSleepTimer('off') },
                  { id: '15', label: '15 د', onClick: () => audioEngine.setSleepTimer('minutes', 15) },
                  { id: '30', label: '30 د', onClick: () => audioEngine.setSleepTimer('minutes', 30) },
                  { id: 'end', label: 'نهاية السورة', onClick: () => audioEngine.setSleepTimer('end_of_surah') },
                ].map((opt) => {
                  const active =
                    (opt.id === 'off' && snapshot.sleepTimerMode === 'off') ||
                    (opt.id === 'end' && snapshot.sleepTimerMode === 'end_of_surah') ||
                    (opt.id === '15' &&
                      snapshot.sleepTimerMode === 'minutes' &&
                      snapshot.sleepTimerRemainingSec <= 15 * 60 &&
                      snapshot.sleepTimerRemainingSec > 0) ||
                    (opt.id === '30' &&
                      snapshot.sleepTimerMode === 'minutes' &&
                      snapshot.sleepTimerRemainingSec > 15 * 60);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={opt.onClick}
                      className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                        active ? 'bg-[#d9ae4e] text-[#0d2820]' : 'bg-white/10 text-white hover:bg-white/20'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {onOpenDrivingMode ? (
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    onOpenDrivingMode();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-[11px] font-bold text-[#f6de9b] hover:bg-white/25"
                >
                  <Car className="h-3.5 w-3.5" />
                  <span>وضع القيادة والمشي</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
