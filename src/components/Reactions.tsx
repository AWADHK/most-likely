import { useRef } from 'react';
import { REACTIONS } from '../lib/types';
import { api } from '../lib/api';
import type { FloatingReaction } from '../hooks/useRoom';
import { play } from '../lib/sound';

// emojis that float up over everyone's screen
export function FloatingReactions({ items }: { items: FloatingReaction[] }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 h-0" aria-hidden>
      {items.map((r) => (
        <span key={r.key} className="float-up absolute bottom-0 text-4xl drop-shadow-lg" style={{ left: `${r.x}%` }}>
          {r.emoji}
        </span>
      ))}
    </div>
  );
}

export function ReactionBar({ roomId, onLocal }: { roomId: string; onLocal: (emoji: string) => void }) {
  const last = useRef(0);
  return (
    <div className="no-scrollbar flex justify-center gap-1 overflow-x-auto rounded-full border border-white/10 bg-white/[0.06] p-1.5 backdrop-blur-xl">
      {REACTIONS.map((e) => (
        <button
          key={e}
          type="button"
          onClick={() => {
            if (Date.now() - last.current < 300) return;
            last.current = Date.now();
            play('pop');
            onLocal(e);
            api.react(roomId, e).catch(() => {});
          }}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-2xl transition hover:scale-125 hover:bg-white/10 active:scale-90"
          aria-label={e}
        >
          {e}
        </button>
      ))}
    </div>
  );
}
