import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Play, ShieldCheck, Wrench } from 'lucide-react';
import { getHalfHizbMeta, TOTAL_HALF_HIZBS } from '../data/quranMeta';
import {
  autoReconcilePlanLedger,
  DEFAULT_CONTINUOUS_PLAN,
  getAllPlanData,
  getDayKey,
  reconcileProgressLedger,
  toggleHalfHizbInLedger,
  type ContinuousPlanConfig,
} from '../services/continuousPlan';
import { audioEngine } from '../services/audioEngine';
import { plain } from '../lib/format';
import { Button, Notice, Progress, Section, cx, toast } from './ui';

interface ProgressLedgerPanelProps {
  refreshSignal: number;
  onPlanMutated: () => void;
  onOpenMushafPage: (page: number) => void;
}

/**
 * Internal Smart Progress Ledger & Integrity Guard ("سجل الإنجاز وضبط التقدم")
 * Tracks every completed Half-Hizb (1..120), guarantees seamless continuation when switching
 * between نصف حزب / حزب / حزب ونصف / حزبين (جزء), and detects/fixes any skipped gaps.
 */
export const ProgressLedgerPanel: React.FC<ProgressLedgerPanelProps> = ({
  refreshSignal,
  onPlanMutated,
  onOpenMushafPage,
}) => {
  const [plan, setPlan] = useState<ContinuousPlanConfig>(DEFAULT_CONTINUOUS_PLAN);
  const [busyHh, setBusyHh] = useState<number | null>(null);
  const [reconciling, setReconciling] = useState(false);

  const reload = async () => {
    const data = await getAllPlanData();
    setPlan(data.plan);
  };

  useEffect(() => {
    void reload();
  }, [refreshSignal]);

  const todayKey = getDayKey();
  const ledger = useMemo(
    () => reconcileProgressLedger(plan.completedHalfHizbs, todayKey),
    [plan.completedHalfHizbs, todayKey],
  );
  const completedSet = useMemo(() => new Set(ledger.completedInCycle), [ledger.completedInCycle]);
  const completedTodaySet = useMemo(() => new Set(ledger.completedToday), [ledger.completedToday]);
  const gapSet = useMemo(() => new Set(ledger.gapHalfHizbs), [ledger.gapHalfHizbs]);

  const nextMeta = useMemo(() => getHalfHizbMeta(ledger.nextHalfHizb), [ledger.nextHalfHizb]);

  const handleToggleHh = async (hh: number) => {
    setBusyHh(hh);
    try {
      const updated = await toggleHalfHizbInLedger(plan, hh);
      setPlan(updated);
      onPlanMutated();
    } finally {
      setBusyHh(null);
    }
  };

  const handleAutoReconcile = async (fillGaps: boolean) => {
    setReconciling(true);
    try {
      const updated = await autoReconcilePlanLedger(plan, fillGaps);
      setPlan(updated);
      onPlanMutated();
      toast(fillGaps ? 'تمت تسوية الفجوات وضبط نقطة الاستكمال بنجاح.' : 'تم فحص السجل وضبط نقطة الاستكمال بنجاح.');
    } finally {
      setReconciling(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Integrity Guard Summary */}
      {ledger.isContiguous ? (
        <Notice tone="ok">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <ShieldCheck className="size-4 shrink-0" />
            سجلك متسلسل وسليم 100% — عند تغيير الورد بين نصف حزب وحزب وجزء يكمل التطبيق تلقائياً من آخر نقطة وصلت إليها بلا أي خطأ أو تكرار.
          </span>
        </Notice>
      ) : (
        <div className="rounded-2xl bg-accent-soft p-4 text-sm text-accent-ink">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-5 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-semibold">
                رصد النظام فجوة غير مكتملة ({ledger.gapHalfHizbs.length}{' '}
                {ledger.gapHalfHizbs.length === 1 ? 'نصف حزب' : 'أنصاف أحزاب'}):{' '}
                {ledger.gapHalfHizbs.slice(0, 6).map((h) => `ن${h}`).join('، ')}
                {ledger.gapHalfHizbs.length > 6 ? '…' : ''}
              </p>
              <p className="text-xs leading-relaxed opacity-90">
                سيوجهك التطبيق تلقائياً لإكمال أول جزء غير مكتمل (نصف حزب {ledger.nextHalfHizb})، أو يمكنك تعليمه كمكتمل إن كنت قد أتممته خارج التطبيق.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  size="sm"
                  icon={<Play className="size-3.5 fill-current" />}
                  onClick={() => {
                    onOpenMushafPage(nextMeta.startPage);
                    void audioEngine.playHalfHizb(ledger.nextHalfHizb, 1);
                  }}
                >
                  أكمل نصف حزب {ledger.nextHalfHizb} الآن
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={reconciling}
                  icon={<Wrench className="size-3.5" />}
                  onClick={() => void handleAutoReconcile(true)}
                >
                  علّم الفجوات كمكتملة واضبط السجل
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Current Frontier & Stats */}
      <Section
        title={`موقفك الحالي — الختمة ${ledger.currentKhatmaCycle}`}
        action={
          <Button
            size="sm"
            variant="ghost"
            disabled={reconciling}
            icon={<Wrench className="size-4" />}
            onClick={() => void handleAutoReconcile(false)}
          >
            فحص وضبط السجل
          </Button>
        }
      >
        <div className="card space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="tabular text-base font-semibold">
                أكملت {ledger.completedInCycle.length} من {TOTAL_HALF_HIZBS} نصف حزب ({ledger.percentComplete}%)
              </div>
              <p className="mt-0.5 text-xs text-ink-2">
                أكملت اليوم: {ledger.completedToday.length} • المحطة القادمة: نصف حزب {ledger.nextHalfHizb} (
                {plain(nextMeta.surahRangeAr)}، ص {nextMeta.startPage}–{nextMeta.endPage})
              </p>
            </div>
            <Button
              size="sm"
              variant="tonal"
              icon={<Play className="size-3.5 fill-current" />}
              onClick={() => {
                onOpenMushafPage(nextMeta.startPage);
                void audioEngine.playHalfHizb(ledger.nextHalfHizb, 1);
              }}
            >
              تابع من ص {nextMeta.startPage}
            </Button>
          </div>
          <Progress value={ledger.percentComplete} label={`نسبة إنجاز الختمة ${ledger.currentKhatmaCycle}`} />
        </div>
      </Section>

      {/* Interactive 30-Juz (120 Half-Hizb) Map */}
      <Section
        title="سجل الأجزاء الـ 30 (120 نصف حزب)"
        hint="اضغط على أي نصف حزب لتعليمه كمكتمل أو إلغائه — يضبط التطبيق نقطة الاستكمال تلقائياً."
      >
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {Array.from({ length: 30 }, (_, idx) => {
            const juz = idx + 1;
            const startHh = idx * 4 + 1;
            const hhs = [startHh, startHh + 1, startHh + 2, startHh + 3];
            const doneCount = hhs.filter((h) => completedSet.has(h)).length;
            const juzFirstMeta = getHalfHizbMeta(startHh);
            const juzLastMeta = getHalfHizbMeta(startHh + 3);

            return (
              <div key={juz} className="card p-3.5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="tabular text-sm font-semibold">الجزء {juz}</span>
                    <span className="ms-1.5 text-xs text-ink-2">
                      ص {juzFirstMeta.startPage}–{juzLastMeta.endPage}
                    </span>
                  </div>
                  <span
                    className={cx(
                      'tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
                      doneCount === 4 ? 'bg-primary-soft text-primary-ink' : 'bg-canvas text-ink-2',
                    )}
                  >
                    {doneCount === 4 ? <CheckCircle2 className="size-3.5" /> : null}
                    {doneCount}/4
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {hhs.map((hh) => {
                    const done = completedSet.has(hh);
                    const doneToday = completedTodaySet.has(hh);
                    const isNext = hh === ledger.nextHalfHizb;
                    const isGap = gapSet.has(hh);
                    const m = getHalfHizbMeta(hh);

                    return (
                      <button
                        key={hh}
                        type="button"
                        disabled={busyHh === hh}
                        onClick={() => void handleToggleHh(hh)}
                        title={`نصف حزب ${hh} — ${plain(m.surahRangeAr)} (ص ${m.startPage}–${m.endPage})${done ? ' • مكتمل' : isNext ? ' • المحطة القادمة' : ''}`}
                        aria-pressed={done}
                        className={cx(
                          'tabular flex h-11 flex-col items-center justify-center rounded-xl border text-xs font-semibold transition',
                          done
                            ? doneToday
                              ? 'border-primary bg-primary text-on-primary'
                              : 'border-primary/40 bg-primary-soft text-primary-ink'
                            : isGap
                              ? 'border-accent bg-accent-soft text-accent-ink'
                              : isNext
                                ? 'border-primary border-dashed bg-canvas text-primary-ink'
                                : 'border-line bg-canvas text-ink-2 hover:border-line-strong hover:text-ink',
                        )}
                      >
                        <span className="flex items-center gap-0.5 leading-none">
                          {done ? <Check className="size-3 stroke-[3]" /> : null}
                          <span>ن{hh}</span>
                        </span>
                        <span className="mt-0.5 text-[10px] opacity-80">ص {m.startPage}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Section>
    </div>
  );
};
