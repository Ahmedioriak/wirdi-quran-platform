import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ALL_SURAHS, getPageStructuralMeta, getStartPageOfJuz, normalizeArabicForSearch, TOTAL_JUZ, TOTAL_PAGES } from '../data/quranMeta';
import { surahName } from '../lib/format';
import { Button, cx, Segmented, Sheet } from './ui';

interface MushafIndexSheetProps {
  open: boolean;
  onClose: () => void;
  currentPage: number;
  currentSurah: number;
  currentJuz: number;
  onSelectPage: (page: number) => void;
}

export const MushafIndexSheet: React.FC<MushafIndexSheetProps> = ({
  open,
  onClose,
  currentPage,
  currentSurah,
  currentJuz,
  onSelectPage,
}) => {
  const [tab, setTab] = useState<'surah' | 'juz'>('surah');
  const [filter, setFilter] = useState('');
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setFilter('');
    requestAnimationFrame(() => activeRef.current?.scrollIntoView({ block: 'center' }));
  }, [open, tab]);

  const pageQuery = /^\d+$/.test(filter.trim()) ? Number(filter.trim()) : null;
  const validPage = pageQuery !== null && pageQuery >= 1 && pageQuery <= TOTAL_PAGES ? pageQuery : null;

  const surahs = useMemo(() => {
    const q = normalizeArabicForSearch(filter.trim());
    if (!q || pageQuery !== null) return ALL_SURAHS;
    return ALL_SURAHS.filter((s) => normalizeArabicForSearch(s.nameAr).includes(q));
  }, [filter, pageQuery]);

  const juzList = useMemo(
    () =>
      open && tab === 'juz'
        ? Array.from({ length: TOTAL_JUZ }, (_, i) => {
            const startPage = getStartPageOfJuz(i + 1);
            return { number: i + 1, startPage, surah: getPageStructuralMeta(startPage).firstSurah };
          })
        : [],
    [open, tab],
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="فهرس المصحف"
      className="h-[86dvh] sm:h-[78dvh]!"
      header={
        <Segmented
          label="نوع الفهرس"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'surah', label: 'السور' },
            { value: 'juz', label: 'الأجزاء' },
          ]}
          className="max-w-60"
        />
      }
    >
      <form
        className="sticky top-0 z-10 bg-canvas pb-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (validPage) onSelectPage(validPage);
          else if (surahs.length === 1) onSelectPage(surahs[0].startPage);
        }}
      >
        <input
          type="search"
          enterKeyHint="go"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            if (tab !== 'surah') setTab('surah');
          }}
          aria-label="اسم السورة أو رقم الصفحة"
          placeholder={`اسم السورة أو رقم الصفحة، أنت في ${currentPage}`}
          className="field w-full"
        />
        {pageQuery !== null ? (
          validPage ? (
            <Button type="submit" className="mt-2 w-full">
              انتقل إلى صفحة {validPage}، سورة {surahName(getPageStructuralMeta(validPage).firstSurah)}
            </Button>
          ) : (
            <p className="mt-2 px-1 text-[13px] text-danger">صفحات المصحف من 1 إلى {TOTAL_PAGES}.</p>
          )
        ) : null}
      </form>

      {tab === 'surah' ? (
        surahs.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-2">لا توجد سورة بهذا الاسم.</p>
        ) : (
          <ul className="card divide-y divide-line overflow-hidden">
            {surahs.map((s) => {
              const active = s.number === currentSurah;
              return (
                <li key={s.number}>
                  <button
                    ref={active ? activeRef : undefined}
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => onSelectPage(s.startPage)}
                    className={cx(
                      'flex w-full items-center gap-3 px-4 py-2.5 text-start active:scale-100!',
                      active ? 'bg-primary-soft' : 'hover:bg-canvas',
                    )}
                  >
                    <span className="tabular w-7 shrink-0 text-center text-[13px] text-ink-2">{s.number}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold">{surahName(s.number)}</span>
                      <span className="tabular block text-xs text-ink-2">
                        {s.isMeccan ? 'مكية' : 'مدنية'}، آياتها {s.ayahCount}
                      </span>
                    </span>
                    <span className="tabular shrink-0 text-[13px] text-ink-2">{s.startPage}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )
      ) : (
        <ul className="card divide-y divide-line overflow-hidden">
          {juzList.map((j) => {
            const active = j.number === currentJuz;
            return (
              <li key={j.number}>
                <button
                  ref={active ? activeRef : undefined}
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelectPage(j.startPage)}
                  className={cx(
                    'flex w-full items-center gap-3 px-4 py-3 text-start active:scale-100!',
                    active ? 'bg-primary-soft' : 'hover:bg-canvas',
                  )}
                >
                  <span className="flex-1 text-[15px] font-semibold">الجزء {j.number}</span>
                  <span className="text-[13px] text-ink-2">سورة {surahName(j.surah)}</span>
                  <span className="tabular w-10 text-end text-[13px] text-ink-2">{j.startPage}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
};
