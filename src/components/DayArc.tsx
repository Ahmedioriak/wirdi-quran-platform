import React, { useEffect, useState } from 'react';
import { Briefcase, Check, Moon, Sun, Sunrise } from 'lucide-react';
import type { DailySlotId } from '../services/continuousPlan';
import { cx } from './ui';

export type SkyPhase = 'dawn' | 'day' | 'dusk' | 'night';

export function getSkyPhase(minutes: number): SkyPhase {
  if (minutes >= 4 * 60 && minutes < 7 * 60 + 30) return 'dawn';
  if (minutes >= 7 * 60 + 30 && minutes < 15 * 60 + 30) return 'day';
  if (minutes >= 15 * 60 + 30 && minutes < 18 * 60 + 30) return 'dusk';
  return 'night';
}

const SKY: Record<SkyPhase, string> = {
  dawn: 'linear-gradient(180deg, #222a5b 0%, #57498a 42%, #c67d86 76%, #f2b48c 100%)',
  day: 'linear-gradient(180deg, #175b7e 0%, #3786a3 50%, #7fbfc6 82%, #b5dcd6 100%)',
  dusk: 'linear-gradient(180deg, #35406f 0%, #7c5578 42%, #cf7f62 78%, #f0b469 100%)',
  night: 'linear-gradient(180deg, #0a1130 0%, #14264c 48%, #254a68 84%, #356478 100%)',
};

/** The arc spans 4:00 to 22:00; earlier or later moments rest at its ends. */
const ARC_START = 4 * 60;
const ARC_END = 22 * 60;

function arcPoint(minutes: number): { right: number; top: number } {
  const u = Math.max(0.03, Math.min(0.97, (minutes - ARC_START) / (ARC_END - ARC_START)));
  return { right: 6 + 88 * u, top: 74 - 50 * Math.sin(Math.PI * u) };
}

function arcPath(from: number, to: number): string {
  const steps = 48;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const p = arcPoint(from + ((to - from) * i) / steps);
    return `${i === 0 ? 'M' : 'L'}${(100 - p.right).toFixed(2)},${p.top.toFixed(2)}`;
  }).join(' ');
}

const STARS = [
  [8, 30, 1.6], [16, 12, 1.1], [24, 46, 1.2], [33, 20, 1.8], [44, 9, 1.1], [52, 38, 1.2],
  [63, 14, 1.5], [71, 44, 1.1], [80, 24, 1.8], [90, 10, 1.2], [93, 42, 1.4], [40, 52, 1],
] as const;

function SlotIcon({ slotId, className }: { slotId: DailySlotId; className?: string }) {
  switch (slotId) {
    case 'after_fajr':
      return <Sunrise className={className} />;
    case 'during_work':
      return <Briefcase className={className} />;
    case 'after_dhuhr':
      return <Sun className={className} />;
    case 'evening':
      return <Moon className={className} />;
  }
}

export interface DayStation {
  slotId: DailySlotId;
  minutes: number;
  done: boolean;
}

export function useMinutesNow(): number {
  const read = () => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setNow(read()), 30_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/**
 * The signature of the home screen: today's sky, with the sun (or moon) where it is right now
 * and the day's listening sessions as stations along its path.
 */
export const DayArc: React.FC<{
  now: number;
  stations: DayStation[];
}> = ({ now, stations }) => {
  const phase = getSkyPhase(now);
  /* After midnight the new day has not begun its path yet */
  const orb = arcPoint(now);
  const isMoon = phase === 'night';
  const done = stations.filter((s) => s.done).length;

  return (
    <div className="relative h-44 overflow-hidden sm:h-52" style={{ background: SKY[phase] }}>
      {isMoon ? (
        <div aria-hidden="true">
          {STARS.map(([x, y, r]) => (
            <span
              key={`${x}-${y}`}
              className="absolute rounded-full bg-white/75"
              style={{ left: `${x}%`, top: `${y}%`, width: r * 1.5, height: r * 1.5 }}
            />
          ))}
        </div>
      ) : null}

      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full"
        fill="none"
      >
        <path
          d={arcPath(ARC_START, ARC_END)}
          stroke="white"
          strokeOpacity="0.42"
          strokeWidth="1.5"
          strokeDasharray="2 6"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        {now > ARC_START ? (
          <path
            d={arcPath(ARC_START, Math.min(now, ARC_END))}
            stroke="white"
            strokeOpacity="0.85"
            strokeWidth="2"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>

      {/* Sun or moon, now */}
      <span
        aria-hidden="true"
        className="absolute size-14 translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{
          right: `${orb.right}%`,
          top: `${orb.top}%`,
          background: isMoon ? '#f3efe0' : 'radial-gradient(circle, #fff6d8 0%, #ffd877 62%, #fdc95b 100%)',
          boxShadow: isMoon
            ? '0 0 0 10px rgb(255 255 255 / 0.08), 0 0 44px 10px rgb(214 228 255 / 0.28)'
            : '0 0 0 12px rgb(255 226 150 / 0.2), 0 0 60px 18px rgb(255 214 120 / 0.45)',
        }}
      />

      {/* Land */}
      <svg
        aria-hidden="true"
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="absolute inset-x-0 -bottom-px h-[30%] w-full"
      >
        <path d="M0,22 C16,6 30,4 46,16 C62,28 78,8 100,12 L100,40 L0,40 Z" className="fill-ground-2" />
        <path d="M0,34 C20,20 38,34 56,30 C74,26 86,20 100,28 L100,40 L0,40 Z" className="fill-ground" />
      </svg>

      {/* Sessions */}
      <ul className="sr-only">
        <li>{`أنجزت ${done} من ${stations.length} من محطات اليوم`}</li>
      </ul>
      <div aria-hidden="true">
        {stations.map((s) => {
          const p = arcPoint(s.minutes);
          return (
            <span
              key={s.slotId}
              className={cx(
                'absolute flex size-8 translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full',
                s.done ? 'bg-accent text-on-accent' : 'bg-white text-[#123c48]',
              )}
              style={{ right: `${p.right}%`, top: `${p.top}%`, boxShadow: '0 2px 8px rgb(8 20 40 / 0.35)' }}
            >
              {s.done ? <Check className="size-4 stroke-[3]" /> : <SlotIcon slotId={s.slotId} className="size-4" />}
            </span>
          );
        })}
      </div>
    </div>
  );
};
