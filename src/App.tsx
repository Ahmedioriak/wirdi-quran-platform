import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BookOpen,
  CalendarDays,
  HardDriveDownload,
  Headphones,
  Minimize2,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { db, getKV, setKV, type UserSettingsRecord } from './db/wirdiDb';
import { audioEngine, type AudioEngineSnapshot } from './services/audioEngine';
import {
  DEFAULT_REMINDER_CONFIG,
  getTodayKey,
  isDailyReminderDue,
  sendLocalNotification,
  type ReminderConfig,
} from './services/reminderService';
import { MushafView } from './components/MushafView';
import { HomeDashboard } from './components/HomeDashboard';
import { SchedulePanel } from './components/SchedulePanel';
import { AudioPlayerBar } from './components/AudioPlayerBar';
import { WirdAndSrsPanel } from './components/WirdAndSrsPanel';
import { RecitersPanel } from './components/RecitersPanel';
import { VerifierPanel } from './components/VerifierPanel';
import { SyncOfflinePanel } from './components/SyncOfflinePanel';
import { SearchModal } from './components/SearchModal';

type MainTabId = 'home' | 'schedule' | 'more';
type MoreSubTabId = 'reciters' | 'srs' | 'offline' | 'verifier';

const DEFAULT_SETTINGS: UserSettingsRecord = {
  key: 'main',
  fontMode: 'qcf_v2',
  fontScale: 1,
  dailyGoalPages: 5,
  reminder: DEFAULT_REMINDER_CONFIG,
  focusMode: false,
  hideTextForRecitation: false,
  deviceId: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'wirdi-device',
  lastSyncedAt: null,
};

export function App() {
  const [mainTab, setMainTab] = useState<MainTabId>('home');
  const [moreTab, setMoreTab] = useState<MoreSubTabId>('reciters');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [audioSnap, setAudioSnap] = useState<AudioEngineSnapshot>(() => audioEngine.getSnapshot());
  const [settings, setSettings] = useState<UserSettingsRecord>(DEFAULT_SETTINGS);
  const [searchOpen, setSearchOpen] = useState(false);
  const [dueCount, setDueCount] = useState(0);
  const [reminderBanner, setReminderBanner] = useState<string | null>(null);
  const [planRefreshSignal, setPlanRefreshSignal] = useState(0);

  useEffect(() => {
    const unsub = audioEngine.subscribe(setAudioSnap);

    async function hydrate() {
      const [savedPlayer, savedSettings, dueCards] = await Promise.all([
        audioEngine.restorePersistedState(),
        getKV<UserSettingsRecord>('settings'),
        db.srsCards.where('dueAt').belowOrEqual(Date.now()).count(),
      ]);
      if (savedPlayer?.pageNumber) setCurrentPage(savedPlayer.pageNumber);
      if (savedSettings) setSettings({ ...DEFAULT_SETTINGS, ...savedSettings });
      setDueCount(dueCards);
    }

    void hydrate();
    return unsub;
  }, []);

  useEffect(() => {
    if (audioSnap.autoFollowMushaf && audioSnap.isPlaying && audioSnap.pageNumber !== currentPage) {
      setCurrentPage(audioSnap.pageNumber);
    }
  }, [audioSnap.autoFollowMushaf, audioSnap.isPlaying, audioSnap.pageNumber, currentPage]);

  useEffect(() => {
    const checkReminders = async () => {
      const due = await db.srsCards.where('dueAt').belowOrEqual(Date.now()).count();
      setDueCount(due);

      if (isDailyReminderDue(settings.reminder)) {
        const msg = 'حان وقت وردك اليومي من كتاب الله — اضغط للتشغيل والاستكمال.';
        setReminderBanner(msg);
        sendLocalNotification('تذكير وِردي اليومي', msg);
        const updatedReminder: ReminderConfig = {
          ...settings.reminder,
          lastNotifiedDate: getTodayKey(),
        };
        const nextSettings = { ...settings, reminder: updatedReminder };
        setSettings(nextSettings);
        void setKV('settings', nextSettings);
      }
    };

    void checkReminders();
    const interval = setInterval(() => void checkReminders(), 60_000);
    return () => clearInterval(interval);
  }, [settings]);

  const updateSettings = useCallback((updater: (prev: UserSettingsRecord) => UserSettingsRecord) => {
    setSettings((prev) => {
      const next = updater(prev);
      void setKV('settings', next);
      return next;
    });
  }, []);

  const handleJumpLocation = useCallback((page: number, verseKey?: string) => {
    setCurrentPage(page);
    setMainTab('home');
    if (verseKey) {
      void audioEngine.playPage(page, verseKey);
    }
  }, []);

  return (
    <div className="min-h-screen pb-36">
      {/* Clean Minimal 3-Tab Header (hidden in Focus Mode) */}
      {!settings.focusMode ? (
        <header className="sticky top-0 z-30 border-b border-[#c8a863]/40 bg-[#0f2e25] text-white shadow-xs">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
            <div className="flex items-center gap-2">
              <img src="/icon.svg" alt="وِردي" className="h-8 w-8 rounded-xl" />
              <span className="text-base font-extrabold text-[#f6de9b]">وِردي</span>
            </div>

            {/* Only 3 Clean Tabs */}
            <nav className="flex items-center gap-1 rounded-2xl bg-white/10 p-1">
              <button
                type="button"
                onClick={() => setMainTab('home')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition ${
                  mainTab === 'home' ? 'bg-[#d9ae4e] text-[#0d2820]' : 'text-emerald-100 hover:text-white'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>اليوم</span>
              </button>

              <button
                type="button"
                onClick={() => setMainTab('schedule')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition ${
                  mainTab === 'schedule' ? 'bg-[#d9ae4e] text-[#0d2820]' : 'text-emerald-100 hover:text-white'
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                <span>الجدول</span>
              </button>

              <button
                type="button"
                onClick={() => setMainTab('more')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition ${
                  mainTab === 'more' ? 'bg-[#d9ae4e] text-[#0d2820]' : 'text-emerald-100 hover:text-white'
                }`}
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>المزيد</span>
                {dueCount > 0 ? (
                  <span className="rounded-full bg-amber-300 px-1.5 text-[10px] font-extrabold text-[#0d2820]">
                    {dueCount}
                  </span>
                ) : null}
              </button>
            </nav>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="بحث وعلامات"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-[#f6de9b] hover:bg-white/20"
            >
              <Search className="h-4 w-4" />
            </button>
          </div>
        </header>
      ) : (
        <div className="sticky top-2 z-30 flex justify-center px-3 pt-2">
          <button
            type="button"
            onClick={() => updateSettings((s) => ({ ...s, focusMode: false }))}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#c8a863] bg-[#0f2e25]/90 px-4 py-1.5 text-xs font-bold text-[#f6de9b] shadow-lg backdrop-blur-xs"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span>إنهاء وضع التركيز</span>
          </button>
        </div>
      )}

      {/* Optional Daily Reminder Banner */}
      {!settings.focusMode && reminderBanner ? (
        <div className="mx-auto mt-3 max-w-3xl px-3">
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-950">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-amber-700" />
              <span>{reminderBanner}</span>
            </div>
            <button type="button" onClick={() => setReminderBanner(null)} className="text-[11px] underline">
              إخفاء
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      <main className="mx-auto max-w-5xl px-3 py-4 sm:px-5">
        {/* TAB 1: HOME (Today's Simple Card + 4-Row Checklist + Madani Mushaf) */}
        {!settings.focusMode && mainTab === 'home' ? (
          <HomeDashboard
            audioSnap={audioSnap}
            refreshSignal={planRefreshSignal}
            onPlanMutated={() => setPlanRefreshSignal((n) => n + 1)}
            onOpenFullSchedule={() => setMainTab('schedule')}
            onOpenMushafPage={(p, enableRecitation) => {
              setCurrentPage(p);
              if (typeof enableRecitation === 'boolean') {
                updateSettings((s) => ({ ...s, hideTextForRecitation: enableRecitation }));
              }
            }}
          />
        ) : null}

        {settings.focusMode || mainTab === 'home' ? (
          <MushafView
            pageNumber={currentPage}
            onChangePage={setCurrentPage}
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
            onPlayPageFrom={(p, vKey) => void audioEngine.playPage(p, vKey)}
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

        {/* TAB 2: SCHEDULE (Weekly 7-Day Table + Monthly Khatma + Guide) */}
        {!settings.focusMode && mainTab === 'schedule' ? (
          <SchedulePanel
            audioSnap={audioSnap}
            refreshSignal={planRefreshSignal}
            onPlanMutated={() => setPlanRefreshSignal((n) => n + 1)}
            onOpenMushafPage={(p) => {
              setCurrentPage(p);
              setMainTab('home');
            }}
          />
        ) : null}

        {/* TAB 3: MORE (Reciters, Spaced Repetition & Stats, Offline & Sync, Mushaf Verifier) */}
        {!settings.focusMode && mainTab === 'more' ? (
          <div className="space-y-4">
            <div className="mx-auto flex max-w-3xl flex-wrap justify-center gap-1.5 rounded-2xl border border-[#d9c59a] bg-white p-1.5 shadow-xs">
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
                onOpenPage={(p) => {
                  setCurrentPage(p);
                  setMainTab('home');
                }}
                onPlayPage={(p) => {
                  setCurrentPage(p);
                  void audioEngine.playPage(p);
                }}
              />
            ) : null}

            {moreTab === 'verifier' ? <VerifierPanel initialPage={currentPage} /> : null}
          </div>
        ) : null}
      </main>

      {/* Persistent Bottom Audio Player */}
      <AudioPlayerBar
        snapshot={audioSnap}
        currentMushafPage={currentPage}
        onJumpToAudioPage={(p) => {
          setCurrentPage(p);
          setMainTab('home');
        }}
      />

      {/* Search & Bookmarks Modal */}
      <SearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectLocation={handleJumpLocation}
      />
    </div>
  );
}

export default App;
