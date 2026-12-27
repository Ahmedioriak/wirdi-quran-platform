import React, { useEffect, useState } from 'react';
import { Bookmark, Search } from 'lucide-react';
import { db, type BookmarkRecord } from '../db/wirdiDb';
import { searchQuranUnified, type SearchHit } from '../services/quranApi';
import { plain } from '../lib/format';
import { Empty, Sheet } from './ui';

interface SearchModalProps {
  open: boolean;
  onClose: () => void;
  onSelectLocation: (pageNumber: number, verseKey?: string) => void;
}

export const SearchModal: React.FC<SearchModalProps> = ({ open, onClose, onSelectLocation }) => {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);

  useEffect(() => {
    if (!open) return;
    void db.bookmarks.orderBy('createdAt').reverse().toArray().then(setBookmarks);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setHits([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      void searchQuranUnified(trimmed)
        .then((r) => {
          if (!cancelled) setHits(r);
        })
        .catch(() => {
          if (!cancelled) setHits([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  const row = (key: string, title: string, subtitle: string, page: number, verseKey?: string) => (
    <li key={key}>
      <button
        type="button"
        onClick={() => {
          onSelectLocation(page, verseKey);
          onClose();
        }}
        className="flex w-full items-start justify-between gap-3 px-4 py-3 text-start active:scale-100! hover:bg-primary-soft"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold">{title}</span>
          {subtitle ? <span className="mt-0.5 block text-[13px] leading-relaxed text-ink-2">{subtitle}</span> : null}
        </span>
        <span className="tabular shrink-0 pt-0.5 text-[13px] text-ink-2">صفحة {page}</span>
      </button>
    </li>
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="بحث في القرآن"
      className="h-[86dvh] sm:h-[70dvh]!"
      header={
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4.5 -translate-y-1/2 text-ink-2" />
          <input
            autoFocus
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="ابحث في القرآن"
            placeholder="سورة، صفحة، 2:255، أو كلمة…"
            className="field w-full ps-10!"
          />
        </div>
      }
    >
      <div aria-live="polite" className="pt-1">
        {query.trim() ? (
          loading ? (
            <p className="py-12 text-center text-sm text-ink-2">جارٍ البحث…</p>
          ) : hits.length > 0 ? (
            <ul className="card divide-y divide-line overflow-hidden">
              {hits.map((h, i) =>
                row(
                  `${h.type}-${h.pageNumber}-${h.verseKey ?? i}`,
                  /* Verse hits may hold Quran text: shown exactly as received */
                  h.type === 'verse' ? h.title : plain(h.title),
                  plain(h.subtitle).replace(/ • /g, '، '),
                  h.pageNumber,
                  h.verseKey,
                ),
              )}
            </ul>
          ) : (
            <Empty icon={<Search className="size-8" />}>
              لا نتائج. جرّب كلمة أقصر بلا تشكيل، أو اكتب رقم الآية مثل 2:255.
            </Empty>
          )
        ) : bookmarks.length === 0 ? (
          <Empty icon={<Bookmark className="size-8" />}>
            علاماتك تظهر هنا. المس أي آية في المصحف ثم اختر «علامة».
          </Empty>
        ) : (
          <>
            <h3 className="mb-2.5 px-1 text-sm font-medium">علاماتك</h3>
            <ul className="card divide-y divide-line overflow-hidden">
              {bookmarks.map((b) => row(b.verseKey, plain(b.label).replace(' — ', '، '), '', b.pageNumber, b.verseKey))}
            </ul>
          </>
        )}
      </div>
    </Sheet>
  );
};
