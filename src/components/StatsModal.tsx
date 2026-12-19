import { useEffect, useState } from 'react';
import { Modal } from './ui';
import { Avatar } from './Avatar';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { fullQuestion } from '../lib/game';
import type { HistoryEntry, Stats } from '../lib/types';

export function StatsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { d, t, lang } = useI18n();
  const [stats, setStats] = useState<Stats | null>(null);
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFailed(false);
    Promise.all([api.stats(), api.history()])
      .then(([s, h]) => { setStats(s); setHistory(h); })
      .catch(() => setFailed(true));
  }, [open]);

  const items: [string, number | undefined, string][] = [
    [d.gamesPlayed, stats?.games_played, '🎮'],
    [d.roundsPlayed, stats?.rounds_played, '🔁'],
    [d.timesTopStat, stats?.times_top, '👑'],
    [d.votesReceived, stats?.votes_received, '🗳️'],
    [d.votesCast, stats?.votes_cast, '☝️'],
    [d.correctGuesses, stats?.correct_guesses, '🎯'],
    [d.wins, stats?.wins, '🏆'],
    [d.totalPoints, stats?.total_points, '⭐'],
  ];
  const dateFmt = new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <Modal open={open} onClose={onClose} title={d.myStats} wide>
      {failed && <p className="mb-3 text-rose-300">{d.errors.UNKNOWN}</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {items.map(([label, value, icon]) => (
          <div key={label} className="rounded-2xl bg-white/5 p-3">
            <div className="text-xl">{icon}</div>
            <div className="text-2xl font-black tabular-nums">{value ?? (stats ? 0 : '…')}</div>
            <div className="text-xs text-white/60">{label}</div>
          </div>
        ))}
      </div>

      <h3 className="mb-2 mt-6 text-lg font-extrabold">{d.history}</h3>
      {history && history.length === 0 && <p className="text-sm text-white/50">{d.noHistory}</p>}
      <div className="space-y-2">
        {history?.map((g) => (
          <div key={g.game_id} className="rounded-2xl bg-white/5">
            <button
              type="button"
              className="flex w-full items-center gap-3 p-3 text-start"
              onClick={() => setOpenId(openId === g.game_id ? null : g.game_id)}
            >
              <span className="text-2xl">{g.won ? '🏆' : g.my_times_top > 0 ? '👑' : '🎲'}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">
                  {d.modes[g.mode].name}
                  {g.mode === 'competitive' && ` · ${t(d.rank, { n: g.my_rank })}`}
                  {g.my_times_top > 0 && ` · ${t(d.timesTop, { n: g.my_times_top })}`}
                </span>
                <span className="block text-xs text-white/50">
                  {dateFmt.format(new Date(g.ended_at))} · {g.players} {d.players} · {t(d.roundsCount, { n: g.rounds_played })}
                </span>
              </span>
              {g.mode === 'competitive' && (
                <span className="font-black tabular-nums">{g.my_score} <span className="text-xs font-normal text-white/50">{d.pts}</span></span>
              )}
              <span className="text-white/40">{openId === g.game_id ? '▴' : '▾'}</span>
            </button>
            {openId === g.game_id && (
              <div className="space-y-3 border-t border-white/10 p-3">
                {g.mode === 'competitive' && (
                  <div className="space-y-1">
                    {g.scoreboard.map((p) => (
                      <div key={p.user_id} className="flex items-center gap-2 text-sm">
                        <span className="w-6 text-center font-bold text-white/60">{p.rank}</span>
                        <Avatar avatar={p.avatar} size={24} />
                        <span className="flex-1 truncate" dir="auto">{p.name}</span>
                        <span className="font-bold tabular-nums">{p.score}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="space-y-1.5">
                  {g.rounds.map((r) => (
                    <div key={r.n} className="rounded-xl bg-black/20 p-2 text-sm">
                      <div className="text-white/70" dir="auto">{fullQuestion(r.q, lang, r.custom)}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 font-bold" dir="auto">
                        {r.top.length === 0 ? <span className="text-white/40">—</span> : r.top.map((p, i) => (
                          <span key={i} className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-amber-200">
                            👑 {p.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}
