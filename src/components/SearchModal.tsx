import React, { useEffect, useState } from 'react';
import { Bookmark, BookOpen, Search, X } from 'lucide-react';
import { db, type BookmarkRecord } from '../db/wirdiDb';
import { searchQuranUnified, type SearchHit } from '../services/quranApi';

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
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setHits([]);
      return;
    }
    const timer = setTimeout(() => {
      setLoading(true);
      void searchQuranUnified(trimmed)
        .then(setHits)
        .finally(() => setLoading(false));
    }, 260);
    return () => clearTimeout(timer);
  }, [query, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-3 pt-12 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="بحث في القرآن والعلامات"
    >
      <div className="wirdi-modal-enter wirdi-card w-full max-w-xl overflow-hidden rounded-[24px] shadow-2xl">
        <div className="flex items-center gap-2 border-b border-[var(--wirdi-hairline)] bg-[#0d2b22] px-4 py-3 text-white">
          <Search className="h-4 w-4 text-[#f3dc9b]" />
          <input
            autoFocus
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث باسم السورة، رقم الصفحة (1–604)، رقم الآية (2:255) أو كلمة من القرآن..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-emerald-100/60 focus:outline-hidden"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق البحث"
            className="rounded-full p-1.5 text-emerald-100 hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-4">
          {loading ? (
            <p className="py-8 text-center text-xs font-semibold text-[#5c6d66]">جارٍ البحث في المصحف...</p>
          ) : query.trim() ? (
            hits.length > 0 ? (
              <div className="space-y-2">
                {hits.map((h, idx) => (
                  <button
                    key={`${h.type}-${h.pageNumber}-${h.verseKey ?? idx}`}
                    type="button"
                    onClick={() => {
                      onSelectLocation(h.pageNumber, h.verseKey);
                      onClose();
                    }}
                    className="flex w-full items-start justify-between gap-2 rounded-2xl border border-[#d9c59a]/70 bg-white p-3 text-right transition hover:border-[#0f2e25]"
                  >
                    <div>
                      <div className="text-sm font-bold text-[#0f2e25]">{h.title}</div>
                      <div className="mt-0.5 text-xs text-[#5c6d66]">{h.subtitle}</div>
                    </div>
                    <span className="shrink-0 rounded-lg bg-[#f2e8d0] px-2 py-0.5 text-[11px] font-bold text-[#0f2e25]">
                      ص {h.pageNumber}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="py-8 text-center text-xs text-[#5c6d66]">لا توجد نتائج مطابقة لهذا البحث.</p>
            )
          ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0f2e25]">
                <Bookmark className="h-4 w-4 text-[#b88a2d]" />
                <span>العلامات المرجعية المحفوظة ({bookmarks.length})</span>
              </div>
              {bookmarks.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#d9c59a] p-5 text-center text-xs text-[#5c6d66]">
                  لم تحفظ علامات على الآيات بعد. اضغط على أي آية في المصحف لحفظ علامة عليها.
                </div>
              ) : (
                <div className="space-y-2">
                  {bookmarks.map((b) => (
                    <button
                      key={b.verseKey}
                      type="button"
                      onClick={() => {
                        onSelectLocation(b.pageNumber, b.verseKey);
                        onClose();
                      }}
                      className="flex w-full items-center justify-between rounded-2xl border border-[#d9c59a]/70 bg-white px-3.5 py-2.5 text-right hover:border-[#0f2e25]"
                    >
                      <div className="flex items-center gap-2">
                        <BookOpen className="h-4 w-4 text-[#b88a2d]" />
                        <div>
                          <div className="text-sm font-bold text-[#0f2e25]">{b.label}</div>
                          <div className="text-[11px] text-[#5c6d66]">{b.verseKey}</div>
                        </div>
                      </div>
                      <span className="rounded-lg bg-[#f2e8d0] px-2 py-0.5 text-xs font-bold text-[#0f2e25]">
                        ص {b.pageNumber}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
