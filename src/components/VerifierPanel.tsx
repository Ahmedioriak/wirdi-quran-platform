import React, { useEffect, useState } from 'react';
import { runLivePageVerification, wasComparedWithReference, type PageVerificationReport } from '../services/mushafVerifier';
import { TOTAL_PAGES } from '../data/quranMeta';
import { Button, cx, Notice, NumberField, Section } from './ui';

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
      setError(e instanceof Error && /[\u0600-\u06FF]/.test(e.message) ? e.message : 'لم تكتمل المطابقة. تحقق من اتصالك وأعد المحاولة.');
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
      setError(e instanceof Error && /[\u0600-\u06FF]/.test(e.message) ? e.message : 'لم تكتمل المطابقة. تحقق من اتصالك وأعد المحاولة.');
    } finally {
      setRunning(false);
    }
  };

  const batchAllPassed = batchReports.length > 0 && batchReports.every((r) => r.publishGatePassed);
  const batchCompared = batchReports.every(wasComparedWithReference);
  const compared = report ? wasComparedWithReference(report) : true;

  const critical = report?.issues.filter((i) => i.severity === 'critical').length ?? 0;
  const warnings = report?.issues.filter((i) => i.severity === 'warning').length ?? 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <p className="px-1 text-sm leading-relaxed text-ink-2">
        تُقارن الصفحة بين مصدر مصحف المدينة ومصدر مرجعي مستقل: النص العثماني، وترتيب الكلمات، وعدد الأسطر، وبداية الصفحة
        ونهايتها، وعلامات الوقف.
      </p>

      <div className="card space-y-3 p-4">
        <NumberField label="رقم الصفحة" value={pageNum} min={1} max={TOTAL_PAGES} onChange={setPageNum} />
        <div className="grid gap-2 sm:grid-cols-2">
          <Button loading={running} onClick={() => void handleVerifySingle(pageNum)}>
            طابق الصفحة {pageNum}
          </Button>
          <Button variant="outline" disabled={running} onClick={() => void handleVerifySampleBatch()}>
            طابق عينة من 8 صفحات
          </Button>
        </div>
      </div>

      <div aria-live="polite" className="space-y-6">
        {error ? <Notice tone="error">{error}</Notice> : null}

        {batchReports.length > 0 ? (
          <Section title="نتيجة العينة">
            <Notice tone={!batchAllPassed ? 'error' : batchCompared ? 'ok' : 'warn'}>
              {!batchAllPassed
                ? 'في العينة صفحة أو أكثر غير مطابقة.'
                : batchCompared
                  ? 'كل صفحات العينة مطابقة للمرجع.'
                  : 'بنية الصفحات سليمة، لكن المصدر المرجعي غير متاح الآن، فلم يُقارن نص بعضها. أعد المحاولة لاحقاً.'}
            </Notice>
            <ul className="card mt-3 divide-y divide-line overflow-hidden">
              {batchReports.map((r) => (
                <li key={r.pageNumber}>
                  <button
                    type="button"
                    onClick={() => setReport(r)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start active:scale-100! hover:bg-primary-soft"
                  >
                    <span>
                      <span className="block text-sm font-medium">صفحة {r.pageNumber}</span>
                      <span className="tabular block text-xs text-ink-2">
                        من {r.startVerseActual} إلى {r.endVerseActual}، الأسطر {r.lineCount}
                      </span>
                    </span>
                    <span
                      className={cx(
                        'text-[13px] font-medium',
                        !r.publishGatePassed
                          ? 'text-danger'
                          : wasComparedWithReference(r)
                            ? 'text-primary-ink'
                            : 'text-accent-ink',
                      )}
                    >
                      {!r.publishGatePassed ? 'غير مطابقة' : wasComparedWithReference(r) ? 'مطابقة' : 'لم يُقارن النص'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}

        {report ? (
          <Section title={`صفحة ${report.pageNumber}`}>
            <Notice tone={!report.publishGatePassed ? 'error' : compared ? 'ok' : 'warn'}>
              <p className="font-medium">
                {!report.publishGatePassed
                  ? 'الصفحة لا تطابق المصحف المرجعي.'
                  : compared
                    ? 'الصفحة مطابقة للمصحف المرجعي.'
                    : 'بنية الصفحة سليمة، لكن المصدر المرجعي غير متاح الآن، فلم يُقارن النص. أعد المحاولة لاحقاً.'}
              </p>
              <p className="tabular mt-1 text-xs">
                الأخطاء الحرجة: {critical}، التنبيهات: {warnings}
              </p>
            </Notice>

            <dl className="card mt-3 grid grid-cols-2 gap-x-4 gap-y-4 p-4 sm:grid-cols-4">
              {[
                ['تبدأ عند', report.startVerseActual, report.startVerseExpected],
                ['تنتهي عند', report.endVerseActual, report.endVerseExpected],
                ['الآيات', report.verseCountActual, report.verseCountExpected],
                ['الأسطر', report.lineCount, report.expectedMaxLines],
              ].map(([k, actual, expected]) => (
                <div key={k}>
                  <dt className="text-xs text-ink-2">{k}</dt>
                  <dd className="tabular mt-0.5 text-lg font-semibold">{actual}</dd>
                  <dd className="tabular text-xs text-ink-2">المرجع: {expected}</dd>
                </div>
              ))}
            </dl>

            {report.issues.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {report.issues.map((issue, idx) => (
                  <li key={idx}>
                    <Notice tone={issue.severity === 'critical' ? 'error' : 'warn'}>
                      {issue.message} {issue.verseKey ? `(${issue.verseKey})` : ''}
                      {issue.expected || issue.actual ? (
                        <p className="mt-1 text-xs">
                          المتوقع: {issue.expected}، الفعلي: {issue.actual}
                        </p>
                      ) : null}
                    </Notice>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="card mt-3 overflow-x-auto p-4">
              <table className="tabular w-full min-w-md text-start text-[13px]">
                <caption className="mb-2 text-start text-sm font-medium">الأسطر والكلمات وعلامات الوقف</caption>
                <thead>
                  <tr className="border-b border-line-strong text-xs text-ink-2">
                    {['السطر', 'الكلمات', 'نهايات الآيات', 'علامات الوقف', 'الآيات'].map((h) => (
                      <th key={h} scope="col" className="py-2 pe-3 text-start font-normal">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.lines.map((ln) => (
                    <tr key={ln.lineNumber} className="border-b border-line last:border-0">
                      <td className="py-2 pe-3 font-medium">{ln.lineNumber}</td>
                      <td className="py-2 pe-3">{ln.wordCount}</td>
                      <td className="py-2 pe-3">{ln.ayahMarkers}</td>
                      <td className="font-uthmani py-1 pe-3 text-base leading-normal!">
                        {ln.waqfSigns.length ? ln.waqfSigns.join(' ') : 'لا يوجد'}
                      </td>
                      <td className="py-2 text-xs text-ink-2">{ln.verseKeys.join('، ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 px-1 text-xs text-ink-2" dir="ltr">
              {report.primarySource}, {report.secondarySource}, {report.referenceSource}
            </p>
          </Section>
        ) : null}
      </div>
    </div>
  );
};
