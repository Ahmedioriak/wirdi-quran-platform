import React, { useEffect, useMemo, useState } from 'react';
import { Check, Play } from 'lucide-react';
import type { ReviewLogRecord, SrsCardRecord } from '../db/wirdiDb';
import {
  buildContinuousSchedule,
  DEFAULT_CONTINUOUS_PLAN,
  getAllPlanData,
  getSpacedRepeatSchedule,
  markPeriodTaskCompleted,
  type ContinuousPlanConfig,
  type PeriodTaskItem,
} from '../services/continuousPlan';
import { audioEngine, type AudioEngineSnapshot } from '../services/audioEngine';
import { countAr, DAYS, formatDuration, pageSpan, plain } from '../lib/format';
import { KhatmaStrip } from './KhatmaStrip';
import { Button, cx, IconButton, Progress, Section, Segmented } from './ui';

interface SchedulePanelProps {
  audioSnap: AudioEngineSnapshot;
  onOpenMushafPage: (page: number) => void;
  refreshSignal: number;
  onPlanMutated: () => void;
}

const DAY_NAME = new Intl.DateTimeFormat('ar', { weekday: 'long' });
const DAY_DATE = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long' });

export const SchedulePanel: React.FC<SchedulePanelProps> = ({
  audioSnap,
  onOpenMushafPage,
  refreshSignal,
  onPlanMutated,
}) => {
  const [tab, setTab] = useState<'week' | 'month' | 'method'>('week');
  const [plan, setPlan] = useState<ContinuousPlanConfig>(DEFAULT_CONTINUOUS_PLAN);
  const [cards, setCards] = useState<SrsCardRecord[]>([]);
  const [logs, setLogs] = useState<ReviewLogRecord[]>([]);

  useEffect(() => {
    void getAllPlanData().then((d) => {
      setPlan(d.plan);
      setCards(d.cards);
      setLogs(d.logs);
    });
  }, [refreshSignal, audioSnap.listenLogRevision]);

  const schedule = useMemo(
    () =>
      buildContinuousSchedule({
        plan,
        cards,
        logs,
        liveSessionListenSec: audioSnap.unflushedListenSec,
        liveListeningPage: audioSnap.isPlaying ? audioSnap.pageNumber : undefined,
        reciterMinPerHalfHizb: audioSnap.reciter.avgMinPerHalfHizb,
      }),
    [
      plan,
      cards,
      logs,
      audioSnap.unflushedListenSec,
      audioSnap.isPlaying,
      audioSnap.pageNumber,
      audioSnap.reciter.avgMinPerHalfHizb,
    ],
  );

  const handlePlayPeriod = async (t: PeriodTaskItem) => {
    if (t.startPage) onOpenMushafPage(t.startPage);
    if (t.surahNumber) {
      await audioEngine.playSurah(t.surahNumber, { mode: 'surah' });
    } else if (t.startHalfHizb) {
      await audioEngine.playHalfHizb(t.startHalfHizb, t.spanHalfHizbs ?? plan.dailyHalfHizbs);
    }
  };

  const handleCompletePeriod = async (t: PeriodTaskItem) => {
    setPlan(await markPeriodTaskCompleted(plan, t.id));
    onPlanMutated();
  };

  const today = Date.now();
  const maxMin = Math.max(1, ...schedule.weeklyTable.map((r) => r.estimatedMin));

  const taskRow = (t: PeriodTaskItem) => {
    const pct =
      t.progressTarget && t.progressTarget > 0
        ? Math.min(100, Math.round(((t.progressCurrent ?? 0) / t.progressTarget) * 100))
        : null;
    return (
      <li key={t.id} className="p-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h3 className={cx('text-sm leading-relaxed font-medium', t.completed && 'text-ink-2')}>{plain(t.title)}</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{plain(t.subtitle)}</p>
          </div>
          <IconButton
            label={`شغّل: ${plain(t.title)}`}
            onClick={() => void handlePlayPeriod(t)}
            className="bg-primary-soft text-primary-ink"
          >
            <Play className="size-4 fill-current" />
          </IconButton>
        </div>
        {pct !== null ? (
          <div className="mt-3">
            <Progress value={pct} label={t.title} />
            <p className="tabular mt-1.5 text-xs text-ink-2">
              {t.progressCurrent} من {t.progressTarget} {t.progressUnit}
            </p>
          </div>
        ) : null}
        {t.completed ? (
          <p className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-primary-ink">
            <Check className="size-4" />
            أُنجزت
          </p>
        ) : t.period === 'weekly' ? (
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void handleCompletePeriod(t)}>
            سجّل الإنجاز
          </Button>
        ) : null}
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Segmented
        label="عرض الخطة"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'week', label: 'الأسبوع' },
          { value: 'month', label: 'الختمة' },
          { value: 'method', label: 'طريقة الخطة' },
        ]}
      />

      {tab === 'week' ? (
        <>
          <Section
            title="الأيام السبعة القادمة"
            hint={`${schedule.unitOption.labelAr} يومياً، ومجموعها ${formatDuration(schedule.weeklyTotalMin)}`}
          >
            <ol className="card divide-y divide-line overflow-hidden">
              {schedule.weeklyTable.map((row, offset) => {
                const d = new Date(today + offset * 86_400_000);
                return (
                  <li key={row.dayIndex} className={cx('p-4', row.isToday && 'bg-accent-soft')}>
                    <div className="flex items-start gap-3">
                      <div className="w-18 shrink-0 sm:w-28">
                        <div className="text-sm font-semibold">{row.isToday ? 'اليوم' : DAY_NAME.format(d)}</div>
                        <div className="tabular mt-0.5 text-xs text-ink-2">{DAY_DATE.format(d)}</div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() =>
                            void audioEngine.playHalfHizb(row.newSegment.startHalfHizb, row.newSegment.spanHalfHizbs)
                          }
                          aria-label={`شغّل ${row.newSegment.shortCodeAr}`}
                          className="group relative block text-start after:absolute after:-inset-1.5"
                        >
                          <span className="flex items-center gap-1.5 text-sm font-semibold group-hover:text-primary-ink">
                            {row.newSegment.shortCodeAr}
                            <Play className="size-3 fill-current text-primary" />
                          </span>
                          <span className="tabular mt-0.5 block text-xs leading-relaxed text-ink-2">
                            {plain(row.newSegment.surahRangeAr)}،{' '}
                            <span className="whitespace-nowrap">
                              {pageSpan(row.newSegment.startPage, row.newSegment.endPage)}
                            </span>
                          </span>
                        </button>
                        {row.reviews.length > 0 ? (
                          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                            <span className="text-ink-2">ومراجعة</span>
                            {row.reviews.map((rv) => (
                              <button
                                key={`${rv.segment.startHalfHizb}-${rv.stageDayNumber}`}
                                type="button"
                                onClick={() =>
                                  void audioEngine.playHalfHizb(rv.segment.startHalfHizb, rv.segment.spanHalfHizbs)
                                }
                                aria-label={`شغّل ${rv.stageLabelAr}: ${rv.segment.shortCodeAr}`}
                                className="relative rounded-lg bg-primary-soft px-2 py-1 font-medium text-primary-ink after:absolute after:-inset-1.5 hover:bg-sunken"
                              >
                                {rv.segment.shortCodeAr}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <div className="w-20 shrink-0 text-end">
                        <div className="tabular text-xs font-medium">{formatDuration(row.estimatedMin)}</div>
                        <div className="tabular text-[10px] text-ink-2">
                          {row.totalListens === 2
                            ? 'جولتان'
                            : row.totalListens <= 10
                              ? `${row.totalListens} جولات`
                              : `${row.totalListens} جولة`}
                        </div>
                        <div className="mt-1 flex h-1.5 justify-start overflow-hidden rounded-full bg-sunken" aria-hidden="true">
                          <span
                            className={cx('rounded-full', row.isToday ? 'bg-accent' : 'bg-primary')}
                            style={{ width: `${(row.estimatedMin / maxMin) * 100}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </Section>

          <Section title="مهام الأسبوع" hint="تتجدد كل أسبوع">
            <ul className="card divide-y divide-line">{schedule.weeklyTasks.map(taskRow)}</ul>
          </Section>
        </>
      ) : null}

      {tab === 'month' ? (
        <>
          <Section
            title={`الختمة ${schedule.khatmaCycle}`}
            hint={`تختم كل ${countAr(schedule.unitOption.khatmaDays, DAYS)} بهذا المقدار`}
          >
            <div className="card p-4 sm:p-5">
              <KhatmaStrip segment={schedule.todaySegment} percent={schedule.khatmaPercent} numbered />
              <div className="mt-4 flex gap-5 text-xs text-ink-2">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-3 rounded-[4px] bg-primary" />
                  أنجزته
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-3 rounded-[4px] bg-accent" />
                  ورد اليوم
                </span>
              </div>
            </div>
          </Section>
          <Section title="مهام الشهر" hint={`بقي ${formatDuration(schedule.monthlyRemainingMin)} هذا الشهر`}>
            <ul className="card divide-y divide-line">{schedule.monthlyTasks.map(taskRow)}</ul>
          </Section>
        </>
      ) : null}

      {tab === 'method' ? (
        <>
          <section className="on-ground rounded-[1.75rem] bg-ground p-6 text-on-ground sm:p-8">
            <h2 className="font-kufi text-2xl leading-snug font-semibold">
              {(() => {
                const total30 = schedule.dayOneRepeats + 5 * schedule.reviewRepeats;
                if (total30 === 7) return 'سبع مرات على ثلاثين يوماً';
                if (total30 === 8) return 'ثماني مرات على ثلاثين يوماً';
                if (total30 === 9) return 'تسع مرات على ثلاثين يوماً';
                if (total30 === 10) return 'عشر مرات على ثلاثين يوماً';
                return `${total30} مرة على ثلاثين يوماً`;
              })()}
            </h2>
            <p className="mt-2 max-w-prose text-sm leading-loose text-on-ground-2">
              تستمع للمقطع الجديد {schedule.dayOneRepeats} مرات يومياً، وعند حلول مراجعات الدروس السابقة تُضاف{' '}
              {schedule.reviewRepeats === 2 ? 'مرتين لكل مراجعة' : 'مرة لكل مراجعة'} فوق وردك اليومي.
            </p>
            {/* Real spacing: the gap between stops is the gap between days */}
            <ol className="relative mt-8 mb-2 h-16" aria-label="مواعيد الاستماع">
              <span aria-hidden="true" className="absolute inset-x-2 top-3 h-0.5 bg-white/25" />
              {getSpacedRepeatSchedule(schedule.dayOneRepeats, schedule.reviewRepeats, schedule.reviewCadence).map((s) => {
                const x = (Math.log(s.dayNumber) / Math.log(30)) * 92;
                return (
                  <li key={s.dayNumber} className="absolute top-0 flex w-8 flex-col items-center" style={{ insetInlineStart: `${x}%` }}>
                    <span className="tabular flex size-6 items-center justify-center rounded-full bg-accent text-xs font-semibold text-on-accent">
                      {s.listensRequired}
                    </span>
                    <span className="tabular mt-1.5 text-center text-xs leading-tight whitespace-nowrap">
                      يوم
                      <br />
                      {s.dayNumber}
                    </span>
                  </li>
                );
              })}
            </ol>
            <p className="mt-4 text-xs text-on-ground-2">الرقم داخل الدائرة هو عدد مرات الاستماع في ذلك اليوم.</p>
          </section>

          <Section title="ثلاث صور للاستماع">
            <dl className="card divide-y divide-line">
              {[
                ['استماع خلفي', 'أثناء العمل والانشغال، ليألف سمعك المقطع.'],
                ['استماع مركّز', 'تتابع مع القارئ في المصحف.'],
                ['استرجاع', 'يتوقف القارئ وتكمل الآية بنفسك.'],
              ].map(([term, desc]) => (
                <div key={term} className="px-4 py-3.5">
                  <dt className="text-sm font-semibold">{term}</dt>
                  <dd className="mt-0.5 text-[13px] leading-relaxed text-ink-2">{desc}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section title="ماذا تتوقع">
            <p className="card p-4 text-sm leading-loose">
              بعد أسبوع تألف المقطع، وبعد شهر تتذكر تسلسل آياته. أما الحفظ الفعلي فيحتاج إلى أن تختبر نفسك بالتسميع.
            </p>
          </Section>
        </>
      ) : null}
    </div>
  );
};
