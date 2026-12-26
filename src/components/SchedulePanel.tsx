import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, CalendarRange, CheckCircle2, Infinity as InfinityIcon, Sparkles, Volume2 } from 'lucide-react';
import type { ReviewLogRecord, SrsCardRecord } from '../db/wirdiDb';
import {
  buildContinuousSchedule,
  DEFAULT_CONTINUOUS_PLAN,
  getAllPlanData,
  HALF_HIZB_REPEAT_SCHEDULE,
  markPeriodTaskCompleted,
  type ContinuousPlanConfig,
  type PeriodTaskItem,
} from '../services/continuousPlan';
import { audioEngine, type AudioEngineSnapshot } from '../services/audioEngine';
import { formatShortArabicTime } from './HomeDashboard';

interface SchedulePanelProps {
  audioSnap: AudioEngineSnapshot;
  onOpenMushafPage: (page: number) => void;
  refreshSignal: number;
  onPlanMutated: () => void;
}

export const SchedulePanel: React.FC<SchedulePanelProps> = ({
  audioSnap,
  onOpenMushafPage,
  refreshSignal,
  onPlanMutated,
}) => {
  const [subTab, setSubTab] = useState<'week' | 'month' | 'guide'>('week');
  const [plan, setPlan] = useState<ContinuousPlanConfig>(DEFAULT_CONTINUOUS_PLAN);
  const [cards, setCards] = useState<SrsCardRecord[]>([]);
  const [logs, setLogs] = useState<ReviewLogRecord[]>([]);

  useEffect(() => {
    void getAllPlanData().then((d) => {
      setPlan(d.plan);
      setCards(d.cards);
      setLogs(d.logs);
    });
  }, [refreshSignal]);

  const schedule = useMemo(
    () =>
      buildContinuousSchedule({
        plan,
        cards,
        logs,
        liveSessionListenSec: audioSnap.listeningSecondsThisSession,
      }),
    [plan, cards, logs, audioSnap.listeningSecondsThisSession],
  );

  const handlePlayPeriod = async (t: PeriodTaskItem) => {
    if (t.surahNumber) {
      if (t.startPage) onOpenMushafPage(t.startPage);
      await audioEngine.playSurah(t.surahNumber, { mode: 'surah' });
    } else if (t.startHalfHizb) {
      if (t.startPage) onOpenMushafPage(t.startPage);
      await audioEngine.playHalfHizb(t.startHalfHizb, t.spanHalfHizbs ?? plan.dailyHalfHizbs);
    }
  };

  const handleCompletePeriod = async (t: PeriodTaskItem) => {
    const updated = await markPeriodTaskCompleted(plan, t.id);
    setPlan(updated);
    onPlanMutated();
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* Clean 3-pill Switcher */}
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#d9c59a] bg-white p-1.5 shadow-xs">
        <button
          type="button"
          onClick={() => setSubTab('week')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition ${
            subTab === 'week' ? 'bg-[#0f2e25] text-[#f6de9b]' : 'text-[#5c6d66] hover:bg-[#f6f1e6]'
          }`}
        >
          <CalendarDays className="h-4 w-4" />
          <span>الأسبوع (7 أيام)</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('month')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition ${
            subTab === 'month' ? 'bg-[#0f2e25] text-[#f6de9b]' : 'text-[#5c6d66] hover:bg-[#f6f1e6]'
          }`}
        >
          <CalendarRange className="h-4 w-4" />
          <span>الشهر والختمة</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('guide')}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition ${
            subTab === 'guide' ? 'bg-[#0f2e25] text-[#f6de9b]' : 'text-[#5c6d66] hover:bg-[#f6f1e6]'
          }`}
        >
          <Sparkles className="h-4 w-4" />
          <span>نظام الخطة</span>
        </button>
      </div>

      {/* Sub-view 1: Weekly 7-Day Table + Weekly Tasks */}
      {subTab === 'week' ? (
        <div className="space-y-4">
          <div className="rounded-3xl border border-[#d9c59a] bg-white p-4 shadow-xs">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-[#0f2e25]">
                جدول الـ 7 أيام ({schedule.unitOption.labelAr} يومياً)
              </h2>
              <span className="rounded-full bg-[#f2e8d0] px-2.5 py-0.5 text-xs font-bold text-[#0f2e25]">
                {formatShortArabicTime(schedule.weeklyTotalMin)}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-[#d9c59a] text-[#5c6d66]">
                    <th className="py-2 pl-2">اليوم</th>
                    <th className="py-2 pl-2">الجديد (×2)</th>
                    <th className="py-2 pl-2">المراجعة</th>
                    <th className="py-2">الوقت</th>
                  </tr>
                </thead>
                <tbody>
                  {schedule.weeklyTable.map((row) => (
                    <tr
                      key={row.dayIndex}
                      className={`border-b border-[#f3ebd9] last:border-0 ${row.isToday ? 'bg-[#fdf3db]/70 font-bold' : ''}`}
                    >
                      <td className="py-2.5 pl-2 whitespace-nowrap text-[#0f2e25]">
                        {row.dayNameAr} {row.isToday ? '(اليوم)' : ''}
                      </td>
                      <td className="py-2.5 pl-2">
                        <button
                          type="button"
                          onClick={() =>
                            void audioEngine.playHalfHizb(row.newSegment.startHalfHizb, row.newSegment.spanHalfHizbs)
                          }
                          className="font-bold text-[#0f2e25] underline decoration-[#c8a863]"
                        >
                          {row.newSegment.shortCodeAr}
                        </button>
                      </td>
                      <td className="py-2.5 pl-2">
                        {row.reviews.length === 0 ? (
                          <span className="text-[#8a9892]">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {row.reviews.map((rv) => (
                              <button
                                key={`${rv.segment.startHalfHizb}-${rv.stageDayNumber}`}
                                type="button"
                                onClick={() =>
                                  void audioEngine.playHalfHizb(rv.segment.startHalfHizb, rv.segment.spanHalfHizbs)
                                }
                                className="rounded-md bg-[#f2e8d0] px-1.5 py-0.5 text-[10px] font-bold text-[#0f2e25]"
                              >
                                {rv.segment.shortCodeAr} (ي{rv.stageDayNumber})
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 whitespace-nowrap font-bold text-[#7a560f]">
                        {formatShortArabicTime(row.estimatedMin)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-3xl border border-[#d9c59a] bg-white p-4 shadow-xs">
            <h3 className="mb-2.5 text-sm font-extrabold text-[#0f2e25]">المهام الأسبوعية (تتجدد كل أسبوع ♾️)</h3>
            <div className="space-y-2">
              {schedule.weeklyTasks.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#fdfaf2] p-3"
                >
                  <div>
                    <div className="text-xs font-extrabold text-[#0f2e25]">{t.title}</div>
                    <div className="text-[11px] text-[#5c6d66]">{t.subtitle}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handlePlayPeriod(t)}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#0f2e25] px-2.5 py-1.5 text-[11px] font-bold text-[#f6de9b]"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>شغّل</span>
                    </button>
                    {!t.completed ? (
                      <button
                        type="button"
                        onClick={() => void handleCompletePeriod(t)}
                        className="rounded-xl border border-emerald-700/30 bg-white px-2.5 py-1.5 text-[11px] font-bold text-emerald-900"
                      >
                        تم
                      </button>
                    ) : (
                      <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Sub-view 2: Monthly Continuous Goals & Khatma */}
      {subTab === 'month' ? (
        <div className="rounded-3xl border border-[#d9c59a] bg-white p-4 shadow-xs sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-[#0f2e25]">
              <InfinityIcon className="h-4 w-4 text-[#b88a2d]" />
              <span>المهام الشهرية المستمرة — الختمة #{schedule.khatmaCycle}</span>
            </h2>
            <span className="rounded-full bg-[#0f2e25] px-2.5 py-0.5 text-xs font-bold text-[#f6de9b]">
              {schedule.khatmaPercent}%
            </span>
          </div>

          <div className="space-y-3">
            {schedule.monthlyTasks.map((t) => {
              const pct =
                t.progressTarget && t.progressTarget > 0
                  ? Math.min(100, Math.round(((t.progressCurrent ?? 0) / t.progressTarget) * 100))
                  : null;
              return (
                <div key={t.id} className="rounded-2xl border border-[#efe5cf] bg-[#fdfaf2] p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-extrabold text-[#0f2e25]">{t.title}</div>
                      <div className="mt-0.5 text-[11px] text-[#5c6d66]">{t.subtitle}</div>
                    </div>
                    <span className="shrink-0 rounded-lg bg-white px-2 py-0.5 text-[11px] font-bold text-[#7a560f]">
                      {formatShortArabicTime(t.estimatedMin)}
                    </span>
                  </div>
                  {pct !== null ? (
                    <div className="mt-2">
                      <div className="mb-1 flex justify-between text-[10px] font-bold text-[#5c6d66]">
                        <span>
                          {t.progressCurrent} / {t.progressTarget} {t.progressUnit}
                        </span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#e8dec9]">
                        <div className="h-full rounded-full bg-[#0f2e25]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Sub-view 3: Simple Plan Guide & Golden Rule */}
      {subTab === 'guide' ? (
        <div className="space-y-3 rounded-3xl border border-[#d9c59a] bg-white p-5 shadow-xs">
          <div className="rounded-2xl bg-[#0f2e25] p-4 text-white">
            <h3 className="text-sm font-extrabold text-[#f6de9b]">قاعدتك الذهبية</h3>
            <p className="mt-1 text-xs leading-relaxed text-emerald-50">
              لا تترك المقطع بعد سماعه، ولا تعِد المقطع عشرات المرات في يوم واحد. وزّع الاستماع على الأيام (1، 2، 4، 7،
              14، 30)، وارجع إليه بعد فترات متزايدة — ولا تنتظر حتى تحفظ المقطع بالكامل لتنتقل للتالي.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-2xl bg-[#fdfaf2] p-3.5">
              <h4 className="text-xs font-extrabold text-[#0f2e25]">جدول الـ 7 استماعات لكل مقطع:</h4>
              <ul className="mt-2 space-y-1 text-xs text-[#3b4c45]">
                {HALF_HIZB_REPEAT_SCHEDULE.map((s) => (
                  <li key={s.dayNumber}>• {s.labelAr}</li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl bg-[#fdfaf2] p-3.5">
              <h4 className="text-xs font-extrabold text-[#0f2e25]">صور الاستماع الثلاث والنتيجة المتوقعة:</h4>
              <ul className="mt-2 space-y-1 text-xs text-[#3b4c45]">
                <li>• <strong>استماع خلفي:</strong> أثناء العمل والانشغال.</li>
                <li>• <strong>استماع مركّز:</strong> متابعة مع القارئ.</li>
                <li>• <strong>استرجاع:</strong> توقف القارئ وتكمل الآية بنفسك.</li>
                <li className="pt-1 text-[11px] text-[#5c6d66]">
                  بعد أسبوع: ألفة • بعد شهر: تذكر تسلسل الآيات • الحفظ الفعلي يحتاج اختبار التسميع.
                </li>
              </ul>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
