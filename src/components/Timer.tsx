import { useEffect, useRef, useState } from 'react';
import { formatSeconds, phaseProgress, secondsLeft } from '../lib/game';
import { play } from '../lib/sound';

// re-render a few times a second so the countdown moves
function useTicker(ms = 200) {
  const [, force] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => force((x) => x + 1), ms);
    return () => clearInterval(iv);
  }, [ms]);
}

function useCountdown(startedAt: string | null, endsAt: string | null, offset: number, tick: boolean) {
  useTicker();
  const lastTick = useRef(-1);
  const left = secondsLeft(endsAt, offset);
  const prog = phaseProgress(startedAt, endsAt, offset);
  useEffect(() => {
    if (tick && left > 0 && left <= 5 && left !== lastTick.current) play('tick');
    lastTick.current = left;
  }, [left, tick]);
  return { left, prog, urgent: left <= 5 };
}

// round countdown ring (used big on the question screen)
export function Timer({ startedAt, endsAt, offset, size = 56, tick = true }: {
  startedAt: string | null; endsAt: string | null; offset: number; size?: number; tick?: boolean;
}) {
  const { left, prog, urgent } = useCountdown(startedAt, endsAt, offset, tick);
  if (!endsAt) return null;
  const stroke = Math.max(5, size / 12);
  const r = size / 2 - stroke;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#e4e7f0" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round"
          stroke={urgent ? '#f43f5e' : '#ff5a36'}
          strokeDasharray={c} strokeDashoffset={c * prog}
          style={{ transition: 'stroke-dashoffset 0.2s linear, stroke 0.3s' }}
        />
      </svg>
      <span className={`absolute font-black tabular-nums ${urgent ? 'text-rose-500' : ''}`} style={{ fontSize: size * 0.34 }}>
        {formatSeconds(left)}
      </span>
    </div>
  );
}

// thin bar under the header + a seconds pill
export function TimerBar({ startedAt, endsAt, offset, tick = true }: {
  startedAt: string | null; endsAt: string | null; offset: number; tick?: boolean;
}) {
  const { prog, urgent } = useCountdown(startedAt, endsAt, offset, tick);
  if (!endsAt) return null;
  return (
    <div className="h-1.5 w-full overflow-hidden bg-line">
      <div
        className={`h-full transition-[width,background-color] duration-200 ease-linear ${urgent ? 'bg-rose-500' : 'bg-brand'}`}
        style={{ width: `${Math.max(0, 1 - prog) * 100}%` }}
      />
    </div>
  );
}

export function TimerPill({ endsAt, offset }: { endsAt: string | null; offset: number }) {
  useTicker(250);
  if (!endsAt) return null;
  const left = secondsLeft(endsAt, offset);
  const urgent = left <= 5;
  return (
    <span className={`inline-flex h-9 min-w-12 items-center justify-center gap-1 rounded-full px-2.5 text-sm font-black tabular-nums ${urgent ? 'animate-pulse bg-rose-500 text-white' : 'bg-brand-soft text-brand'}`}>
      ⏱ {formatSeconds(left)}
    </span>
  );
}
