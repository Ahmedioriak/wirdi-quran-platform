import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BookOpen,
  BookOpenText,
  CalendarDays,
  HardDriveDownload,
  Headphones,
  Home,
  Minimize2,
  Moon,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import { db, getKV, setKV, type UserSettingsRecord } from './db/wirdiDb';
import { audioEngine, type AudioEngineSnapshot } from './services/audioEngine';
import {
  DEFAULT_REMINDER_CONFIG,
  getDueTaskReminders,
  markSlotsNotifiedToday,
  normalizeReminderConfig,
  playGentleReminderChime,
  sendLocalNotification,
  type ReminderConfig,
} from './services/reminderService';
import {
  buildContinuousSchedule,
  getAllPlanData,
  type DailySlotTask,
} from './services/continuousPlan';
import {
  hydrateMemoryFromDb,
  readMemorySync,
  saveMemoryPatch,
  type WirdiMemoryState,
} from './services/memoryService';
import { MushafView } from './components/MushafView';
import { HomeDashboard } from './components/HomeDashboard';
import { SchedulePanel } from './components/SchedulePanel';
import { AudioPlayerBar } from './components/AudioPlayerBar';
import { WirdAndSrsPanel } from './components/WirdAndSrsPanel';
import { RecitersPanel } from './components/RecitersPanel';
import { VerifierPanel } from './components/VerifierPanel';
import { SyncOfflinePanel } from './components/SyncOfflinePanel';
import { SearchModal } from './components/SearchModal';
import { DrivingModeModal } from './components/DrivingModeModal';
import { wakeLockManager } from './services/wakeLockService';

type MainTabId = 'home' | 'mushaf' | 'schedule' | 'more';
type MoreSubTabId = 'reciters' | 'srs' | 'offline' | 'verifier';
type ThemeMode = 'light' | 'sepia' | 'dark';

const LS_THEME_KEY = 'wirdi_theme_v1';

function readThemeSync(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const raw = window.localStorage.getItem(LS_THEME_KEY);
    if (raw === 'dark' || raw === 'sepia' || raw === 'light') return raw;
    return 'light';
  } catch {
    return 'light';
  }
}

const DEFAULT_SETTINGS: UserSettingsRecord = {
  key: 'main',
  fontMode: 'qcf_v2',
  fontScale: 1,
  dailyGoalPages: 5,
  reminder: DEFAULT_REMINDER_CONFIG,
  focusMode: false,
  hideTextForRecitation: false,
  themeMode: 'light',
  deviceId: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'wirdi-device',
  lastSyncedAt: null,
};

export function App() {
  const initialMemory = readMemorySync();
  const [memory, setMemory] = useState<WirdiMemoryState>(initialMemory);
  const [mainTab, setMainTab] = useState<MainTabId>(initialMemory.lastTab || 'home');
  const [moreTab, setMoreTab] = useState<MoreSubTabId>('reciters');
  const [currentPage, setCurrentPage] = useState<number>(initialMemory.lastPage || 2);
  const [audioSnap, setAudioSnap] = useState<AudioEngineSnapshot>(() => audioEngine.getSnapshot());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => readThemeSync());
  const [settings, setSettings] = useState<UserSettingsRecord>(() => ({
    ...DEFAULT_SETTINGS,
    themeMode: readThemeSync(),
  }));
  const [searchOpen, setSearchOpen] = useState(false);
  const [drivingModeOpen, setDrivingModeOpen] = useState(false);
  const [dueCount, setDueCount] = useState(0);
  const [reminderBanner, setReminderBanner] = useState<{
    message: string;
    task?: DailySlotTask;
  } | null>(null);
  const [planRefreshSignal, setPlanRefreshSignal] = useState(0);

  const selectTab = useCallback((tab: MainTabId) => {
    setMainTab(tab);
    setMemory(saveMemoryPatch({ lastTab: tab }));
  }, []);

  const changePageWithMemory = useCallback((page: number) => {
    setCurrentPage(page);
    setMemory(saveMemoryPatch({ lastPage: page }));
  }, []);

  useEffect(() => {
    const unsub = audioEngine.subscribe((snap) => {
      setAudioSnap(snap);
      if (snap.isPlaying) {
        setMemory((prev) =>
          prev.lastPage === snap.pageNumber && prev.lastAyah === snap.ayahNumber && prev.lastSurah === snap.surahNumber
            ? prev
            : {
                ...prev,
                lastPage: snap.pageNumber,
                lastSurah: snap.surahNumber,
                lastAyah: snap.ayahNumber,
                lastVerseKey: `${snap.surahNumber}:${snap.ayahNumber}`,
                lastReciterId: snap.reciter.id,
              },
        );
      }
    });

    async function hydrate() {
      const [dbMemory, savedPlayer, savedSettings, dueCards] = await Promise.all([
        hydrateMemoryFromDb(),
        audioEngine.restorePersistedState(),
        getKV<UserSettingsRecord>('settings'),
        db.srsCards.where('dueAt').belowOrEqual(Date.now()).count(),
      ]);
      if (dbMemory.updatedAt > 0) {
        setMemory(dbMemory);
        setCurrentPage(dbMemory.lastPage);
      } else if (savedPlayer?.pageNumber) {
        setCurrentPage(savedPlayer.pageNumber);
        setMemory(
          saveMemoryPatch({
            lastPage: savedPlayer.pageNumber,
            lastSurah: savedPlayer.surahNumber,
            lastAyah: savedPlayer.ayahNumber,
            lastReciterId: savedPlayer.reciterId,
          }),
        );
      }
      if (savedSettings) {
        setSettings({
          ...DEFAULT_SETTINGS,
          ...savedSettings,
          reminder: normalizeReminderConfig(savedSettings.reminder),
        });
        if (
          savedSettings.themeMode === 'dark' ||
          savedSettings.themeMode === 'sepia' ||
          savedSettings.themeMode === 'light'
        ) {
          const localTheme = typeof window !== 'undefined' ? window.localStorage.getItem(LS_THEME_KEY) : null;
          if (!localTheme) {
            setThemeMode(savedSettings.themeMode);
          }
        }
      }
      setDueCount(dueCards);
    }

    void hydrate();
    return unsub;
  }, []);

  useEffect(() => {
    if (audioSnap.autoFollowMushaf && audioSnap.isPlaying && audioSnap.pageNumber !== currentPage) {
      changePageWithMemory(audioSnap.pageNumber);
    }
  }, [audioSnap.autoFollowMushaf, audioSnap.isPlaying, audioSnap.pageNumber, currentPage, changePageWithMemory]);

  useEffect(() => {
    let cancelled = false;
    const checkReminders = async () => {
      const [due, planData] = await Promise.all([
        db.srsCards.where('dueAt').belowOrEqual(Date.now()).count(),
        getAllPlanData(),
      ]);
      if (cancelled) return;
      setDueCount(due);

      const normalized = normalizeReminderConfig(settings.reminder);
      if (!normalized.enabled) return;

      const schedule = buildContinuousSchedule({
        plan: planData.plan,
        cards: planData.cards,
        logs: planData.logs,
        liveSessionListenSec: 0,
      });
      const dueTasks = getDueTaskReminders(normalized, schedule.dailySlotTasks, new Date());
      if (dueTasks.length > 0) {
        const firstDue = dueTasks[0];
        const title = `تنبيه وِردي — ${firstDue.task.slotLabelAr} (${firstDue.formattedTimeAr})`;
        const body = `${firstDue.task.title} • ص ${firstDue.task.startPage}–${firstDue.task.endPage}`;
        setReminderBanner({ message: `${firstDue.task.slotLabelAr}: ${firstDue.task.title}`, task: firstDue.task });
        sendLocalNotification(title, body, `wirdi-slot-${firstDue.task.slotId}`);
        if (normalized.soundEnabled) {
          playGentleReminderChime();
        }
        const updatedReminder = markSlotsNotifiedToday(
          normalized,
          dueTasks.map((d) => d.task.slotId),
          new Date(),
        );
        const nextSettings = { ...settings, reminder: updatedReminder };
        setSettings(nextSettings);
        void setKV('settings', nextSettings);
      }
    };

    void checkReminders();
    const interval = setInterval(() => void checkReminders(), 30_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [settings]);

  useEffect(() => {
    const isDark = themeMode === 'dark';
    const isSepia = themeMode === 'sepia';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.classList.toggle('sepia', isSepia);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#071410' : isSepia ? '#2b1e10' : '#0f2e25');
    }
    try {
      window.localStorage.setItem(LS_THEME_KEY, themeMode);
    } catch {}
  }, [themeMode]);

  const toggleThemeMode = useCallback(() => {
    setThemeMode((prev) => {
      const next: ThemeMode = prev === 'light' ? 'sepia' : prev === 'sepia' ? 'dark' : 'light';
      setSettings((s) => {
        const updated: UserSettingsRecord = { ...s, themeMode: next };
        void setKV('settings', updated);
        return updated;
      });
      return next;
    });
  }, []);

  const themeLabelAr = themeMode === 'light' ? 'نهاري' : themeMode === 'sepia' ? 'ورق دافئ' : 'ليلي';
  const nextThemeLabelAr = themeMode === 'light' ? 'ورق دافئ' : themeMode === 'sepia' ? 'ليلي' : 'نهاري';

  const updateSettings = useCallback((updater: (prev: UserSettingsRecord) => UserSettingsRecord) => {
    setSettings((prev) => {
      const next = updater(prev);
      void setKV('settings', next);
      return next;
    });
  }, []);

  const openMushafAt = useCallback(
    (page: number, enableRecitation?: boolean) => {
      changePageWithMemory(page);
      selectTab('mushaf');
      if (typeof enableRecitation === 'boolean') {
        updateSettings((s) => ({ ...s, hideTextForRecitation: enableRecitation }));
      }
    },
    [changePageWithMemory, selectTab, updateSettings],
  );

  const handleResumeFromMemory = useCallback(() => {
    openMushafAt(memory.lastPage, false);
    void audioEngine.playPage(memory.lastPage, memory.lastVerseKey);
  }, [memory.lastPage, memory.lastVerseKey, openMushafAt]);

  const handleRestartFromBeginning = useCallback(() => {
    audioEngine.resetToBeginning();
    setCurrentPage(2);
    setMemory(
      saveMemoryPatch({
        lastPage: 2,
        lastSurah: 2,
        lastAyah: 1,
        lastVerseKey: '2:1',
        lastAudioTimeSec: 0,
      }),
    );
  }, []);

  const handleJumpLocation = useCallback(
    (page: number, verseKey?: string) => {
      changePageWithMemory(page);
      selectTab('mushaf');
      if (verseKey) {
        const [s, a] = verseKey.split(':').map(Number);
        if (s && a) {
          setMemory(saveMemoryPatch({ lastPage: page, lastSurah: s, lastAyah: a, lastVerseKey: verseKey }));
        }
        void audioEngine.playPage(page, verseKey);
      }
    },
    [changePageWithMemory, selectTab],
  );

  const isMushafActive = settings.focusMode || mainTab === 'mushaf';

  // Automatic Screen Wake Lock (#3): keeps screen awake while reading Mushaf, driving mode, or playing audio
  useEffect(() => {
    const shouldKeepAwake = isMushafActive || drivingModeOpen || audioSnap.isPlaying;
    void wakeLockManager.setActive(shouldKeepAwake);
    return () => {
      void wakeLockManager.setActive(false);
    };
  }, [isMushafActive, drivingModeOpen, audioSnap.isPlaying]);

  const navTabs: Array<{ id: MainTabId; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'home', label: 'الرئيسية', icon: <Home className="h-4 w-4" /> },
    { id: 'mushaf', label: 'المصحف', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'schedule', label: 'الجدول', icon: <CalendarDays className="h-4 w-4" /> },
    { id: 'more', label: 'المزيد', icon: <Settings2 className="h-4 w-4" />, badge: dueCount },
  ];

  return (
    <div
      className={
        isMushafActive
          ? 'flex h-[100dvh] flex-col overflow-hidden overscroll-y-contain bg-[var(--wirdi-bg)] text-[var(--wirdi-ink)]'
          : 'flex min-h-[100dvh] flex-col bg-[var(--wirdi-bg)] text-[var(--wirdi-ink)]'
      }
    >
      {/* Flagship Translucent Frosted Header (Adapts seamlessly to Light / Sepia / Dark) */}
      {!settings.focusMode ? (
        <header
          className="sticky top-0 z-30 shrink-0 border-b border-[var(--wirdi-hairline)] pt-[calc(env(safe-area-inset-top)+2px)] backdrop-blur-xl transition-colors"
          style={{ backgroundColor: 'var(--wirdi-header-bg)' }}
        >
          <div className="mx-auto max-w-4xl px-3.5 py-2 sm:px-5">
            {/* Top Row: Brand Lockup + Desktop Segmented Nav + Theme & Search */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => selectTab('home')}
                className="flex items-center gap-2.5 text-right focus:outline-hidden"
              >
                <img
                  src="/logo.png"
                  alt="شعار وِردي"
                  className="h-8 w-8 rounded-xl shadow-xs ring-1 ring-[#c8a863]/50 sm:h-9 sm:w-9"
                />
                <div className="leading-tight">
                  <span className="block text-[15px] font-bold tracking-tight text-[var(--wirdi-ink)] sm:text-base">
                    وِردي
                  </span>
                  <span className="hidden text-[11px] font-medium text-[var(--wirdi-ink-muted)] sm:block">
                    مصحف المدينة والتلاوة
                  </span>
                </div>
              </button>

              {/* Desktop Segmented Navigation (>= 640px) */}
              <nav
                aria-label="التنقل الرئيسي"
                className="hidden items-center gap-1 rounded-full border border-[var(--wirdi-hairline)] bg-[var(--wirdi-surface-subtle)] p-1 sm:flex"
              >
                {navTabs.map((tab) => {
                  const active = mainTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => selectTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-[background-color,color,transform] duration-150 ${
                        active
                          ? 'bg-[#0d2b22] text-[#f3dc9b] shadow-xs dark:bg-[#d9ae4e] dark:text-[#081c16]'
                          : 'text-[var(--wirdi-ink-muted)] hover:text-[var(--wirdi-ink)]'
                      }`}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                      {tab.badge && tab.badge > 0 ? (
                        <span className="tabular-nums rounded-full bg-[#d9ae4e] px-1.5 py-0.2 text-[10px] font-bold text-[#081c16]">
                          {tab.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </nav>

              {/* Clean Utility Pill Buttons: Theme Cycle + Search */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleThemeMode}
                  aria-label={`الوضع الحالي: ${themeLabelAr} — اضغط للتبديل إلى ${nextThemeLabelAr}`}
                  title={`تبديل المظهر (التالي: ${nextThemeLabelAr})`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--wirdi-hairline)] bg-[var(--wirdi-surface)] px-2.5 text-xs font-semibold text-[var(--wirdi-ink)] shadow-2xs transition hover:border-[var(--wirdi-gold)]/50"
                >
                  {themeMode === 'dark' ? (
                    <Moon className="h-3.5 w-3.5 text-[#d9ae4e]" />
                  ) : themeMode === 'sepia' ? (
                    <BookOpenText className="h-3.5 w-3.5 text-[#9a6e1e]" />
                  ) : (
                    <Sun className="h-3.5 w-3.5 text-[#b4862c]" />
                  )}
                  <span>{themeLabelAr}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  aria-label="بحث وعلامات"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--wirdi-hairline)] bg-[var(--wirdi-surface)] px-2.5 text-xs font-semibold text-[var(--wirdi-ink)] shadow-2xs transition hover:border-[var(--wirdi-gold)]/50"
                >
                  <Search className="h-3.5 w-3.5 text-[var(--wirdi-ink-muted)]" />
                  <span className="sm:hidden">بحث</span>
                </button>
              </div>
            </div>

            {/* Mobile Clean 4-Column Segmented Control (< 640px) */}
            <nav
              aria-label="التنقل الرئيسي للجوال"
              className="mt-2 grid grid-cols-4 gap-1 rounded-2xl border border-[var(--wirdi-hairline)] bg-[var(--wirdi-surface-subtle)] p-1 sm:hidden"
            >
              {navTabs.map((tab) => {
                const active = mainTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => selectTab(tab.id)}
                    className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-semibold transition-[background-color,color,transform] duration-150 ${
                      active
                        ? 'bg-[#0d2b22] text-[#f3dc9b] shadow-xs dark:bg-[#d9ae4e] dark:text-[#081c16]'
                        : 'text-[var(--wirdi-ink-muted)] hover:text-[var(--wirdi-ink)]'
                    }`}
                  >
                    {tab.icon}
                    <span className="leading-none">{tab.label}</span>
                    {tab.badge && tab.badge > 0 ? (
                      <span className="tabular-nums absolute top-0.5 left-1 rounded-full bg-[#d9ae4e] px-1 text-[9px] font-bold text-[#081c16]">
                        {tab.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>
        </header>
      ) : (
        <div className="sticky top-0 z-30 flex justify-center gap-2 px-3 pt-[calc(env(safe-area-inset-top)+0.4rem)]">
          <button
            type="button"
            onClick={() => updateSettings((s) => ({ ...s, focusMode: false }))}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#c8a863] bg-[#0f2e25]/90 px-4 py-1 text-xs font-bold text-[#f6de9b] shadow-lg backdrop-blur-xs"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span>إنهاء وضع التركيز</span>
          </button>
          <button
            type="button"
            onClick={toggleThemeMode}
            aria-label={`الوضع الحالي: ${themeLabelAr} — اضغط للتبديل إلى ${nextThemeLabelAr}`}
            className="inline-flex items-center gap-1 rounded-full border border-[#c8a863] bg-[#0f2e25]/90 px-3 py-1 text-xs font-bold text-[#f6de9b] shadow-lg backdrop-blur-xs"
          >
            {themeMode === 'dark' ? (
              <Moon className="h-3.5 w-3.5" />
            ) : themeMode === 'sepia' ? (
              <BookOpenText className="h-3.5 w-3.5" />
            ) : (
              <Sun className="h-3.5 w-3.5" />
            )}
            <span>{themeLabelAr}</span>
          </button>
        </div>
      )}

      {/* Optional Per-Task Reminder Banner (only on Home/Schedule/More, never pushing Mushaf down) */}
      {!isMushafActive && reminderBanner ? (
        <div className="mx-auto mt-2.5 max-w-3xl px-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-950 shadow-xs">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <Bell className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span className="leading-snug break-words">حان وقت المهمة — {reminderBanner.message}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {reminderBanner.task ? (
                <button
                  type="button"
                  onClick={() => {
                    const t = reminderBanner.task!;
                    setReminderBanner(null);
                    openMushafAt(t.startPage, t.listeningStyle === 'recall');
                    void audioEngine.playHalfHizb(t.startHalfHizb, t.spanHalfHizbs);
                  }}
                  className="rounded-lg bg-[#0f2e25] px-2.5 py-1 text-[11px] font-bold text-[#f6de9b] hover:bg-[#194a3c]"
                >
                  تشغيل المهمة الآن
                </button>
              ) : null}
              <button type="button" onClick={() => setReminderBanner(null)} className="text-[11px] underline">
                إخفاء
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      <main
        className={
          isMushafActive
            ? 'mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col overflow-hidden px-2 py-1 sm:px-4 sm:py-1.5'
            : 'mx-auto w-full max-w-5xl flex-1 px-3 py-4 pb-28 sm:px-5'
        }
      >
        {/* TAB 1: HOME PAGE (الرئيسية — Memory Resume, Today's Wird, Play, Tasks) */}
        {!settings.focusMode && mainTab === 'home' ? (
          <HomeDashboard
            audioSnap={audioSnap}
            memory={memory}
            reminder={settings.reminder}
            onUpdateReminder={(next) => updateSettings((s) => ({ ...s, reminder: next }))}
            refreshSignal={planRefreshSignal}
            onPlanMutated={() => setPlanRefreshSignal((n) => n + 1)}
            onOpenFullSchedule={() => selectTab('schedule')}
            onResumeFromMemory={handleResumeFromMemory}
            onRestartFromBeginning={handleRestartFromBeginning}
            onOpenDrivingMode={() => setDrivingModeOpen(true)}
            onOpenMushafPage={openMushafAt}
          />
        ) : null}

        {/* TAB 2: DEDICATED ZERO-SCROLL QURAN MUSHAF PAGE (المصحف) */}
        {isMushafActive ? (
          <MushafView
            pageNumber={currentPage}
            onChangePage={changePageWithMemory}
            activeVerseKey={audioSnap.activeVerseKey}
            activeWordPosition={audioSnap.activeWordPosition}
            fontMode={settings.fontMode}
            onToggleFontMode={() =>
              updateSettings((s) => ({
                ...s,
                fontMode: s.fontMode === 'qcf_v2' ? 'uthmani_unicode' : 'qcf_v2',
              }))
            }
            fontScale={settings.fontScale}
            onChangeFontScale={(scale) => updateSettings((s) => ({ ...s, fontScale: scale }))}
            focusMode={settings.focusMode}
            onToggleFocusMode={() => updateSettings((s) => ({ ...s, focusMode: !s.focusMode }))}
            hideTextForRecitation={settings.hideTextForRecitation}
            onToggleHideText={() =>
              updateSettings((s) => ({ ...s, hideTextForRecitation: !s.hideTextForRecitation }))
            }
            onPlayAyah={(s, a) => void audioEngine.playAyah(s, a)}
            onPlayAyahRepeat={(s, a, repeat) => {
              audioEngine.setRepeatCount(repeat);
              void audioEngine.playAyah(s, a);
            }}
            onPlayPageFrom={(p, vKey) => void audioEngine.playPage(p, vKey)}
            themeMode={themeMode}
            onOpenQuickReview={(p) => {
              setCurrentPage(p);
              setMoreTab('srs');
              setMainTab('more');
            }}
            onOpenVerifyPage={(p) => {
              setCurrentPage(p);
              setMoreTab('verifier');
              setMainTab('more');
            }}
          />
        ) : null}

        {/* TAB 3: SCHEDULE (الجدول — Weekly 7-Day Table + Monthly Khatma + Guide) */}
        {!settings.focusMode && mainTab === 'schedule' ? (
          <SchedulePanel
            audioSnap={audioSnap}
            refreshSignal={planRefreshSignal}
            onPlanMutated={() => setPlanRefreshSignal((n) => n + 1)}
            onOpenMushafPage={(p) => openMushafAt(p)}
          />
        ) : null}

        {/* TAB 4: MORE (المزيد — Reciters, Offline & Sync, SRS & Stats, Mushaf Verifier) */}
        {!settings.focusMode && mainTab === 'more' ? (
          <div className="space-y-4">
            <div className="wirdi-card mx-auto flex max-w-3xl flex-wrap justify-center gap-1.5 rounded-2xl p-1.5">
              <button
                type="button"
                onClick={() => setMoreTab('reciters')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                  moreTab === 'reciters' ? 'bg-[#0f2e25] text-[#f6de9b]' : 'text-[#5c6d66] hover:bg-[#f6f1e6]'
                }`}
              >
                <Headphones className="h-3.5 w-3.5" />
                <span>القراء (10)</span>
              </button>
              <button
                type="button"
                onClick={() => setMoreTab('offline')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                  moreTab === 'offline' ? 'bg-[#0f2e25] text-[#f6de9b]' : 'text-[#5c6d66] hover:bg-[#f6f1e6]'
                }`}
              >
                <HardDriveDownload className="h-3.5 w-3.5" />
                <span>دون إنترنت والمزامنة</span>
              </button>
              <button
                type="button"
                onClick={() => setMoreTab('srs')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                  moreTab === 'srs' ? 'bg-[#0f2e25] text-[#f6de9b]' : 'text-[#5c6d66] hover:bg-[#f6f1e6]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>المراجعة والإحصائيات</span>
              </button>
              <button
                type="button"
                onClick={() => setMoreTab('verifier')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                  moreTab === 'verifier' ? 'bg-[#0f2e25] text-[#f6de9b]' : 'text-[#5c6d66] hover:bg-[#f6f1e6]'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>مطابقة النص</span>
              </button>
            </div>

            {moreTab === 'reciters' ? (
              <RecitersPanel
                activeReciterId={audioSnap.reciter.id}
                currentPage={currentPage}
                currentSurah={audioSnap.surahNumber}
              />
            ) : null}

            {moreTab === 'offline' ? (
              <SyncOfflinePanel
                currentPage={currentPage}
                activeReciterId={audioSnap.reciter.id}
                reminder={settings.reminder}
                onUpdateReminder={(next) => updateSettings((s) => ({ ...s, reminder: next }))}
              />
            ) : null}

            {moreTab === 'srs' ? (
              <WirdAndSrsPanel
                currentPage={currentPage}
                currentReciterId={audioSnap.reciter.id}
                listeningSecondsThisSession={audioSnap.listeningSecondsThisSession}
                onOpenPage={(p) => openMushafAt(p)}
                onPlayPage={(p) => {
                  openMushafAt(p);
                  void audioEngine.playPage(p);
                }}
              />
            ) : null}

            {moreTab === 'verifier' ? <VerifierPanel initialPage={currentPage} /> : null}
          </div>
        ) : null}
      </main>

      {/* Persistent Bottom Audio Player — docked cleanly inside flex column on Mushaf so it NEVER overlaps any Ayah */}
      <AudioPlayerBar
        snapshot={audioSnap}
        currentMushafPage={currentPage}
        docked={isMushafActive}
        onJumpToAudioPage={(p) => openMushafAt(p)}
        onOpenDrivingMode={() => setDrivingModeOpen(true)}
      />

      {/* Search & Bookmarks Modal */}
      <SearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectLocation={handleJumpLocation}
      />

      {/* Safe Driving & Walking Mode Overlay (#6) */}
      <DrivingModeModal
        open={drivingModeOpen}
        onClose={() => setDrivingModeOpen(false)}
        snapshot={audioSnap}
      />
    </div>
  );
}

export default App;
