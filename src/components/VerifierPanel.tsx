import React, { useEffect, useState } from 'react';
import { AlertOctagon, CheckCircle2, Play, ShieldAlert, ShieldCheck } from 'lucide-react';
import { runLivePageVerification, type PageVerificationReport } from '../services/mushafVerifier';
import { TOTAL_PAGES } from '../data/quranMeta';

interface VerifierPanelProps {
  initialPage: number;
}

export const VerifierPanel: React.FC<VerifierPanelProps> = ({ initialPage }) => {
  const [pageNum, setPageNum] = useState(initialPage);
  const [report, setReport] = useState<PageVerificationReport | null>(null);
  const [batchReports, setBatchReports] = useState<PageVerificationReport[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPageNum(initialPage);
  }, [initialPage]);

  const handleVerifySingle = async (target = pageNum) => {
    setRunning(true);
    setError(null);
    setBatchReports([]);
    try {
      const res = await runLivePageVerification(target);
      setReport(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'فشل التحقق من الصفحة');
    } finally {
      setRunning(false);
    }
  };

  const handleVerifySampleBatch = async () => {
    setRunning(true);
    setError(null);
    setReport(null);
    try {
      // Audit representative Mushaf pages: Al-Fatiha (1), Al-Baqara start (2), standard 15-line page (3),
      // Ayat al-Kursi page (42), Al-Kahf (293), Yasin (440), Juz Amma (582), final page (604)
      const samplePages = [1, 2, 3, 42, 293, 440, 582, 604];
      const results: PageVerificationReport[] = [];
      for (const p of samplePages) {
        results.push(await runLivePageVerification(p));
      }
      setBatchReports(results);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'فشل فحص العينة');
    } finally {
      setRunning(false);
    }
  };

  const batchAllPassed = batchReports.length > 0 && batchReports.every((r) => r.publishGatePassed);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="rounded-3xl border border-[#d9c59a] bg-gradient-to-l from-[#0f2e25] to-[#1a493b] p-5 text-white shadow-md">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-[#f6de9b]">
          <ShieldCheck className="h-5 w-5" />
          <span>نظام مقارنة ومطابقة النص القرآني والصفحات (بوابة النشر)</span>
        </h2>
        <p className="mt-1 text-xs text-emerald-100/85 sm:text-sm">
          يقارن كل صفحة بين مصدر مصحف المدينة (<code className="rounded bg-white/15 px-1">Quran.com v4</code>)
          والمصدر المرجعي المستقل (<code className="rounded bg-white/15 px-1">AlQuran Cloud / Tanzil</code>)
          وهيكل مجمع الملك فهد (<code className="rounded bg-white/15 px-1">quran-meta/hafs</code>): النص العثماني،
          ترتيب الكلمات، عدد الكلمات في كل سطر، عدد الأسطر (15 سطراً)، رقم الصفحة، البداية والنهاية، وعلامات الوقف.
        </p>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#d9c59a] bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-xl border border-[#d9c59a] bg-[#fdfaf2] px-3 py-1.5 text-xs font-bold text-[#0f2e25]">
            <span>فحص صفحة رقم:</span>
            <input
              type="number"
              min={1}
              max={TOTAL_PAGES}
              value={pageNum}
              onChange={(e) => setPageNum(Math.max(1, Math.min(TOTAL_PAGES, Number(e.target.value) || 1)))}
              className="w-14 bg-transparent text-center font-extrabold"
            />
          </label>
          <button
            type="button"
            disabled={running}
            onClick={() => void handleVerifySingle(pageNum)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f2e25] px-4 py-2 text-xs font-bold text-[#f6de9b] hover:bg-[#19473a] disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{running ? 'جارٍ المطابقة...' : 'فحص ومطابقة الصفحة'}</span>
          </button>
        </div>

        <button
          type="button"
          disabled={running}
          onClick={() => void handleVerifySampleBatch()}
          className="rounded-xl border border-[#0f2e25]/30 bg-[#f2e8d0] px-4 py-2 text-xs font-extrabold text-[#0f2e25] hover:bg-[#e7d8b3] disabled:opacity-50"
        >
          فحص عينة شاملة (8 صفحات محورية: 1، 2، 3، 42، 293، 440، 582، 604)
        </button>
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-300 bg-red-50 p-4 text-xs font-bold text-red-800">{error}</div>
      ) : null}

      {/* Single Page Detailed Report */}
      {report ? (
        <div className="space-y-4">
          {/* Publish Gate Status */}
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-3xl border p-4 ${
              report.publishGatePassed
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                : 'border-red-300 bg-red-50 text-red-950'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {report.publishGatePassed ? (
                <CheckCircle2 className="h-6 w-6 text-emerald-700" />
              ) : (
                <AlertOctagon className="h-6 w-6 text-red-700" />
              )}
              <div>
                <div className="text-sm font-extrabold">
                  {report.publishGatePassed
                    ? `بوابة النشر: ناجحة ✓ — صفحة ${report.pageNumber} مطابقة للمصحف المرجعي`
                    : `بوابة النشر: محظورة ✗ — توجد أخطاء مطابقة في صفحة ${report.pageNumber}`}
                </div>
                <div className="text-xs opacity-80">
                  المصادر: {report.primarySource} ↔ {report.secondarySource} ↔ {report.referenceSource}
                </div>
              </div>
            </div>
            <div className="text-xs font-bold">
              الأخطاء الحرجة: {report.issues.filter((i) => i.severity === 'critical').length} • التنبيهات:{' '}
              {report.issues.filter((i) => i.severity === 'warning').length}
            </div>
          </div>

          {/* Summary Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-[#d9c59a] bg-white p-3">
              <div className="text-[11px] text-[#5c6d66]">بداية الصفحة</div>
              <div className="mt-0.5 text-sm font-extrabold text-[#0f2e25]">
                {report.startVerseActual}{' '}
                <span className="text-[11px] font-normal text-emerald-700">(المتوقع: {report.startVerseExpected})</span>
              </div>
            </div>
            <div className="rounded-2xl border border-[#d9c59a] bg-white p-3">
              <div className="text-[11px] text-[#5c6d66]">نهاية الصفحة</div>
              <div className="mt-0.5 text-sm font-extrabold text-[#0f2e25]">
                {report.endVerseActual}{' '}
                <span className="text-[11px] font-normal text-emerald-700">(المتوقع: {report.endVerseExpected})</span>
              </div>
            </div>
            <div className="rounded-2xl border border-[#d9c59a] bg-white p-3">
              <div className="text-[11px] text-[#5c6d66]">عدد الآيات</div>
              <div className="mt-0.5 text-sm font-extrabold text-[#0f2e25]">
                {report.verseCountActual} / {report.verseCountExpected}
              </div>
            </div>
            <div className="rounded-2xl border border-[#d9c59a] bg-white p-3">
              <div className="text-[11px] text-[#5c6d66]">عدد الأسطر</div>
              <div className="mt-0.5 text-sm font-extrabold text-[#0f2e25]">
                {report.lineCount} سطراً (الحد: {report.expectedMaxLines})
              </div>
            </div>
          </div>

          {/* Issues List (if any) */}
          {report.issues.length > 0 ? (
            <div className="rounded-3xl border border-amber-300 bg-white p-4">
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                <ShieldAlert className="h-4 w-4" />
                <span>الملاحظات والأخطاء المرصودة ({report.issues.length})</span>
              </h3>
              <div className="space-y-2">
                {report.issues.map((issue, idx) => (
                  <div
                    key={idx}
                    className={`rounded-xl p-2.5 text-xs ${
                      issue.severity === 'critical' ? 'bg-red-50 text-red-900' : 'bg-amber-50 text-amber-950'
                    }`}
                  >
                    <div className="font-bold">
                      [{issue.severity === 'critical' ? 'حرج' : 'تنبيه'}] {issue.message}{' '}
                      {issue.verseKey ? `(${issue.verseKey})` : ''}
                    </div>
                    {issue.expected || issue.actual ? (
                      <div className="mt-1 text-[11px] opacity-85">
                        المتوقع: {issue.expected} | الفعلي: {issue.actual}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Line-by-Line Madani Mushaf Audit Table */}
          <div className="overflow-x-auto rounded-3xl border border-[#d9c59a] bg-white p-4">
            <h3 className="mb-3 text-xs font-extrabold text-[#0f2e25]">
              تدقيق السطور والكلمات ومواضع الآيات وعلامات الوقف (صفحة {report.pageNumber})
            </h3>
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-[#d9c59a] text-[#5c6d66]">
                  <th className="py-2 pl-3">رقم السطر</th>
                  <th className="py-2 pl-3">عدد الكلمات</th>
                  <th className="py-2 pl-3">فواصل الآيات</th>
                  <th className="py-2 pl-3">علامات الوقف</th>
                  <th className="py-2">الآيات في السطر</th>
                </tr>
              </thead>
              <tbody>
                {report.lines.map((ln) => (
                  <tr key={ln.lineNumber} className="border-b border-[#f0e7d5] last:border-0">
                    <td className="py-1.5 pl-3 font-bold text-[#0f2e25]">سطر {ln.lineNumber}</td>
                    <td className="py-1.5 pl-3">{ln.wordCount} كلمة</td>
                    <td className="py-1.5 pl-3">{ln.ayahMarkers}</td>
                    <td className="py-1.5 pl-3 font-uthmani text-base">
                      {ln.waqfSigns.length ? ln.waqfSigns.join(' ') : '—'}
                    </td>
                    <td className="py-1.5 font-mono text-[11px] text-[#5c6d66]">{ln.verseKeys.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Batch Results */}
      {batchReports.length > 0 ? (
        <div className="space-y-3 rounded-3xl border border-[#d9c59a] bg-white p-4">
          <div
            className={`rounded-2xl p-3 text-xs font-extrabold ${
              batchAllPassed ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-900'
            }`}
          >
            {batchAllPassed
              ? `✓ اجتازت جميع الصفحات الـ ${batchReports.length} بوابة النشر والمطابقة بنجاح تام!`
              : '✗ فشلت صفحة أو أكثر في بوابة النشر — يرجى مراجعة الأخطاء أدناه.'}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {batchReports.map((r) => (
              <button
                key={r.pageNumber}
                type="button"
                onClick={() => setReport(r)}
                className="flex items-center justify-between rounded-2xl border border-[#d9c59a]/70 bg-[#fdfaf2] p-3 text-right hover:border-[#0f2e25]"
              >
                <div>
                  <div className="text-xs font-extrabold text-[#0f2e25]">
                    صفحة {r.pageNumber} ({r.startVerseActual} ← {r.endVerseActual})
                  </div>
                  <div className="text-[11px] text-[#5c6d66]">
                    {r.verseCountActual} آية • {r.lineCount} سطراً
                  </div>
                </div>
                <span
                  className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                    r.publishGatePassed ? 'bg-emerald-100 text-emerald-900' : 'bg-red-100 text-red-900'
                  }`}
                >
                  {r.publishGatePassed ? 'مطابقة ✓' : 'خطأ ✗'}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
};
