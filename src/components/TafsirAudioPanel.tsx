import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  HardDriveDownload,
  KeyRound,
  MessageSquareText,
  Pause,
  Play,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  ALL_SURAHS,
  getAyahKeysForHalfHizbRange,
  getPageForAyah,
  getSurahInfo,
} from '../data/quranMeta';
import { AUTHENTIC_ASBAB_AL_NUZUL } from '../data/asbabAlNuzul';
import {
  audioEngine,
  type AudioEngineSnapshot,
  type TafsirNarrationFrequency,
  type TafsirPriorityMode,
} from '../services/audioEngine';
import {
  checkServerGoogleCloudTtsStatus,
  clearOfflineTafsirCache,
  getOfflineTafsirCacheStats,
  getSavedGoogleCloudTtsKey,
  getSavedGoogleTtsVoice,
  GOOGLE_TTS_VOICES,
  saveGoogleCloudTtsKey,
  saveGoogleTtsVoice,
  tafsirNarrator,
  type BulkDownloadProgress,
  type OfflineTafsirCacheStats,
} from '../services/tafsirNarrator';
import { buildContinuousSchedule, getAllPlanData } from '../services/continuousPlan';
import { surahName } from '../lib/format';
import { Button, cx, IconButton, Progress, Section, Segmented, toast } from './ui';

interface TafsirAudioPanelProps {
  audioSnap: AudioEngineSnapshot;
  onOpenMushafPage: (page: number) => void;
}

const PRIORITY_OPTIONS: Array<{ value: TafsirPriorityMode; label: string }> = [
  { value: 'without_tafsir', label: 'بدون تفسير (تلاوة فقط)' },
  { value: 'with_tafsir', label: 'أولوية للتفسير' },
];

const FREQ_OPTIONS: Array<{ value: TafsirNarrationFrequency; label: string }> = [
  { value: 'every_ayah', label: 'بعد كل آية' },
  { value: 'every_3_ayahs', label: 'كل 3 آيات' },
  { value: 'every_5_ayahs', label: 'كل 5 آيات' },
];

const RATE_OPTIONS = [0.9, 1, 1.15].map((v) => ({ value: v, label: <span dir="ltr">{v}×</span> }));

interface AuditionVoiceItem {
  id: string;
  engine: string;
  voiceCode: string;
  company: string;
  license: string;
  nameAr: string;
  styleAr: string;
  audioUrl: string;
  sizeBytes: number;
}

interface AuditionManifest {
  sampleTitleAr: string;
  sampleTextAr: string;
  count: number;
  voices: AuditionVoiceItem[];
}

export const TafsirAudioPanel: React.FC<TafsirAudioPanelProps> = ({
  audioSnap,
  onOpenMushafPage,
}) => {
  const [selectedSurah, setSelectedSurah] = useState<number>(audioSnap.surahNumber || 2);
  const [selectedAyah, setSelectedAyah] = useState<number>(audioSnap.ayahNumber || 1);
  const [storyQuery, setStoryQuery] = useState('');
  const [selectedVoice, setSelectedVoice] = useState<string>(() => getSavedGoogleTtsVoice());
  const [cloudKeyInput, setCloudKeyInput] = useState<string>(() => getSavedGoogleCloudTtsKey());
  const [serverHasCloudKey, setServerHasCloudKey] = useState<boolean>(false);
  const [showKeyBox, setShowKeyBox] = useState<boolean>(false);
  const [auditionManifest, setAuditionManifest] = useState<AuditionManifest | null>(null);
  const [playingAuditionId, setPlayingAuditionId] = useState<string | null>(null);
  const auditionAudioRef = useRef<HTMLAudioElement | null>(null);
  const [cacheStats, setCacheStats] = useState<OfflineTafsirCacheStats>({
    browserCachedClips: 0,
    diskDownloadedAyahs: 0,
  });
  const [downloadProgress, setDownloadProgress] = useState<BulkDownloadProgress | null>(null);
  const [downloadingLabel, setDownloadingLabel] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const cloudVoicesActive = serverHasCloudKey || Boolean(cloudKeyInput.trim());
  const activeVoiceObj = useMemo(
    () => GOOGLE_TTS_VOICES.find((v) => v.id === selectedVoice) ?? GOOGLE_TTS_VOICES[0],
    [selectedVoice],
  );
  const needsCloudKey = activeVoiceObj.tier === 'cloud_hd' || activeVoiceObj.tier === 'cloud_wavenet';

  const refreshCacheStats = async () => {
    setCacheStats(await getOfflineTafsirCacheStats());
  };

  useEffect(() => {
    void refreshCacheStats();
  }, [audioSnap.isNarratingTafsir]);

  useEffect(() => {
    void checkServerGoogleCloudTtsStatus().then((st) => setServerHasCloudKey(st.googleCloudConfigured));
    void fetch('/audio/voice-auditions/manifest.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((m: AuditionManifest | null) => {
        if (m && Array.isArray(m.voices) && m.voices.length > 0) setAuditionManifest(m);
      })
      .catch(() => {});
    return () => {
      if (auditionAudioRef.current) {
        auditionAudioRef.current.pause();
        auditionAudioRef.current = null;
      }
    };
  }, []);

  const handleToggleAudition = (item: AuditionVoiceItem) => {
    audioEngine.pause();
    if (playingAuditionId === item.id) {
      auditionAudioRef.current?.pause();
      setPlayingAuditionId(null);
      return;
    }
    if (!auditionAudioRef.current) {
      auditionAudioRef.current = new Audio();
    }
    const el = auditionAudioRef.current;
    el.pause();
    el.src = item.audioUrl;
    el.onended = () => setPlayingAuditionId(null);
    el.onerror = () => {
      setPlayingAuditionId(null);
      toast('تعذر تشغيل العينة الصوتية.');
    };
    setPlayingAuditionId(item.id);
    void el.play().catch(() => {
      setPlayingAuditionId(null);
    });
  };

  const surahInfo = useMemo(() => getSurahInfo(selectedSurah), [selectedSurah]);

  const handleDownloadSelectedSurah = async () => {
    if (abortRef.current) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const label = `سورة ${surahName(selectedSurah)} (${surahInfo.ayahCount} آية)`;
    setDownloadingLabel(label);
    const ayahs = Array.from({ length: surahInfo.ayahCount }, (_, idx) => ({
      surah: selectedSurah,
      ayah: idx + 1,
    }));
    try {
      const result = await tafsirNarrator.downloadForAyahs(
        ayahs,
        (p) => setDownloadProgress(p),
        ctrl.signal,
      );
      await refreshCacheStats();
      if (ctrl.signal.aborted) {
        toast(`تم إيقاف التنزيل بعد حفظ ${result.completedAyahs} آية محلياً.`);
      } else {
        toast(`تم حفظ صوت الشرح لـ ${label} محلياً — يعمل الآن دون إنترنت.`);
      }
    } finally {
      abortRef.current = null;
      setDownloadingLabel(null);
      setDownloadProgress(null);
    }
  };

  const handleDownloadTodayWird = async () => {
    if (abortRef.current) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const data = await getAllPlanData();
      const sched = buildContinuousSchedule({
        plan: data.plan,
        cards: data.cards,
        logs: data.logs,
        liveSessionListenSec: 0,
      });
      const seg = sched.todaySegment;
      const items = getAyahKeysForHalfHizbRange(seg.startHalfHizb, seg.spanHalfHizbs);
      setDownloadingLabel(`ورد اليوم (${seg.shortCodeAr} • ${items.length} آية)`);
      const result = await tafsirNarrator.downloadForAyahs(
        items.map((i) => ({ surah: i.surah, ayah: i.ayah })),
        (p) => setDownloadProgress(p),
        ctrl.signal,
      );
      await refreshCacheStats();
      if (ctrl.signal.aborted) {
        toast(`تم إيقاف التنزيل بعد حفظ ${result.completedAyahs} آية.`);
      } else {
        toast(`تم تنزيل صوت الشرح لورد اليوم (${seg.shortCodeAr}) محلياً على جهازك.`);
      }
    } finally {
      abortRef.current = null;
      setDownloadingLabel(null);
      setDownloadProgress(null);
    }
  };

  const handleCancelDownload = () => {
    abortRef.current?.abort();
  };

  const handleClearCache = async () => {
    await clearOfflineTafsirCache();
    await refreshCacheStats();
    toast('تم مسح مقاطع الشرح المحفوظة في المتصفح.');
  };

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
    await audioEngine.playSurah(selectedSurah, {
      startAyah: safeAyah,
      mode: 'surah',
      withTafsirForSession: true,
    });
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
    await audioEngine.playAyah(surah, ayah, { withTafsirForSession: true });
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
              صوت فهد — كويتي واضح • القرآن كاملاً (6,236 آية)
            </span>
            <h2 className="font-kufi mt-2.5 text-2xl leading-snug font-semibold sm:text-3xl">
              الاستماع مع الشرح الصوتي والقصص
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-on-ground-2">
              يقرأ القارئ الآية أو المقطع ثم يتوقف تلقائياً لينطق {activeVoiceObj.labelAr.split('(')[0].trim()} التفسير
              الميسّر وسبب النزول الموثّق، ثم يكمل التلاوة وحده.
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

      {/* Voice Audition Studio: compare real samples across Microsoft Neural, Google TTS, and Open-Source Piper */}
      {auditionManifest && auditionManifest.voices.length > 0 ? (
        <Section
          title="مختبر مقارنة الأصوات (اسمع واختر لمشروعك)"
          hint={`${auditionManifest.voices.length} أصوات حقيقية تقرأ نفس النص: ${auditionManifest.sampleTitleAr}`}
        >
          <ul className="card divide-y divide-line overflow-hidden">
            {auditionManifest.voices.map((v) => {
              const isPlaying = playingAuditionId === v.id;
              return (
                <li
                  key={v.id}
                  className={cx('flex items-start gap-3 p-4 transition-colors', isPlaying && 'bg-primary-soft')}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleAudition(v)}
                    aria-label={isPlaying ? `إيقاف عينة ${v.nameAr}` : `استمع لعينة ${v.nameAr}`}
                    className={cx(
                      'mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full',
                      isPlaying ? 'bg-primary text-on-primary' : 'bg-primary-soft text-primary-ink',
                    )}
                  >
                    {isPlaying ? <Pause className="size-4 fill-current" /> : <Play className="size-4 fill-current" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h3 className="text-sm font-semibold">{v.nameAr}</h3>
                      <span className="rounded-full bg-sunken px-2 py-0.5 text-[10px] font-medium text-ink-2">
                        {v.company}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-2">{v.styleAr}</p>
                    <p className="mt-0.5 text-[11px] text-primary-ink">{v.license}</p>
                  </div>
                  {GOOGLE_TTS_VOICES.some((opt) => opt.id === v.voiceCode) ? (
                    <Button
                      size="sm"
                      variant={selectedVoice === v.voiceCode ? 'primary' : 'outline'}
                      onClick={() => {
                        setSelectedVoice(v.voiceCode);
                        saveGoogleTtsVoice(v.voiceCode);
                        toast(`تم اعتماد ${v.nameAr} كصوت للشرح في المشروع.`);
                      }}
                    >
                      {selectedVoice === v.voiceCode ? 'معتمد ✓' : 'اعتماد'}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}

      {/* Settings card */}
      <Section title="ضبط أولوية الشرح الصوتي">
        <div className="card divide-y divide-line overflow-hidden">
          <div className="space-y-2 p-4">
            <span className="block text-sm font-medium">الأولوية الافتراضية عند تشغيل القرآن</span>
            <Segmented
              label="أولوية التفسير الصوتي"
              value={audioSnap.tafsirPriorityMode}
              options={PRIORITY_OPTIONS}
              onChange={(mode) => {
                audioEngine.setTafsirPriorityMode(mode);
                toast(
                  mode === 'with_tafsir'
                    ? 'الأولوية الآن: تشغيل التفسير الصوتي تلقائياً مع التلاوة.'
                    : 'الأولوية الآن: تلاوة فقط بدون تفسير تلقائي.',
                );
              }}
            />
            <p className="text-xs leading-relaxed text-ink-2">
              {audioSnap.tafsirPriorityMode === 'with_tafsir'
                ? 'سيشتغل الشرح الصوتي تلقائياً مع الورد والختمة والمصحف.'
                : 'لن يشتغل الشرح الصوتي أثناء الورد أو الختمة إلا إذا ضغطت بنفسك على زر التشغيل مع الشرح في هذا القسم.'}
            </p>
          </div>
          <div className="space-y-4 p-4">
            {/* Voice Selector (Default: فهد — كويتي واضح ar-KW-FahedNeural) */}
            <div>
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <label htmlFor="google-tts-voice-select" className="text-sm font-medium">
                  صوت الشرح الصوتي
                </label>
                <span className="text-[11px] font-medium text-primary-ink">
                  {activeVoiceObj.tier === 'ms_neural'
                    ? 'Neural جاهز مجاناً ✓'
                    : needsCloudKey
                      ? cloudVoicesActive
                        ? 'Google Cloud مفعّل ✓'
                        : 'يتطلب مفتاح Cloud'
                      : 'جاهز مجاناً ✓'}
                </span>
              </div>
              <select
                id="google-tts-voice-select"
                value={selectedVoice}
                onChange={(e) => {
                  const next = e.target.value;
                  setSelectedVoice(next);
                  saveGoogleTtsVoice(next);
                  const opt = GOOGLE_TTS_VOICES.find((v) => v.id === next);
                  if (opt && (opt.tier === 'cloud_hd' || opt.tier === 'cloud_wavenet') && !cloudVoicesActive) {
                    setShowKeyBox(true);
                    toast('تم حفظ اختيار الصوت — أضف مفتاح Google Cloud TTS لتفعيل هذا الصوت.');
                  } else {
                    toast(`تم اعتماد ${opt?.labelAr || 'صوت الشرح'}.`);
                  }
                }}
                className="field w-full"
              >
                {GOOGLE_TTS_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.labelAr}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-2">
                {activeVoiceObj.hintAr}
                {needsCloudKey && !cloudVoicesActive ? (
                  <>
                    {' '}
                    —{' '}
                    <button
                      type="button"
                      onClick={() => setShowKeyBox((v) => !v)}
                      className="font-medium text-primary-ink underline underline-offset-2"
                    >
                      أضف مفتاح Google Cloud لتفعيله
                    </button>
                  </>
                ) : null}
              </p>

              {showKeyBox || (needsCloudKey && !cloudVoicesActive) ? (
                <div className="mt-3 space-y-2 rounded-2xl bg-canvas p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                      <KeyRound className="size-3.5 text-primary" />
                      مفتاح Google Cloud Text-to-Speech API
                    </span>
                    {showKeyBox ? (
                      <button
                        type="button"
                        onClick={() => setShowKeyBox(false)}
                        className="text-xs text-ink-2 hover:text-ink"
                      >
                        إخفاء
                      </button>
                    ) : null}
                  </div>
                  <p className="text-[11px] leading-relaxed text-ink-2">
                    يُحفظ في جهازك فقط (أو أضفه في Vercel باسم <code>GOOGLE_TTS_API_KEY</code>) لتفعيل جميع أصوات
                    Google الطبيعية (Chirp 3 HD وWaveNet — مليون حرف مجاناً شهرياً). وبدونه يعمل صوت Google المجاني
                    تلقائياً.
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      dir="ltr"
                      value={cloudKeyInput}
                      onChange={(e) => setCloudKeyInput(e.target.value)}
                      placeholder="AIzaSy..."
                      aria-label="مفتاح Google Cloud TTS API"
                      className="field min-w-0 flex-1 text-xs"
                    />
                    <Button
                      size="sm"
                      onClick={() => {
                        saveGoogleCloudTtsKey(cloudKeyInput);
                        toast(
                          cloudKeyInput.trim()
                            ? 'تم حفظ مفتاح Google Cloud TTS — جرّب صوت الشرح الآن!'
                            : 'تم مسح المفتاح والعودة لصوت Google المجاني.',
                        );
                      }}
                    >
                      حفظ
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>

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

      {/* Offline Local Storage & 1-Tap Downloader */}
      <Section
        title="حفظ صوت الشرح محلياً (دون إنترنت)"
        hint="كل آية تسمعها تُحفظ تلقائياً في جهازك للأبد، أو نزّل سورة/ورد اليوم بضغطة واحدة"
      >
        <div className="card space-y-4 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary-ink">
                <HardDriveDownload className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">مكتبة الشرح المحلية على جهازك</p>
                <p className="tabular mt-0.5 text-xs leading-relaxed text-ink-2">
                  محفوظ في المتصفح: <strong className="text-ink">{cacheStats.browserCachedClips}</strong> مقطع صوتي
                  {cacheStats.diskDownloadedAyahs > 0 ? (
                    <>
                      {' '}
                      • مكتبة القرص المحلية:{' '}
                      <strong className="text-primary-ink">{cacheStats.diskDownloadedAyahs} آية جاهزة</strong>
                    </>
                  ) : null}
                </p>
              </div>
            </div>
            {cacheStats.browserCachedClips > 0 && !downloadingLabel ? (
              <IconButton label="مسح الكاش المحفوظ" onClick={() => void handleClearCache()}>
                <Trash2 className="size-4" />
              </IconButton>
            ) : null}
          </div>

          {downloadingLabel && downloadProgress ? (
            <div className="space-y-2 rounded-2xl bg-canvas p-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium">جارٍ تنزيل {downloadingLabel}…</span>
                <button
                  type="button"
                  onClick={handleCancelDownload}
                  className="inline-flex items-center gap-1 rounded-full bg-sunken px-2.5 py-0.5 font-medium text-ink hover:bg-line"
                >
                  <X className="size-3.5" />
                  إيقاف
                </button>
              </div>
              <Progress
                value={
                  downloadProgress.totalAyahs > 0
                    ? Math.round((downloadProgress.completedAyahs / downloadProgress.totalAyahs) * 100)
                    : 0
                }
                label={`تنزيل ${downloadingLabel}`}
              />
              <p className="tabular text-[11px] text-ink-2">
                {downloadProgress.completedAyahs} من {downloadProgress.totalAyahs} آية ({downloadProgress.cachedClips}{' '}
                ملف صوتي محفوظ)
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="tonal"
                size="sm"
                icon={<Download className="size-4" />}
                onClick={() => void handleDownloadTodayWird()}
              >
                نزّل صوت الشرح لورد اليوم
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={<Download className="size-4" />}
                onClick={() => void handleDownloadSelectedSurah()}
              >
                نزّل سورة {surahName(selectedSurah)} كاملة ({surahInfo.ayahCount} آية)
              </Button>
            </div>
          )}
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
