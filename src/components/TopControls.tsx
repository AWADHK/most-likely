import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { useMuted } from '../lib/sound';
import { StatsModal } from './StatsModal';

const btn = 'grid h-10 min-w-10 place-items-center rounded-full border border-line bg-paper px-3 text-sm font-bold shadow-soft transition hover:bg-cream';

const canFullscreen = typeof document !== 'undefined' && !!document.documentElement.requestFullscreen;

export function TopControls({ showStats = true }: { showStats?: boolean }) {
  const { d, toggle } = useI18n();
  const [muted, setMuted] = useMuted();
  const [statsOpen, setStatsOpen] = useState(false);
  const [full, setFull] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  return (
    <div className="flex items-center gap-2">
      {showStats && (
        <button className={btn} onClick={() => setStatsOpen(true)} title={d.myStats} aria-label={d.myStats}>📊</button>
      )}
      {canFullscreen && (
        <button
          className={btn}
          title={d.fullscreen}
          aria-label={d.fullscreen}
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen();
            else void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
          }}
        >
          {full ? '🗗' : '⛶'}
        </button>
      )}
      <button className={btn} onClick={() => setMuted(!muted)} title={d.sound} aria-label={d.sound}>
        {muted ? '🔇' : '🔊'}
      </button>
      <button className={btn} onClick={toggle}>{d.language}</button>
      {showStats && <StatsModal open={statsOpen} onClose={() => setStatsOpen(false)} />}
    </div>
  );
}
