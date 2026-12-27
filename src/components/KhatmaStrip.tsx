import React from 'react';
import { TOTAL_JUZ, type SegmentRangeMeta } from '../data/quranMeta';
import { cx } from './ui';

/** Thirty juz, each divided into its four half-hizbs. Filled up to today's portion. */
export const KhatmaStrip: React.FC<{
  segment: SegmentRangeMeta;
  percent: number;
  numbered?: boolean;
}> = ({ segment, percent, numbered }) => {
  const before = segment.startHalfHizb - 1;
  const juz = Math.ceil(segment.startHalfHizb / 4);
  return (
    <div>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <span className="text-sm">
          أنت في <span className="font-semibold">الجزء {juz}</span>
        </span>
        <span className="tabular text-sm font-semibold text-primary-ink">{percent}%</span>
      </div>
      <div
        role="img"
        aria-label={`تقدم الختمة: الجزء ${juz} من 30، ${percent} بالمئة`}
        className={cx('grid gap-1', numbered ? 'grid-cols-6 gap-2 sm:grid-cols-10' : 'grid-cols-10')}
      >
        {Array.from({ length: TOTAL_JUZ }, (_, j) => (
          <span key={j} className="block">
            <span className="flex h-3.5 gap-px overflow-hidden rounded-[4px]">
              {Array.from({ length: 4 }, (_, q) => {
                const hh = j * 4 + q + 1;
                const isToday = hh >= segment.startHalfHizb && hh <= segment.endHalfHizb;
                return (
                  <span
                    key={q}
                    className={cx('flex-1', isToday ? 'bg-accent' : hh <= before ? 'bg-primary' : 'bg-sunken')}
                  />
                );
              })}
            </span>
            {numbered ? (
              <span className="tabular mt-1 block text-center text-xs text-ink-2">{j + 1}</span>
            ) : null}
          </span>
        ))}
      </div>
    </div>
  );
};
