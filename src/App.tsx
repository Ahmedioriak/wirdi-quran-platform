import React, { Suspense, useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Bell,
  BookOpen,
  BookOpenText,
  CalendarDays,
  Ellipsis,
  Loader,
  Moon,
  Search,
  Sparkles,
  Sun,
  SunMedium,
  UserCircle2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { db, getKV, setKV, type UserSettingsRecord } from './db/wirdiDb';
import { audioEngine, type AudioEngineSnapshot } from './services/audioEngine';
import { authService, type AuthSnapshot } from './services/authService';
import { khatmaService, type FullKhatmaState } from './services/khatmaService';
import {
  WELCOME_AYAH,
  welcomeAyahService,
  type WelcomeAyahSnapshot,
} from './services/welcomeAyahService';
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
import { AudioPlayerBar } from './components/AudioPlayerBar';
import { MORE_TITLES, MorePanel, THEME_OPTIONS, type MorePageId, type ThemeMode } from './components/MorePanel';
import { SearchModal } from './components/SearchModal';
import { DrivingModeModal } from './components/DrivingModeModal';
import { wakeLockManager } from './services/wakeLockService';
import { Button, cx, IconButton, Segmented, Toaster } from './components/ui';
import { hijriDate } from './lib/format';

const SchedulePanel = React.lazy(() =>
  import('./components/SchedulePanel').then((m) => ({ default: m.SchedulePanel })),
);
const WirdAndSrsPanel = React.lazy(() =>
  import('./components/WirdAndSrsPanel').then((m) => ({ default: m.WirdAndSrsPanel })),
);

type MainTabId = 'home' | 'mushaf' | 'schedule' | 'review' | 'more';

const THEME_CHROME: Record<ThemeMode, string> = { light: '#f1f5f3', sepia: '#ebdfc6', dark: '#0b1a19' };

const TAB_TITLES: Record<MainTabId, string> = {
  home: 'يُسر',
  mushaf: 'المصحف',
  schedule: 'الخطة',
  review: 'المراجعة',
  more: 'المزيد',
};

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
  const [moreTab, setMoreTab] = useState<MorePageId | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(initialMemory.lastPage || 2);
  const [audioSnap, setAudioSnap] = useState<AudioEngineSnapshot>(() => audioEngine.getSnapshot());
  const [khatma, setKhatma] = useState<FullKhatmaState>(() => khatmaService.getState());
  const [authSnap, setAuthSnap] = useState<AuthSnapshot>(() => authService.getSnapshot());
  const [welcomeSnap, setWelcomeSnap] = useState<WelcomeAyahSnapshot>(() => welcomeAyahService.getSnapshot());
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
  const [voiceReciteTrigger, setVoiceReciteTrigger] = useState(0);

  const selectTab = useCallback((tab: MainTabId) => {
    setMainTab(tab);
    setMoreTab(null);
    setMemory(saveMemoryPatch({ lastTab: tab }));
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = mainTab === 'home' ? 'يُسر' : `${TAB_TITLES[mainTab]} | يُسر`;
  }, [mainTab, moreTab]);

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
        khatmaService.hydrateFromDb(),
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

  // Subscribe to Full-Quran Khatma saved position updates
  useEffect(() => khatmaService.subscribe((next) => setKhatma(next)), []);

  // Play Surah Al-Qamar 54:17 softly in the background upon entering Yusr
  useEffect(() => {
    const unsubWelcome = welcomeAyahService.subscribe((snap) => setWelcomeSnap(snap));
    void welcomeAyahService.triggerOnAppEnter();
    return unsubWelcome;
  }, []);

  // Initialize Supabase Auth session + subscribe to cloud sync state
  useEffect(() => {
    const unsubAuth = authService.subscribe((snap) => setAuthSnap(snap));
    void authService.init();
    return unsubAuth;
  }, []);

  // Re-hydrate memory & refresh schedule immediately when cloud restore completes on a new device
  const handleCloudRestored = useCallback(() => {
    void hydrateMemoryFromDb().then((mem) => {
      if (mem.updatedAt > 0) {
        setMemory(mem);
        setCurrentPage(mem.lastPage);
      }
    });
    void audioEngine.restorePersistedState();
    void khatmaService.hydrateFromDb();
    setPlanRefreshSignal((n) => n + 1);
  }, []);

  useEffect(() => {
    if (authSnap.cloudRestoreRevision > 0) {
      handleCloudRestored();
    }
  }, [authSnap.cloudRestoreRevision, handleCloudRestored]);

  // Automatic debounced background cloud backup when signed in and user progresses
  useEffect(() => {
    if (!authSnap.user) return;
    if (planRefreshSignal > 0 || audioSnap.listenLogRevision > 0 || khatma.updatedAt > 0) {
      authService.scheduleAutoCloudSync();
    }
  }, [authSnap.user, planRefreshSignal, audioSnap.listenLogRevision, khatma.updatedAt]);

  const openAccountPage = useCallback(() => {
    setMainTab('more');
    setMoreTab('account');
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
        const title = `تنبيه يُسر — ${firstDue.task.slotLabelAr} (${firstDue.formattedTimeAr})`;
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
    document.documentElement.classList.toggle('theme-sepia', isSepia);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_CHROME[themeMode]);
    }
    try {
      window.localStorage.setItem(LS_THEME_KEY, themeMode);
    } catch {}
  }, [themeMode]);

  const changeTheme = useCallback((next: ThemeMode) => {
    setThemeMode(next);
    setSettings((s) => {
      const updated: UserSettingsRecord = { ...s, themeMode: next };
      void setKV('settings', updated);
      return updated;
    });
  }, []);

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
    { id: 'home', label: 'اليوم', icon: <SunMedium className="size-6" /> },
    { id: 'mushaf', label: 'المصحف', icon: <BookOpen className="size-6" /> },
    { id: 'schedule', label: 'الخطة', icon: <CalendarDays className="size-6" /> },
    { id: 'review', label: 'المراجعة', icon: <Sparkles className="size-6" />, badge: dueCount },
    { id: 'more', label: 'المزيد', icon: <Ellipsis className="size-6" /> },
  ];

  const themeIndex = THEME_OPTIONS.findIndex((t) => t.value === themeMode);
  const nextTheme = THEME_OPTIONS[(themeIndex + 1) % THEME_OPTIONS.length];

  const badge = (n?: number) =>
    n && n > 0 ? (
      <span className="tabular inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-xs font-semibold text-on-accent">
        {n > 99 ? '99+' : n}
        <span className="sr-only"> مراجعة مستحقة</span>
      </span>
    ) : null;

  return (
    <div className="lg:ps-60">
      <a
        href="#main"
        className="sr-only z-50 rounded-ctl bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:start-3 focus:top-3"
      >
        تجاوز إلى المحتوى
      </a>

      {/* Wide screens: side rail */}
      {!settings.focusMode ? (
        <aside className="fixed inset-y-0 start-0 z-30 hidden w-60 flex-col border-e border-line bg-surface px-3 py-5 lg:flex">
          <div className="flex items-center gap-3 px-2">
            <img src="/logo.png" alt="شعار يُسر" width={40} height={40} className="size-10 rounded-xl" />
            <span className="font-kufi text-2xl font-semibold">يُسر</span>
          </div>
          <nav aria-label="التنقل الرئيسي" className="mt-7 space-y-1">
            {navTabs.map((tab) => {
              const active = mainTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => selectTab(tab.id)}
                  className={cx(
                    'flex h-12 w-full items-center gap-3 rounded-ctl px-3 text-sm',
                    active ? 'bg-primary-soft font-semibold text-primary-ink' : 'text-ink-2 hover:bg-canvas hover:text-ink',
                  )}
                >
                  {tab.icon}
                  <span className="flex-1 text-start">{tab.label}</span>
                  {badge(tab.badge)}
                </button>
              );
            })}
          </nav>
          <div className="mt-auto space-y-3">
            <button
              type="button"
              onClick={openAccountPage}
              className="flex w-full items-center gap-2.5 rounded-ctl border border-line bg-canvas px-3 py-2.5 text-start transition hover:border-primary"
            >
              <UserCircle2 className="size-5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold">
                  {authSnap.user ? authSnap.user.fullName : 'حسابي والمزامنة'}
                </span>
                <span className="block truncate text-[11px] text-ink-2">
                  {authSnap.user ? 'محفوظ سحابياً ✓' : 'احفظ تقدمك عبر الأجهزة'}
                </span>
              </span>
            </button>
            <Button variant="outline" className="w-full" icon={<Search className="size-4" />} onClick={() => setSearchOpen(true)}>
              ابحث في القرآن
            </Button>
            <Segmented label="المظهر" value={themeMode} onChange={changeTheme} options={THEME_OPTIONS} />
          </div>
        </aside>
      ) : null}

      <div className={cx('flex flex-col', isMushafActive ? 'h-dvh overflow-hidden' : 'min-h-dvh')}>
        {/* Phones and tablets: title bar. The Mushaf brings its own. */}
        {!isMushafActive ? (
          <header className="sticky top-0 z-20 bg-canvas/92 pt-[env(safe-area-inset-top)] backdrop-blur-md lg:static lg:bg-transparent">
            <div className="mx-auto flex h-14 max-w-5xl items-center gap-1 ps-4 pe-2 sm:px-6 lg:h-20 lg:px-8">
              {mainTab === 'home' ? (
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <img src="/logo.png" alt="شعار يُسر" width={34} height={34} className="size-8.5 rounded-[10px] lg:hidden" />
                  <span className="min-w-0">
                    <span className="font-kufi block text-xl leading-none font-semibold lg:hidden">يُسر</span>
                    <span className="mt-1 block truncate text-xs text-ink-2 lg:mt-0 lg:text-[15px]">{hijriDate()}</span>
                  </span>
                </div>
              ) : moreTab ? (
                <div className="mx-auto flex min-w-0 max-w-3xl flex-1 items-center gap-1">
                  <IconButton label="رجوع إلى المزيد" onClick={() => setMoreTab(null)} className="-ms-2.5">
                    <ArrowRight className="size-5" />
                  </IconButton>
                  <h1 className="font-kufi truncate text-2xl font-semibold">{MORE_TITLES[moreTab]}</h1>
                </div>
              ) : (
                <h1 className="font-kufi min-w-0 flex-1 truncate text-[1.75rem] font-semibold">{TAB_TITLES[mainTab]}</h1>
              )}
              <div className="flex lg:hidden">
                <IconButton
                  label={authSnap.user ? `حسابي: ${authSnap.user.fullName}` : 'تسجيل الدخول وحفظ التقدم'}
                  onClick={openAccountPage}
                >
                  <UserCircle2 className={cx('size-5', authSnap.user ? 'text-primary' : undefined)} />
                </IconButton>
                <IconButton label={`المظهر ${THEME_OPTIONS[themeIndex].label}، بدّل إلى ${nextTheme.label}`} onClick={() => changeTheme(nextTheme.value)}>
                  {themeMode === 'dark' ? (
                    <Moon className="size-5" />
                  ) : themeMode === 'sepia' ? (
                    <BookOpenText className="size-5" />
                  ) : (
                    <Sun className="size-5" />
                  )}
                </IconButton>
                <IconButton label="ابحث في القرآن" onClick={() => setSearchOpen(true)}>
                  <Search className="size-5" />
                </IconButton>
              </div>
            </div>
          </header>
        ) : null}

        <main
          id="main"
          tabIndex={-1}
          className={cx(
            'mx-auto w-full flex-1 outline-hidden',
            isMushafActive
              ? 'flex min-h-0 max-w-4xl flex-col px-2 pt-[calc(env(safe-area-inset-top)+0.25rem)] pb-2 sm:px-4'
              : 'max-w-5xl px-4 pt-1 pb-8 sm:px-6 lg:px-8',
          )}
        >
          {!isMushafActive && welcomeSnap.visible ? (
            <div
              role="status"
              className="mb-4 flex items-center gap-2.5 rounded-2xl border border-line bg-primary-soft/80 py-2 ps-3.5 pe-1.5 text-primary-ink"
            >
              <button
                type="button"
                onClick={() =>
                  welcomeSnap.status === 'playing'
                    ? welcomeAyahService.stop(false)
                    : void welcomeAyahService.replay()
                }
                aria-label={welcomeSnap.status === 'playing' ? 'إيقاف آية الافتتاح' : 'تشغيل آية الافتتاح'}
                className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary"
              >
                {welcomeSnap.status === 'playing' ? (
                  <Volume2 className="size-4 animate-pulse" />
                ) : (
                  <Volume2 className="size-4" />
                )}
              </button>
              <div className="min-w-0 flex-1">
                <p className="font-uthmani text-sm leading-relaxed text-ink">
                  ﴿{WELCOME_AYAH.textAr}﴾
                </p>
                <p className="text-[11px] text-ink-2">
                  {WELCOME_AYAH.referenceAr}
                  {welcomeSnap.status === 'waiting_gesture'
                    ? ' • المس أي مكان للاستماع'
                    : welcomeSnap.status === 'playing'
                      ? ' • يُتلى الآن'
                      : ''}
                </p>
              </div>
              <IconButton label="إغلاق آية الافتتاح" onClick={() => welcomeAyahService.stop(true)}>
                <VolumeX className="size-4" />
              </IconButton>
            </div>
          ) : null}

          {!isMushafActive && reminderBanner ? (
            <div role="status" className="mb-4 flex items-center gap-2 rounded-2xl bg-accent-soft py-1.5 ps-4 pe-1">
              <Bell className="size-5 shrink-0 text-accent-ink" />
              <p className="min-w-0 flex-1 ps-1 text-sm font-medium">
                حان الآن: {reminderBanner.task?.slotLabelAr ?? 'الورد'}
              </p>
              {reminderBanner.task ? (
                <Button
                  size="sm"
                  variant="accent"
                  onClick={() => {
                    const t = reminderBanner.task!;
                    setReminderBanner(null);
                    openMushafAt(t.startPage, t.listeningStyle === 'recall');
                    void audioEngine.playHalfHizb(t.startHalfHizb, t.spanHalfHizbs);
                  }}
                >
                  ابدأ الآن
                </Button>
              ) : null}
              <IconButton label="أخفِ التنبيه" onClick={() => setReminderBanner(null)}>
                <X className="size-5" />
              </IconButton>
            </div>
          ) : null}

          {isMushafActive ? (
            <MushafView
              pageNumber={currentPage}
              onChangePage={changePageWithMemory}
              activeVerseKey={audioSnap.status === 'idle' ? null : audioSnap.activeVerseKey}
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
              onChangeTheme={changeTheme}
              onOpenSearch={() => setSearchOpen(true)}
              onOpenQuickReview={(p) => {
                setCurrentPage(p);
                selectTab('review');
              }}
              onOpenVerifyPage={(p) => {
                setCurrentPage(p);
                selectTab('more');
                setMoreTab('verifier');
              }}
              voiceReciteTrigger={voiceReciteTrigger}
            />
          ) : (
            <Suspense
              fallback={<Loader className="mx-auto my-24 size-6 animate-spin text-primary" aria-label="جارٍ التحميل" />}
            >
              {mainTab === 'home' ? (
                <HomeDashboard
                  audioSnap={audioSnap}
                  khatma={khatma}
                  memory={memory}
                  reminder={settings.reminder}
                  onUpdateReminder={(next) => updateSettings((s) => ({ ...s, reminder: next }))}
                  refreshSignal={planRefreshSignal}
                  onPlanMutated={() => setPlanRefreshSignal((n) => n + 1)}
                  onOpenFullSchedule={() => selectTab('schedule')}
                  onOpenProgressLedger={() => {
                    setMainTab('more');
                    setMoreTab('ledger');
                  }}
                  onOpenTafsirAudio={() => {
                    setMainTab('more');
                    setMoreTab('tafsir_audio');
                  }}
                  onOpenFullKhatma={() => {
                    setMainTab('more');
                    setMoreTab('full_khatma');
                  }}
                  onOpenHifzEcho={() => {
                    setMainTab('more');
                    setMoreTab('hifz_echo');
                  }}
                  onOpenSmartRecitation={() => {
                    selectTab('mushaf');
                    setVoiceReciteTrigger((n) => n + 1);
                  }}
                  onResumeFromMemory={handleResumeFromMemory}
                  onRestartFromBeginning={handleRestartFromBeginning}
                  onOpenDrivingMode={() => setDrivingModeOpen(true)}
                  onOpenMushafPage={openMushafAt}
                />
              ) : null}
              {mainTab === 'schedule' ? (
                <SchedulePanel
                  audioSnap={audioSnap}
                  refreshSignal={planRefreshSignal}
                  onPlanMutated={() => setPlanRefreshSignal((n) => n + 1)}
                  onOpenMushafPage={(p) => openMushafAt(p)}
                />
              ) : null}
              {mainTab === 'review' ? (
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
              {mainTab === 'more' ? (
                <MorePanel
                  page={moreTab}
                  onNavigate={setMoreTab}
                  themeMode={themeMode}
                  onChangeTheme={changeTheme}
                  onOpenDrivingMode={() => setDrivingModeOpen(true)}
                  audioSnap={audioSnap}
                  khatma={khatma}
                  authSnap={authSnap}
                  onCloudRestored={handleCloudRestored}
                  refreshSignal={planRefreshSignal}
                  onPlanMutated={() => setPlanRefreshSignal((n) => n + 1)}
                  onOpenMushafPage={(p) => openMushafAt(p)}
                  onOpenInlineVoiceRecitation={() => {
                    selectTab('mushaf');
                    setVoiceReciteTrigger((n) => n + 1);
                  }}
                  currentPage={currentPage}
                  reminder={settings.reminder}
                  onUpdateReminder={(next) => updateSettings((s) => ({ ...s, reminder: next }))}
                />
              ) : null}
            </Suspense>
          )}
        </main>

        {/* Player and tab bar share one dock in the page flow, so they never cover the last line */}
        <div className="sticky bottom-0 z-20 shrink-0">
          {!settings.focusMode || audioSnap.isPlaying ? (
            <div
              className={cx(
                'mx-auto max-w-5xl px-2 pb-2 sm:px-6 lg:px-8 lg:pb-4',
                settings.focusMode && 'pb-[calc(env(safe-area-inset-bottom)+0.5rem)]',
              )}
            >
              <AudioPlayerBar
                snapshot={audioSnap}
                currentMushafPage={currentPage}
                onMushaf={isMushafActive}
                onJumpToAudioPage={(p) => openMushafAt(p)}
                onOpenDrivingMode={() => setDrivingModeOpen(true)}
              />
            </div>
          ) : null}

          {!settings.focusMode ? (
            <nav
              aria-label="التنقل الرئيسي"
              className="border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
            >
              <div className="mx-auto grid h-15 max-w-lg grid-cols-5">
                {navTabs.map((tab) => {
                  const active = mainTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => selectTab(tab.id)}
                      className={cx(
                        'relative flex flex-col items-center justify-center gap-0.5 text-xs',
                        active ? 'font-semibold text-primary-ink' : 'text-ink-2',
                      )}
                    >
                      <span
                        className={cx(
                          'flex h-7.5 w-14 items-center justify-center rounded-full transition-colors',
                          active && 'bg-primary-soft',
                        )}
                      >
                        {tab.icon}
                      </span>
                      {tab.label}
                      {tab.badge ? <span className="absolute start-1/2 top-0.5 ms-1.5">{badge(tab.badge)}</span> : null}
                    </button>
                  );
                })}
              </div>
            </nav>
          ) : null}
        </div>
      </div>

      <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} onSelectLocation={handleJumpLocation} />
      <DrivingModeModal open={drivingModeOpen} onClose={() => setDrivingModeOpen(false)} snapshot={audioSnap} />
      <Toaster />
    </div>
  );
}

export default App;
