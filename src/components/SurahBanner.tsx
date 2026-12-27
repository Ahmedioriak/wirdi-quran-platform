import React from 'react';

/**
 * Surah title in the manner of a printed Mushaf: a lobed cartouche between two rules.
 * Drawn with currentColor and theme tokens, so it follows every reading theme.
 */
export const SurahBanner: React.FC<{ name: string }> = ({ name }) => (
  <div className="relative mx-auto flex h-[30px] w-full items-center justify-center">
    <svg
      aria-hidden="true"
      viewBox="0 0 400 30"
      preserveAspectRatio="none"
      className="absolute inset-0 size-full"
      fill="none"
    >
      <rect x="1" y="2" width="398" height="26" rx="3" className="fill-primary-soft" stroke="var(--paper-line)" vectorEffect="non-scaling-stroke" />
      <path
        d="M112,15 C118,15 120,5 132,5 L268,5 C280,5 282,15 288,15 C282,15 280,25 268,25 L132,25 C120,25 118,15 112,15 Z"
        fill="var(--paper)"
        stroke="var(--paper-line-2)"
        strokeWidth="1.25"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
    <svg aria-hidden="true" viewBox="0 0 60 14" className="absolute start-[7%] h-3 w-[14%] text-primary" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round">
      <path d="M2,7 C10,0 16,0 22,7 C28,14 34,14 40,7 C46,0 52,0 58,7 M2,7 C10,14 16,14 22,7 C28,0 34,0 40,7 C46,14 52,14 58,7" />
    </svg>
    <svg aria-hidden="true" viewBox="0 0 60 14" className="absolute end-[7%] h-3 w-[14%] text-primary" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round">
      <path d="M2,7 C10,0 16,0 22,7 C28,14 34,14 40,7 C46,0 52,0 58,7 M2,7 C10,14 16,14 22,7 C28,0 34,0 40,7 C46,14 52,14 58,7" />
    </svg>
    <span className="font-kufi relative text-[15px] leading-none font-semibold">سورة {name}</span>
  </div>
);
