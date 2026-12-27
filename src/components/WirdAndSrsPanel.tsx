import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, CalendarCheck2, Play, ShieldCheck } from 'lucide-react';
import {
  db,
  type RecallGrade,
  type ReviewLogRecord,
  type SrsCardRecord,
  type StudyMode,
} from '../db/wirdiDb';
import { calculatePeriodStats, CORE_MILESTONE_DAYS, recordPageReview, STUDY_MODES } from '../services/spacedRepetition';
import { getPageStructuralMeta, TOTAL_PAGES } from '../data/quranMeta';
import { countAr, DAYS, DAYS_AFTER, MINUTES, shortDate, surahName, TIMES } from '../lib/format';
import { Button, cx, Empty, IconButton, Notice, NumberField, Section, Segmented } from './ui';

interface WirdAndSrsPanelProps {
  currentPage: number;
  currentReciterId: string;
  listeningSecondsThisSession: number;
  onOpenPage: (page: number) => void;
  onPlayPage: (page: number) => void;
}

const GRADES: Array<{ id: RecallGrade; label: string; hint: string; className: string }> = [
  { id: 'again', label: 'نسيت', hint: 'أعدها قريباً', className: 'bg-danger-soft text-danger' },
  { id: 'hard', label: 'بصعوبة', hint: 'تحتاج تثبيتاً', className: 'bg-accent-soft text-accent-ink' },
  { id: 'good', label: 'جيد', hint: 'تذكرتها', className: 'bg-primary-soft text-primary-ink' },
  { id: 'easy', label: 'متقن', hint: 'بلا تردد', className: 'bg-primary text-on-primary' },
];

function pageTitle(c: SrsCardRecord): string {
  return `صفحة ${c.pageNumber}، سورة ${surahName(getPageStructuralMeta(c.pageNumber).firstSurah)}`;
}

export const WirdAndSrsPanel: React.FC<WirdAndSrsPanelProps> = ({
  currentPage,
  currentReciterId,
  listeningSecondsThisSession,
  onOpenPage,
  onPlayPage,
}) => {
  const [cards, setCards] = useState<SrsCardRecord[]>([]);
  const [logs, setLogs] = useState<ReviewLogRecord[]>([]);
  const [targetPage, setTargetPage] = useState(currentPage);
  const [selectedMode, setSelectedMode] = useState<StudyMode>('mushaf_follow');
  const [sessionMinutes, setSessionMinutes] = useState(10);
  const [statsWindow, setStatsWindow] = useState<7 | 30>(7);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  useEffect(() => {
    setTargetPage(currentPage);
  }, [currentPage]);

  const reloadData = async () => {
    const [allCards, allLogs] = await Promise.all([
      db.srsCards.toArray(),
      db.reviewLogs.orderBy('timestamp').reverse().limit(500).toArray(),
    ]);
    setCards(allCards);
    setLogs(allLogs);
  };

  useEffect(() => {
    void reloadData();
  }, []);

  const nowMs = Date.now();
  const dueCards = useMemo(
    () => cards.filter((c) => c.dueAt <= nowMs).sort((a, b) => a.dueAt - b.dueAt),
    [cards, nowMs],
  );
  const weakPassages = useMemo(
    () =>
      cards
        .filter((c) => c.weakScore >= 15 || c.lapses > 0)
        .sort((a, b) => b.weakScore - a.weakScore || b.lapses - a.lapses),
    [cards],
  );
  const upcomingCards = useMemo(
    () =>
      cards
        .filter((c) => c.dueAt > nowMs)
        .sort((a, b) => a.dueAt - b.dueAt)
        .slice(0, 12),
    [cards, nowMs],
  );
  const periodStats = useMemo(() => calculatePeriodStats(logs, statsWindow), [logs, statsWindow]);
  const maxSessions = useMemo(() => Math.max(1, ...periodStats.dailyBuckets.map((b) => b.sessions)), [periodStats]);

  const handleRecordGrade = async (grade: RecallGrade) => {
    const durationSec = Math.max(60, sessionMinutes * 60 + Math.round(listeningSecondsThisSession));
    const updated = await recordPageReview({
      pageNumber: targetPage,
      mode: selectedMode,
      grade,
      durationSec,
      reciterId: currentReciterId,
    });
    setFeedbackMsg(
      `سُجّلت مراجعة صفحة ${updated.pageNumber}. موعدها القادم بعد ${countAr(updated.nextIntervalDays, DAYS_AFTER)}، ${shortDate(updated.dueAt)}.`,
    );
    await reloadData();
  };

  const targetMeta = useMemo(() => getPageStructuralMeta(targetPage), [targetPage]);
  const mode = STUDY_MODES.find((m) => m.id === selectedMode) ?? STUDY_MODES[2];

  const pageRow = (c: SrsCardRecord, meta: React.ReactNode) => (
    <li key={c.id} className="flex items-center gap-2 py-2.5 ps-4 pe-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{pageTitle(c)}</p>
        <p className="tabular mt-0.5 text-xs leading-relaxed text-ink-2">{meta}</p>
      </div>
      <IconButton label={`افتح صفحة ${c.pageNumber}`} onClick={() => onOpenPage(c.pageNumber)}>
        <BookOpen className="size-5" />
      </IconButton>
      <IconButton
        label={`شغّل صفحة ${c.pageNumber}`}
        onClick={() => onPlayPage(c.pageNumber)}
        className="bg-primary-soft text-primary-ink"
      >
        <Play className="size-4 fill-current" />
      </IconButton>
    </li>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start lg:gap-8">
      <div className="min-w-0 space-y-6">
        <Section title={dueCards.length > 0 ? `حان وقت مراجعتها (${dueCards.length})` : 'حان وقت مراجعتها'}>
          {dueCards.length === 0 ? (
            <Empty icon={<CalendarCheck2 className="size-8" />}>
              لا مراجعات مستحقة الآن. سجّل مراجعة لصفحة، ويحدد التطبيق موعد عودتك إليها.
            </Empty>
          ) : (
            <ul className="card divide-y divide-line">
              {dueCards.map((c) =>
                pageRow(
                  c,
                  <>
                    محطة اليوم {CORE_MILESTONE_DAYS[Math.min(c.milestoneIndex, 5)]}، راجعتها {countAr(c.reviewCount, TIMES)}
                  </>,
                ),
              )}
            </ul>
          )}
        </Section>

        <Section title="سجّل مراجعة" hint={`صفحة ${targetPage}، سورة ${surahName(targetMeta.firstSurah)}، الجزء ${targetMeta.juzNumber}`}>
          <div className="card space-y-5 p-4">
            <div className="flex gap-2.5">
              <NumberField label="الصفحة" value={targetPage} min={1} max={TOTAL_PAGES} onChange={setTargetPage} />
              <NumberField
                label="المدة بالدقائق"
                value={sessionMinutes}
                min={1}
                max={180}
                onChange={setSessionMinutes}
              />
            </div>

            <div>
              <label htmlFor="study-mode" className="mb-1.5 block text-xs text-ink-2">
                كيف راجعتها؟
              </label>
              <select
                id="study-mode"
                value={selectedMode}
                onChange={(e) => setSelectedMode(e.target.value as StudyMode)}
                className="field w-full"
              >
                {STUDY_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.labelAr}
                  </option>
                ))}
              </select>
              <p className="tabular mt-2 text-xs leading-relaxed text-ink-2">
                {mode.descriptionAr}. وزنها في التثبيت {Math.round(mode.depthWeight * 100)}%.
              </p>
            </div>

            <div>
              <p className="mb-2 text-xs text-ink-2">كيف كان تذكّرك؟ اختيارك يحفظ المراجعة.</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {GRADES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => void handleRecordGrade(g.id)}
                    className={cx('rounded-ctl px-3 py-2.5 text-center hover:brightness-95', g.className)}
                  >
                    <span className="block text-sm font-semibold">{g.label}</span>
                    <span className="mt-0.5 block text-xs">{g.hint}</span>
                  </button>
                ))}
              </div>
            </div>
            {feedbackMsg ? <Notice>{feedbackMsg}</Notice> : null}
          </div>
        </Section>
      </div>

      <div className="min-w-0 space-y-6">
        <Section
          title="نشاطك"
          action={
            <Segmented
              label="مدة الإحصاء"
              value={statsWindow}
              onChange={setStatsWindow}
              options={[
                { value: 7, label: '7 أيام' },
                { value: 30, label: '30 يوماً' },
              ]}
              className="w-44"
            />
          }
        >
          <div className="card p-4">
            <dl className="grid grid-cols-4 gap-2">
              {[
                ['جلسات', periodStats.totalSessions],
                ['دقائق', periodStats.totalMinutes],
                ['صفحات', periodStats.uniquePagesReviewed],
                ['تسميع', periodStats.recitationSessions],
              ].map(([k, v]) => (
                <div key={k} className="flex flex-col-reverse">
                  <dt className="text-xs text-ink-2">{k}</dt>
                  <dd className="tabular text-2xl font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            {periodStats.totalSessions === 0 ? (
              <p className="mt-4 rounded-xl bg-canvas px-4 py-6 text-center text-[13px] text-ink-2">
                يظهر هنا عدد جلساتك كل يوم بعد أول مراجعة تسجّلها.
              </p>
            ) : (
              <div
                className={cx('mt-5 flex h-36 items-stretch', statsWindow === 7 ? 'gap-2.5' : 'gap-1')}
                role="img"
                aria-label={`الجلسات في آخر ${countAr(statsWindow, DAYS)}: ${periodStats.totalSessions}`}
              >
                {periodStats.dailyBuckets.map((b, i) => {
                  const showLabel = statsWindow === 7 || i % 6 === 0;
                  return (
                    <div
                      key={b.dateKey}
                      className="flex min-w-0 flex-1 flex-col items-center"
                      title={`${b.label}: ${b.sessions} جلسة، ${countAr(b.minutes, MINUTES)}`}
                    >
                      <div className="flex w-full flex-1 flex-col items-center justify-end border-b border-line-strong">
                        {statsWindow === 7 && b.sessions > 0 ? (
                          <span className="tabular mb-1 text-xs text-ink-2">{b.sessions}</span>
                        ) : null}
                        {b.sessions > 0 ? (
                          <div
                            className="w-full max-w-7 rounded-t-[5px] bg-primary"
                            style={{ height: `${Math.max(6, (b.sessions / maxSessions) * 82)}%` }}
                          />
                        ) : null}
                      </div>
                      <span className="tabular mt-1.5 h-4 text-xs whitespace-nowrap text-ink-2" dir="ltr">
                        {showLabel ? b.label : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Section>

        <Section title={weakPassages.length > 0 ? `تحتاج عناية (${weakPassages.length})` : 'تحتاج عناية'}>
          {weakPassages.length === 0 ? (
            <Empty icon={<ShieldCheck className="size-8" />}>
              لا صفحات ضعيفة. الصفحة التي تقيّمها «نسيت» أو «بصعوبة» تظهر هنا أولاً.
            </Empty>
          ) : (
            <ul className="card divide-y divide-line">
              {weakPassages.map((c) =>
                pageRow(
                  c,
                  <>
                    <span className="font-medium text-danger">نسبة الضعف {c.weakScore}%</span>
                    {c.lapses > 0 ? `، نسيتها ${countAr(c.lapses, TIMES)}` : ''}، تعود بعد{' '}
                    {countAr(c.nextIntervalDays, DAYS_AFTER)}
                  </>,
                ),
              )}
            </ul>
          )}
        </Section>

        {upcomingCards.length > 0 ? (
          <Section title="المواعيد القادمة">
            <ul className="card divide-y divide-line">
              {upcomingCards.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <button
                    type="button"
                    onClick={() => onOpenPage(c.pageNumber)}
                    className="relative min-w-0 truncate text-start font-medium after:absolute after:-inset-3 hover:text-primary-ink"
                  >
                    {pageTitle(c)}
                  </button>
                  <span className="tabular shrink-0 text-xs text-ink-2">{shortDate(c.dueAt)}</span>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
        <Button variant="ghost" className="w-full" onClick={() => onOpenPage(currentPage)}>
          عُد إلى صفحة {currentPage} في المصحف
        </Button>
      </div>
    </div>
  );
};
