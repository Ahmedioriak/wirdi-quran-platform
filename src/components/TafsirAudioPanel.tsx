import React, { useMemo, useState } from 'react';
import { BookOpen, MessageSquareText, Pause, Play, Search, Sparkles, Volume2 } from 'lucide-react';
import { ALL_SURAHS, getPageForAyah, getSurahInfo } from '../data/quranMeta';
import { AUTHENTIC_ASBAB_AL_NUZUL } from '../data/asbabAlNuzul';
import {
  audioEngine,
  type AudioEngineSnapshot,
  type TafsirNarrationFrequency,
} from '../services/audioEngine';
import { surahName } from '../lib/format';
import { Button, cx, IconButton, Section, Segmented, SwitchRow, toast } from './ui';

interface TafsirAudioPanelProps {
  audioSnap: AudioEngineSnapshot;
  onOpenMushafPage: (page: number) => void;
}

const FREQ_OPTIONS: Array<{ value: TafsirNarrationFrequency; label: string }> = [
  { value: 'every_ayah', label: 'بعد كل آية' },
  { value: 'every_3_ayahs', label: 'كل 3 آيات' },
  { value: 'every_5_ayahs', label: 'كل 5 آيات' },
];

const RATE_OPTIONS = [0.9, 1, 1.15].map((v) => ({ value: v, label: <span dir="ltr">{v}×</span> }));

export const TafsirAudioPanel: React.FC<TafsirAudioPanelProps> = ({
  audioSnap,
  onOpenMushafPage,
}) => {
  const [selectedSurah, setSelectedSurah] = useState<number>(audioSnap.surahNumber || 2);
  const [selectedAyah, setSelectedAyah] = useState<number>(audioSnap.ayahNumber || 1);
  const [storyQuery, setStoryQuery] = useState('');

  const surahInfo = useMemo(() => getSurahInfo(selectedSurah), [selectedSurah]);

  const storyEntries = useMemo(() => {
    const all = Object.entries(AUTHENTIC_ASBAB_AL_NUZUL).map(([verseKey, ctx]) => {
      const [sStr, aStr] = verseKey.split(':');
      const surah = Number(sStr);
      const ayah = Number(aStr);
      return {
        verseKey,
        surah,
        ayah,
        surahNameAr: surahName(surah),
        ...ctx,
      };
    });
    const q = storyQuery.trim();
    if (!q) return all;
    return all.filter(
      (item) =>
        item.titleAr.includes(q) ||
        item.storyAr.includes(q) ||
        item.surahNameAr.includes(q) ||
        item.verseKey.includes(q),
    );
  }, [storyQuery]);

  const handlePlaySurahWithTafsir = async () => {
    const safeAyah = Math.max(1, Math.min(surahInfo.ayahCount, selectedAyah || 1));
    audioEngine.setTafsirNarrationEnabled(true);
    await audioEngine.playSurah(selectedSurah, { startAyah: safeAyah, mode: 'surah' });
    toast(`بدأ تشغيل سورة ${surahName(selectedSurah)} من الآية ${safeAyah} مع الشرح الصوتي.`);
  };

  const handlePreviewVoice = async () => {
    const safeAyah = Math.max(1, Math.min(surahInfo.ayahCount, selectedAyah || 1));
    const ok = await audioEngine.previewCurrentAyahNarration(selectedSurah, safeAyah);
    if (!ok) {
      toast('تعذر جلب التفسير حالياً، تحقق من اتصالك بالإنترنت.');
    }
  };

  const handlePlayStory = async (surah: number, ayah: number, titleAr: string) => {
    setSelectedSurah(surah);
    setSelectedAyah(ayah);
    audioEngine.setTafsirNarrationEnabled(true);
    await audioEngine.playAyah(surah, ayah);
    toast(`تشغيل الآية مع قصة: ${titleAr}`);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Dedicated Hero Card */}
      <section className="on-ground overflow-hidden rounded-[1.75rem] bg-ground p-5 text-on-ground shadow-float sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-1 text-[11px] font-medium text-accent">
              <Sparkles className="size-3.5" />
              صوت Google TTS • القرآن كاملاً (6,236 آية)
            </span>
            <h2 className="font-kufi mt-2.5 text-2xl leading-snug font-semibold sm:text-3xl">
              الاستماع مع الشرح الصوتي والقصص
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-on-ground-2">
              يقرأ القارئ الآية أو المقطع ثم يتوقف تلقائياً لينطق صوت Google TTS التفسير الميسّر وسبب النزول الموثّق، ثم
              يكمل التلاوة وحده.
            </p>
          </div>
          <span
            className={cx(
              'shrink-0 rounded-full px-3 py-1 text-xs font-semibold',
              audioSnap.tafsirNarrationEnabled
                ? 'bg-accent text-on-accent'
                : 'bg-white/12 text-on-ground-2',
            )}
          >
            {audioSnap.tafsirNarrationEnabled ? 'مفعّل' : 'متوقف'}
          </span>
        </div>

        {/* Live active narration banner */}
        {audioSnap.isNarratingTafsir && audioSnap.activeTafsirNarration ? (
          <div className="mt-4 rounded-2xl bg-white/12 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                <Volume2 className="size-4 animate-pulse" />
                {audioSnap.activeTafsirNarration.storyTitleAr ||
                  (audioSnap.activeTafsirNarration.fromAyah === audioSnap.activeTafsirNarration.toAyah
                    ? `يشرح الآية ${audioSnap.activeTafsirNarration.fromAyah}`
                    : `يشرح الآيات ${audioSnap.activeTafsirNarration.fromAyah}–${audioSnap.activeTafsirNarration.toAyah}`)}
              </span>
              <Button size="sm" variant="glass" onClick={() => audioEngine.skipCurrentNarration()}>
                تخطي الشرح
              </Button>
            </div>
            <p className="mt-2 text-sm leading-loose text-on-ground">
              {audioSnap.activeTafsirNarration.text}
            </p>
          </div>
        ) : null}

        <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto]">
          <Button
            variant="accent"
            size="lg"
            icon={
              audioSnap.isPlaying && audioSnap.tafsirNarrationEnabled ? (
                <Pause className="size-5 fill-current" />
              ) : (
                <Play className="size-5 fill-current" />
              )
            }
            onClick={() => {
              if (audioSnap.isPlaying && audioSnap.tafsirNarrationEnabled) {
                audioEngine.pause();
              } else {
                void handlePlaySurahWithTafsir();
              }
            }}
          >
            {audioSnap.isPlaying && audioSnap.tafsirNarrationEnabled
              ? 'إيقاف التلاوة والشرح'
              : `شغّل سورة ${surahName(selectedSurah)} مع الشرح`}
          </Button>
          <Button
            variant="glass"
            size="lg"
            icon={<Volume2 className="size-5" />}
            onClick={() => void handlePreviewVoice()}
          >
            جرّب صوت الشرح
          </Button>
        </div>
      </section>

      {/* Settings card */}
      <Section title="ضبط الشرح الصوتي">
        <div className="card divide-y divide-line overflow-hidden">
          <SwitchRow
            title="تفعيل الشرح الصوتي تلقائياً أثناء التلاوة"
            hint="يعمل مع ورد اليوم والمصحف والسور الكاملة ووضع القيادة"
            checked={audioSnap.tafsirNarrationEnabled}
            onChange={(v) => {
              audioEngine.setTafsirNarrationEnabled(v);
              toast(v ? 'تم تفعيل الشرح الصوتي التلقائي.' : 'تم إيقاف الشرح الصوتي التلقائي.');
            }}
          />
          <div className="space-y-4 p-4">
            <div>
              <span className="mb-2 block text-sm font-medium">متى ينطق الشرح؟</span>
              <Segmented
                label="وتيرة الشرح الصوتي"
                value={audioSnap.tafsirNarrationFrequency}
                options={FREQ_OPTIONS}
                onChange={(v) => audioEngine.setTafsirNarrationFrequency(v)}
              />
              <p className="mt-1.5 text-xs text-ink-2">
                {audioSnap.tafsirNarrationFrequency === 'every_ayah'
                  ? 'يشرح بعد كل آية مباشرة (مناسب للتدبر العميق).'
                  : audioSnap.tafsirNarrationFrequency === 'every_3_ayahs'
                    ? 'يشرح بعد كل 3 آيات مترابطة (الأفضل لفهم السياق والقصص).'
                    : 'يشرح بعد كل 5 آيات (إيقاع أسرع وأقصر).'}
              </p>
            </div>
            <div>
              <span className="mb-2 block text-sm font-medium">سرعة صوت الشرح</span>
              <Segmented
                label="سرعة صوت الشرح"
                value={audioSnap.tafsirNarrationRate}
                options={RATE_OPTIONS}
                onChange={(v) => audioEngine.setTafsirNarrationRate(v)}
              />
            </div>
          </div>
        </div>
      </Section>

      {/* Pick any Surah & Ayah from all 114 Surahs */}
      <Section title="اختر سورة وآية للبدء" hint="يدعم جميع سور القرآن الـ 114">
        <div className="card space-y-4 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_8rem]">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-ink-2">السورة</span>
              <select
                value={selectedSurah}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setSelectedSurah(next);
                  setSelectedAyah(1);
                }}
                className="field w-full"
              >
                {ALL_SURAHS.map((s) => (
                  <option key={s.number} value={s.number}>
                    {s.number}. سورة {surahName(s.number)} ({s.ayahCount} آية)
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-ink-2">من الآية</span>
              <input
                type="number"
                min={1}
                max={surahInfo.ayahCount}
                value={selectedAyah}
                onChange={(e) =>
                  setSelectedAyah(Math.max(1, Math.min(surahInfo.ayahCount, Number(e.target.value) || 1)))
                }
                className="field tabular w-full"
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button icon={<Play className="size-4 fill-current" />} onClick={() => void handlePlaySurahWithTafsir()}>
              ابدأ التلاوة مع الشرح
            </Button>
            <Button
              variant="outline"
              icon={<BookOpen className="size-4" />}
              onClick={() => onOpenMushafPage(getPageForAyah(selectedSurah, selectedAyah))}
            >
              افتح في المصحف
            </Button>
          </div>
        </div>
      </Section>

      {/* Curated Authentic Asbab Al-Nuzul & Stories Library */}
      <Section
        title="أشهر القصص وأسباب النزول الموثّقة"
        hint={`${storyEntries.length} موقفاً وقصة موثقة من الصحيحين والواحدي`}
      >
        <div className="mb-3">
          <label className="relative block">
            <Search className="pointer-events-none absolute top-1/2 start-3.5 size-4 -translate-y-1/2 text-ink-2" />
            <input
              type="search"
              value={storyQuery}
              onChange={(e) => setStoryQuery(e.target.value)}
              placeholder="ابحث في القصص (مثلاً: الكهف، القبلة، الكرسي، يونس، الفيل)…"
              className="field w-full ps-10"
            />
          </label>
        </div>

        <ul className="card divide-y divide-line overflow-hidden">
          {storyEntries.map((item) => (
            <li key={item.verseKey} className="flex items-start gap-3 p-4">
              <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-ink">
                <MessageSquareText className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <h3 className="text-sm font-semibold">{item.titleAr}</h3>
                  <span className="tabular rounded-full bg-sunken px-2 py-0.5 text-[11px] text-ink-2">
                    سورة {item.surahNameAr} • الآية {item.ayah}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-ink-2">{item.storyAr}</p>
              </div>
              <IconButton
                label={`استمع وشغّل الشرح: ${item.titleAr}`}
                onClick={() => void handlePlayStory(item.surah, item.ayah, item.titleAr)}
                className="bg-primary-soft text-primary-ink"
              >
                <Play className="size-4 fill-current" />
              </IconButton>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
};
