import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Flame,
  Play,
  Sparkles,
} from 'lucide-react';
import {
  db,
  type RecallGrade,
  type ReviewLogRecord,
  type SrsCardRecord,
  type StudyMode,
} from '../db/wirdiDb';
import {
  calculatePeriodStats,
  CORE_MILESTONE_DAYS,
  recordPageReview,
  STUDY_MODES,
} from '../services/spacedRepetition';
import { getPageStructuralMeta, getSurahInfo, TOTAL_PAGES } from '../data/quranMeta';

interface WirdAndSrsPanelProps {
  currentPage: number;
  currentReciterId: string;
  listeningSecondsThisSession: number;
  onOpenPage: (page: number) => void;
  onPlayPage: (page: number) => void;
}

const GRADES: Array<{ id: RecallGrade; label: string; color: string }> = [
  { id: 'again', label: 'نسيان / إعادة', color: 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100' },
  { id: 'hard', label: 'صعب (تثبيت)', color: 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100' },
  { id: 'good', label: 'جيد', color: 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100' },
  { id: 'easy', label: 'متقن', color: 'border-teal-400 bg-teal-50 text-teal-900 hover:bg-teal-100' },
];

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
    () =>
      cards
        .filter((c) => c.dueAt <= nowMs)
        .sort((a, b) => a.dueAt - b.dueAt),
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

  const periodStats = useMemo(
    () => calculatePeriodStats(logs, statsWindow),
    [logs, statsWindow],
  );

  const maxBucketSessions = useMemo(
    () => Math.max(1, ...periodStats.dailyBuckets.map((b) => b.sessions)),
    [periodStats],
  );

  const handleRecordGrade = async (grade: RecallGrade) => {
    const durationSec = Math.max(60, sessionMinutes * 60 + Math.round(listeningSecondsThisSession));
    const updated = await recordPageReview({
      pageNumber: targetPage,
      mode: selectedMode,
      grade,
      durationSec,
      reciterId: currentReciterId,
    });
    const nextDateStr = new Date(updated.dueAt).toLocaleDateString('ar-EG', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
    setFeedbackMsg(
      `تم تسجيل جلسة صفحة ${updated.pageNumber} — المراجعة القادمة بعد ${updated.nextIntervalDays} يوم (${nextDateStr}).`,
    );
    await reloadData();
  };

  const targetMeta = useMemo(() => getPageStructuralMeta(targetPage), [targetPage]);
  const targetSurah = useMemo(() => getSurahInfo(targetMeta.firstSurah), [targetMeta.firstSurah]);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Core Schedule Explanation Banner */}
      <div className="rounded-3xl border border-[#d9c59a] bg-gradient-to-l from-[#0f2e25] to-[#1a493b] p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#f6de9b]">
              <Sparkles className="h-5 w-5" />
              <span>محرك التكرار المتباعد الهجين (FSRS + جدول 1، 2، 4، 7، 14، 30)</span>
            </h2>
            <p className="mt-1 text-xs text-emerald-100/85 sm:text-sm">
              يدمج خوارزمية <code className="rounded bg-white/15 px-1">ts-fsrs</code> مع الجدول القرآني الأساسي
              ويفرّق بين الاستماع الخلفي، المركز، متابعة المصحف، الاسترجاع النشط، والتسميع الفعلي.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {CORE_MILESTONE_DAYS.map((day) => (
              <span
                key={day}
                className="rounded-xl border border-[#f6de9b]/40 bg-white/10 px-2.5 py-1 text-xs font-bold text-[#f6de9b]"
              >
                اليوم {day}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Record a New Study / Review Session */}
      <div className="rounded-3xl border border-[#d9c59a] bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[#0f2e25]">تسجيل جلسة ورد أو مراجعة</h3>
            <p className="text-xs text-[#5c6d66]">
              صفحة {targetPage} • سورة {targetSurah.nameAr} • الجزء {targetMeta.juzNumber}
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-2.5 py-1.5">
              <span>الصفحة:</span>
              <input
                type="number"
                min={1}
                max={TOTAL_PAGES}
                value={targetPage}
                onChange={(e) => setTargetPage(Math.max(1, Math.min(TOTAL_PAGES, Number(e.target.value) || 1)))}
                className="w-12 bg-transparent text-center font-bold text-[#0f2e25]"
              />
            </label>
            <label className="flex items-center gap-1.5 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-2.5 py-1.5">
              <span>المدة (دقيقة):</span>
              <input
                type="number"
                min={1}
                max={180}
                value={sessionMinutes}
                onChange={(e) => setSessionMinutes(Math.max(1, Number(e.target.value) || 1))}
                className="w-12 bg-transparent text-center font-bold text-[#0f2e25]"
              />
            </label>
          </div>
        </div>

        {/* 5 Learning Modes Selector */}
        <div className="mt-4">
          <p className="mb-2 text-xs font-bold text-[#0f2e25]">1. اختر نوع التفاعل في الجلسة:</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {STUDY_MODES.map((m) => {
              const active = selectedMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMode(m.id)}
                  className={`rounded-2xl border p-3 text-right transition ${
                    active
                      ? 'border-[#0f2e25] bg-[#0f2e25] text-white shadow-sm'
                      : 'border-[#d9c59a]/80 bg-[#fdfaf2] text-[#0f2e25] hover:border-[#b88a2d]'
                  }`}
                >
                  <div className="text-xs font-extrabold">{m.labelAr}</div>
                  <div className={`mt-1 text-[10px] leading-relaxed ${active ? 'text-emerald-100/85' : 'text-[#5c6d66]'}`}>
                    {m.descriptionAr}
                  </div>
                  <div className={`mt-1.5 text-[10px] font-bold ${active ? 'text-[#f6de9b]' : 'text-[#8b6621]'}`}>
                    وزن التثبيت: {Math.round(m.depthWeight * 100)}%
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Recall Rating Buttons */}
        <div className="mt-4">
          <p className="mb-2 text-xs font-bold text-[#0f2e25]">2. قيّم جودة التذكر لتحديث موعد المراجعة:</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {GRADES.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => void handleRecordGrade(g.id)}
                className={`rounded-2xl border px-4 py-2.5 text-sm font-extrabold transition active:scale-98 ${g.color}`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>

        {feedbackMsg ? (
          <div className="mt-3 flex items-center gap-2 rounded-2xl bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>{feedbackMsg}</span>
          </div>
        ) : null}
      </div>

      {/* Due Today & Weak Passages Columns */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Due Reviews */}
        <div className="rounded-3xl border border-[#d9c59a] bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-[#0f2e25]">
              <CalendarClock className="h-4 w-4 text-[#b88a2d]" />
              <span>مراجعات مستحقة الآن ({dueCards.length})</span>
            </h3>
          </div>
          {dueCards.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-[#d9c59a] p-5 text-center text-xs text-[#5c6d66]">
              لا توجد مراجعات متأخرة حالياً. ابدأ بتسجيل جلسة لصفحتك اليومية ليبني النظام جدول الأيام (1، 2، 4، 7، 14، 30).
            </p>
          ) : (
            <div className="space-y-2">
              {dueCards.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/60 px-3 py-2.5"
                >
                  <div>
                    <div className="text-xs font-extrabold text-[#0f2e25]">{c.title}</div>
                    <div className="text-[11px] text-[#5c6d66]">
                      المرحلة: اليوم {CORE_MILESTONE_DAYS[Math.min(c.milestoneIndex, 5)]} • المراجعات: {c.reviewCount}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onPlayPage(c.pageNumber)}
                      className="rounded-xl bg-[#0f2e25] p-2 text-[#f6de9b] hover:bg-[#19473a]"
                      title="تشغيل الصفحة"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPage(c.pageNumber)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#0f2e25]/25 bg-white px-2.5 py-1.5 text-xs font-bold text-[#0f2e25]"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>فتح</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {upcomingCards.length > 0 ? (
            <div className="mt-4 border-t border-[#d9c59a]/60 pt-3">
              <h4 className="mb-2 text-xs font-bold text-[#5c6d66]">المواعيد القادمة المجدولة:</h4>
              <div className="space-y-1.5">
                {upcomingCards.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between rounded-xl bg-[#fdfaf2] px-3 py-1.5 text-xs"
                  >
                    <span className="font-bold text-[#0f2e25]">{c.title}</span>
                    <span className="text-[11px] text-[#5c6d66]">
                      بعد {c.nextIntervalDays} يوم ({new Date(c.dueAt).toLocaleDateString('ar-EG')})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* Weak Passages List (Feature #5) */}
        <div className="rounded-3xl border border-[#d9c59a] bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-[#0f2e25]">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              <span>قائمة المقاطع الضعيفة التي تحتاج مراجعة ({weakPassages.length})</span>
            </h3>
          </div>
          {weakPassages.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-[#d9c59a] p-5 text-center text-xs text-[#5c6d66]">
              ممتاز! لا توجد مقاطع ضعيفة مسجلة حالياً. أي صفحة تُقيّم بـ «نسيان» أو «صعب» تظهر هنا تلقائياً بأولوية قصوى.
            </p>
          ) : (
            <div className="space-y-2">
              {weakPassages.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50/60 px-3 py-2.5"
                >
                  <div>
                    <div className="flex items-center gap-2 text-xs font-extrabold text-red-950">
                      <span>{c.title}</span>
                      <span className="rounded-md bg-red-200 px-1.5 py-0.5 text-[10px] font-bold text-red-900">
                        ضعف {c.weakScore}%
                      </span>
                    </div>
                    <div className="text-[11px] text-red-800/80">
                      مرات التعثر: {c.lapses} • المراجعة القادمة بعد {c.nextIntervalDays} يوم
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onPlayPage(c.pageNumber)}
                      className="rounded-xl bg-red-700 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-red-800"
                    >
                      تكرار صوتي
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPage(c.pageNumber)}
                      className="rounded-xl border border-red-300 bg-white px-2.5 py-1.5 text-xs font-bold text-red-900"
                    >
                      المصحف
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Weekly & Monthly Statistics (Feature #6) */}
      <div className="rounded-3xl border border-[#d9c59a] bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-[#0f2e25]">
            <BarChart3 className="h-4 w-4 text-[#b88a2d]" />
            <span>الإحصائيات الأسبوعية والشهرية</span>
          </h3>
          <div className="flex items-center gap-1 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] p-1 text-xs">
            <button
              type="button"
              onClick={() => setStatsWindow(7)}
              className={`rounded-lg px-3 py-1 font-bold ${
                statsWindow === 7 ? 'bg-[#0f2e25] text-[#f6de9b]' : 'text-[#5c6d66]'
              }`}
            >
              آخر 7 أيام
            </button>
            <button
              type="button"
              onClick={() => setStatsWindow(30)}
              className={`rounded-lg px-3 py-1 font-bold ${
                statsWindow === 30 ? 'bg-[#0f2e25] text-[#f6de9b]' : 'text-[#5c6d66]'
              }`}
            >
              آخر 30 يوماً
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl bg-[#fdfaf2] p-3 text-center">
            <div className="text-xl font-extrabold text-[#0f2e25]">{periodStats.totalSessions}</div>
            <div className="text-[11px] font-semibold text-[#5c6d66]">إجمالي الجلسات</div>
          </div>
          <div className="rounded-2xl bg-[#fdfaf2] p-3 text-center">
            <div className="text-xl font-extrabold text-[#0f2e25]">{periodStats.totalMinutes} د</div>
            <div className="text-[11px] font-semibold text-[#5c6d66]">دقائق الورد والتلاوة</div>
          </div>
          <div className="rounded-2xl bg-[#fdfaf2] p-3 text-center">
            <div className="text-xl font-extrabold text-[#0f2e25]">{periodStats.uniquePagesReviewed}</div>
            <div className="text-[11px] font-semibold text-[#5c6d66]">صفحات مُراجَعة</div>
          </div>
          <div className="rounded-2xl bg-[#fdfaf2] p-3 text-center">
            <div className="flex items-center justify-center gap-1 text-xl font-extrabold text-emerald-800">
              <Flame className="h-4 w-4 text-[#b88a2d]" />
              <span>{periodStats.recitationSessions}</span>
            </div>
            <div className="text-[11px] font-semibold text-[#5c6d66]">جلسات استرجاع وتسميع</div>
          </div>
        </div>

        {/* Clean Responsive Bar Chart */}
        <div className="mt-5 flex h-36 items-end gap-1.5 overflow-x-auto pb-2 pt-4">
          {periodStats.dailyBuckets.map((b) => {
            const pct = Math.max(6, Math.round((b.sessions / maxBucketSessions) * 100));
            return (
              <div key={b.dateKey} className="flex min-w-[20px] flex-1 flex-col items-center gap-1">
                <div
                  title={`${b.label}: ${b.sessions} جلسة (${b.minutes} دقيقة)`}
                  style={{ height: `${b.sessions === 0 ? 6 : pct}%` }}
                  className={`w-full max-w-[26px] rounded-t-lg transition-all ${
                    b.sessions > 0 ? 'bg-[#0f2e25]' : 'bg-[#e6decb]'
                  }`}
                />
                {statsWindow === 7 || Number(b.label.split('/')[0]) % 5 === 0 ? (
                  <span className="text-[9px] font-semibold text-[#5c6d66]">{b.label}</span>
                ) : (
                  <span className="text-[9px] text-transparent">.</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
