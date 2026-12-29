import React, { Suspense } from 'react';
import {
  BellRing,
  BookMarked,
  Car,
  ChevronLeft,
  ClipboardCheck,
  Download,
  Headphones,
  Info,
  Loader,
  MessageSquareText,
  Mic,
  ScanText,
  ShieldCheck,
  Smartphone,
  UserCircle2,
} from 'lucide-react';
import { audioEngine, type AudioEngineSnapshot, type TafsirPriorityMode } from '../services/audioEngine';
import type { AuthSnapshot } from '../services/authService';
import type { FullKhatmaState } from '../services/khatmaService';
import { getKhatmaProgressPercent } from '../services/khatmaService';
import type { ReminderConfig } from '../services/reminderService';
import { surahName } from '../lib/format';
import { AboutPanel } from './AboutPanel';
import { AccountPanel } from './AccountPanel';
import { BackupPanel } from './BackupPanel';
import { FullKhatmaPanel } from './FullKhatmaPanel';
import { MemorizationEchoPanel } from './MemorizationEchoPanel';
import { OfflinePanel } from './OfflinePanel';
import { ProgressLedgerPanel } from './ProgressLedgerPanel';
import { RecitersPanel } from './RecitersPanel';
import { RemindersPanel } from './RemindersPanel';
import { SmartRecitationPanel } from './SmartRecitationPanel';
import { TafsirAudioPanel } from './TafsirAudioPanel';
import { Section, Segmented, SwitchRow, toast } from './ui';
import { welcomeAyahService } from '../services/welcomeAyahService';

const VerifierPanel = React.lazy(() => import('./VerifierPanel').then((m) => ({ default: m.VerifierPanel })));

export type MorePageId =
  | 'account'
  | 'full_khatma'
  | 'smart_recitation'
  | 'hifz_echo'
  | 'tafsir_audio'
  | 'ledger'
  | 'reciters'
  | 'offline'
  | 'reminders'
  | 'backup'
  | 'verifier'
  | 'about';
export type ThemeMode = 'light' | 'sepia' | 'dark';

export const THEME_OPTIONS: Array<{ value: ThemeMode; label: string }> = [
  { value: 'light', label: 'نهاري' },
  { value: 'sepia', label: 'ورقي' },
  { value: 'dark', label: 'ليلي' },
];

const TAFSIR_PRIORITY_OPTIONS: Array<{ value: TafsirPriorityMode; label: string }> = [
  { value: 'without_tafsir', label: 'بدون تفسير' },
  { value: 'with_tafsir', label: 'مع التفسير' },
];

export const MORE_TITLES: Record<MorePageId, string> = {
  account: 'الحساب والمزامنة السحابية',
  full_khatma: 'الختمة الكاملة',
  smart_recitation: 'التسميع الصوتي الذكي',
  hifz_echo: 'الحفظ والترديد خلف القارئ',
  tafsir_audio: 'الشرح الصوتي والتدبّر',
  ledger: 'سجل الإنجاز وضبط التقدم',
  reciters: 'القرّاء',
  offline: 'الاستماع دون إنترنت',
  reminders: 'التنبيهات',
  backup: 'النسخ والنقل بين الأجهزة',
  verifier: 'مطابقة نص المصحف',
  about: 'المصادر والتراخيص',
};

interface MorePanelProps {
  page: MorePageId | null;
  onNavigate: (page: MorePageId | null) => void;
  themeMode: ThemeMode;
  onChangeTheme: (theme: ThemeMode) => void;
  onOpenDrivingMode: () => void;
  audioSnap: AudioEngineSnapshot;
  khatma: FullKhatmaState;
  authSnap: AuthSnapshot;
  onCloudRestored: () => void;
  refreshSignal: number;
  onPlanMutated: () => void;
  onOpenMushafPage: (page: number) => void;
  onOpenInlineVoiceRecitation: () => void;
  currentPage: number;
  reminder: ReminderConfig;
  onUpdateReminder: (next: ReminderConfig) => void;
}

export const MorePanel: React.FC<MorePanelProps> = ({
  page,
  onNavigate,
  themeMode,
  onChangeTheme,
  onOpenDrivingMode,
  audioSnap,
  khatma,
  authSnap,
  onCloudRestored,
  refreshSignal,
  onPlanMutated,
  onOpenMushafPage,
  onOpenInlineVoiceRecitation,
  currentPage,
  reminder,
  onUpdateReminder,
}) => {
  const [welcomeEnabled, setWelcomeEnabled] = React.useState(() => welcomeAyahService.getSnapshot().enabled);

  if (page) {
    return (
      <div>
        {page === 'account' ? <AccountPanel authSnap={authSnap} onCloudRestored={onCloudRestored} /> : null}
        {page === 'full_khatma' ? (
          <FullKhatmaPanel audioSnap={audioSnap} khatma={khatma} onOpenMushafPage={onOpenMushafPage} />
        ) : null}
        {page === 'smart_recitation' ? (
          <SmartRecitationPanel
            currentMushafPage={currentPage}
            onOpenMushafPage={onOpenMushafPage}
          />
        ) : null}
        {page === 'hifz_echo' ? (
          <MemorizationEchoPanel
            audioSnap={audioSnap}
            currentMushafPage={currentPage}
            onOpenMushafPage={onOpenMushafPage}
          />
        ) : null}
        {page === 'tafsir_audio' ? (
          <TafsirAudioPanel audioSnap={audioSnap} onOpenMushafPage={onOpenMushafPage} />
        ) : null}
        {page === 'ledger' ? (
          <ProgressLedgerPanel
            refreshSignal={refreshSignal}
            onPlanMutated={onPlanMutated}
            onOpenMushafPage={onOpenMushafPage}
          />
        ) : null}
        {page === 'reciters' ? (
          <RecitersPanel
            activeReciterId={audioSnap.reciter.id}
            currentPage={currentPage}
            currentSurah={audioSnap.surahNumber}
          />
        ) : null}
        {page === 'offline' ? <OfflinePanel currentPage={currentPage} activeReciterId={audioSnap.reciter.id} /> : null}
        {page === 'reminders' ? <RemindersPanel reminder={reminder} onUpdateReminder={onUpdateReminder} /> : null}
        {page === 'backup' ? <BackupPanel /> : null}
        {page === 'about' ? <AboutPanel /> : null}
        {page === 'verifier' ? (
          <Suspense fallback={<Loader className="mx-auto my-16 size-6 animate-spin text-primary" aria-label="جارٍ التحميل" />}>
            <VerifierPanel initialPage={currentPage} />
          </Suspense>
        ) : null}
      </div>
    );
  }

  const row = (title: string, hint: string, icon: React.ReactNode, onClick: () => void) => (
    <li key={title}>
      <button
        type="button"
        onClick={onClick}
        className="flex w-full items-center gap-3.5 px-4 py-3.5 text-start active:scale-100! hover:bg-primary-soft"
      >
        <span className="text-primary">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{title}</span>
          <span className="mt-0.5 block truncate text-xs text-ink-2">{hint}</span>
        </span>
        <ChevronLeft className="size-5 shrink-0 text-ink-2" />
      </button>
    </li>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Section title="الحساب والمزامنة">
        <ul className="card divide-y divide-line overflow-hidden">
          {row(
            authSnap.user ? authSnap.user.fullName : 'تسجيل الدخول أو إنشاء حساب',
            authSnap.user
              ? `${authSnap.user.email} • مزامنة سحابية مفعّلة`
              : 'احفظ تقدمك بحسابك لتستكمله على أي هاتف أو جهاز',
            <UserCircle2 className="size-5" />,
            () => onNavigate('account'),
          )}
        </ul>
      </Section>
      <Section title="الختمة الكاملة والشرح الصوتي">
        <ul className="card divide-y divide-line overflow-hidden">
          {row(
            `الختمة الكاملة رقم ${khatma.khatmaNumber}`,
            `وقفت عند سورة ${surahName(khatma.surahNumber)} — الآية ${khatma.ayahNumber} (ص ${khatma.pageNumber}) • ${getKhatmaProgressPercent(khatma.surahNumber, khatma.ayahNumber)}%`,
            <BookMarked className="size-5" />,
            () => onNavigate('full_khatma'),
          )}
          {row(
            'التسميع الصوتي الذكي في المصحف',
            'يُخفي الآيات في نفس صفحة المصحف ويتعرّف على أي آية تقرؤها ليُظهرها كلمة بكلمة',
            <ScanText className="size-5" />,
            onOpenInlineVoiceRecitation,
          )}
          {row(
            'قسم الحفظ والترديد خلف القارئ',
            audioSnap.hifzEchoActive
              ? `نشط الآن: سورة ${surahName(audioSnap.surahNumber)} — الآية ${audioSnap.ayahNumber}`
              : 'يقرأ الشيخ الآية ويمنحك نفس مدتها تلقائياً لترديدها (3 ث ← 3 ث، 10 ث ← 10 ث)',
            <Mic className="size-5" />,
            () => onNavigate('hifz_echo'),
          )}
          {row(
            'قسم الشرح الصوتي والقصص',
            audioSnap.tafsirPriorityMode === 'with_tafsir'
              ? `الأولوية للتفسير (${
                  audioSnap.tafsirNarrationFrequency === 'every_ayah'
                    ? 'بعد كل آية'
                    : audioSnap.tafsirNarrationFrequency === 'every_3_ayahs'
                      ? 'كل 3 آيات'
                      : 'كل 5 آيات'
                }) • 114 سورة + أسباب النزول`
              : 'الأولوية للتلاوة فقط (بدون تفسير) • اضغط لتشغيل الشرح عند الرغبة',
            <MessageSquareText className="size-5" />,
            () => onNavigate('tafsir_audio'),
          )}
        </ul>
      </Section>
      <Section
        title="أولوية التشغيل (التفسير الصوتي)"
        hint={
          audioSnap.tafsirPriorityMode === 'with_tafsir'
            ? 'الأولوية للشرح الصوتي — يتوقف القارئ تلقائياً لنطق التفسير وسبب النزول ثم يكمل.'
            : 'الأولوية للتلاوة فقط — لن يشتغل التفسير الصوتي تلقائياً أثناء الورد أو الختمة أو المصحف.'
        }
      >
        <Segmented
          label="أولوية التفسير الصوتي"
          value={audioSnap.tafsirPriorityMode}
          onChange={(mode) => {
            audioEngine.setTafsirPriorityMode(mode);
            toast(
              mode === 'with_tafsir'
                ? 'تم ضبط الأولوية إلى: مع التفسير الصوتي.'
                : 'تم ضبط الأولوية إلى: تلاوة فقط بدون تفسير.',
            );
          }}
          options={TAFSIR_PRIORITY_OPTIONS}
        />
      </Section>
      <Section title="المظهر">
        <Segmented label="المظهر" value={themeMode} onChange={onChangeTheme} options={THEME_OPTIONS} />
      </Section>
      <Section title="التلاوة">
        <ul className="card divide-y divide-line overflow-hidden">
          {row('القرّاء', audioSnap.reciter.nameAr, <Headphones className="size-5" />, () => onNavigate('reciters'))}
          {row('الاستماع دون إنترنت', 'نزّل صفحات وردك أو القرآن كاملاً', <Download className="size-5" />, () =>
            onNavigate('offline'),
          )}
          {row('وضع القيادة', 'أزرار كبيرة بلا قراءة', <Car className="size-5" />, onOpenDrivingMode)}
          <li className="px-4 py-1">
            <SwitchRow
              title="آية الافتتاح عند الدخول"
              hint="﴿وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ فَهَلْ مِن مُّدَّكِرٍ﴾ — القمر: ١٧"
              checked={welcomeEnabled}
              onChange={(v) => {
                setWelcomeEnabled(v);
                welcomeAyahService.setEnabled(v);
                if (v) void welcomeAyahService.replay();
              }}
            />
          </li>
        </ul>
      </Section>
      <Section title="التطبيق">
        <ul className="card divide-y divide-line overflow-hidden">
          {row(
            'سجل الإنجاز وضبط التقدم',
            'يعرض كل ما أكملته ويضبط الاستكمال بلا فجوات أو أخطاء',
            <ClipboardCheck className="size-5" />,
            () => onNavigate('ledger'),
          )}
          {row('التنبيهات', reminder.enabled ? 'مفعّلة' : 'متوقفة', <BellRing className="size-5" />, () =>
            onNavigate('reminders'),
          )}
          {row('النسخ والنقل بين الأجهزة', 'احفظ تقدمك أو انقله', <Smartphone className="size-5" />, () =>
            onNavigate('backup'),
          )}
          {row('مطابقة نص المصحف', 'قارن أي صفحة بالمصدر المرجعي', <ShieldCheck className="size-5" />, () =>
            onNavigate('verifier'),
          )}
          {row('المصادر والتراخيص', 'من أين يأتي النص والصوت', <Info className="size-5" />, () => onNavigate('about'))}
        </ul>
      </Section>
    </div>
  );
};
