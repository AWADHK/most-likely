import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { fullQuestion, rankPlayers } from '../lib/game';
import { play } from '../lib/sound';
import { Avatar } from '../components/Avatar';
import { Button, Card } from '../components/ui';
import { Confetti } from '../components/Confetti';
import { ReactionBar } from '../components/Reactions';
import { ResultsView } from './ResultsPhase';

export function FinalPhase({ data, roomId, me, isOwner, run }: PhaseProps) {
  const { d, t } = useI18n();
  const { state, results } = data;
  const [busy, setBusy] = useState(false);
  const [showLast, setShowLast] = useState(false);
  const room = state!.room;
  const competitive = room.settings.mode === 'competitive';
  const ranked = rankPlayers(state!.players);
  const top = ranked[0]?.score ?? 0;
  const winners = competitive ? ranked.filter((p) => p.score === top && top > 0) : [];
  const iWon = winners.some((w) => w.user_id === me);
  const podium = ranked.slice(0, 3);
  const order = [podium[1], podium[0], podium[2]].filter(Boolean);
  const heights = ['h-24', 'h-32', 'h-16'];

  // the game's verdicts come from my history (saved when the game ended)
  const [verdicts, setVerdicts] = useState<{ q: string; names: string[] }[] | null>(null);
  const [crowns, setCrowns] = useState<{ name: string; avatar: string; n: number }[]>([]);
  const { lang } = useI18n();
  useEffect(() => {
    api.history().then((h) => {
      const g = h[0];
      if (!g || g.code !== room.code) { setVerdicts([]); return; }
      setVerdicts(g.rounds.map((r) => ({ q: fullQuestion(r.q, lang, r.custom), names: r.top.map((x) => x.name) })));
      setCrowns(g.scoreboard.filter((p) => p.times_top > 0).sort((a, b) => b.times_top - a.times_top).slice(0, 3)
        .map((p) => ({ name: p.name, avatar: p.avatar, n: p.times_top })));
    }).catch(() => setVerdicts([]));
  }, [room.code, lang, room.round_no]);

  useEffect(() => { play(iWon ? 'win' : 'phase'); }, [iWon]);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      {(winners.length > 0 || crowns.length > 0) && <Confetti />}
      <div className="text-center">
        <div className="font-display text-4xl text-gradient">{d.gameOver}</div>
      </div>

      {competitive ? (
        <>
          <div className="text-center">
            <div className="text-sm font-bold uppercase tracking-widest text-white/50">{winners.length > 1 ? d.champions : d.champion}</div>
            <h2 className={`font-display ${winners.length > 1 ? 'text-2xl' : 'text-4xl'}`} dir="auto">{winners.map((w) => w.name).join(' · ') || '—'}</h2>
          </div>
          <div className="flex items-end justify-center gap-3 pt-2">
            {order.map((p) => {
              const place = ranked.indexOf(p);
              const slot = place === 0 ? 1 : place === 1 ? 0 : 2;
              return (
                <motion.div
                  key={p.user_id}
                  initial={{ y: 60, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.3 + (2 - slot) * 0.25, type: 'spring', damping: 14 }}
                  className="flex w-24 flex-col items-center gap-1.5"
                >
                  <span className="text-3xl">{['🥇', '🥈', '🥉'][p.rank - 1] ?? ''}</span>
                  <Avatar avatar={p.avatar} size={place === 0 ? 72 : 56} ring={place === 0} />
                  <div className="w-full truncate text-center text-sm font-bold" dir="auto">{p.name}</div>
                  <div className={`w-full rounded-t-2xl bg-gradient-to-t from-violet-600/50 to-cyan-400/40 ${heights[slot]} grid place-items-center text-xl font-black`}>
                    {p.score}
                  </div>
                </motion.div>
              );
            })}
          </div>
          {ranked.length > 3 && (
            <Card className="space-y-1.5 p-3">
              {ranked.slice(3).map((p) => (
                <div key={p.user_id} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
                  <span className="w-6 text-center font-bold text-white/50">{p.rank}</span>
                  <Avatar avatar={p.avatar} size={30} />
                  <span className="flex-1 truncate font-bold" dir="auto">{p.name}</span>
                  <span className="font-black tabular-nums">{p.score}</span>
                </div>
              ))}
            </Card>
          )}
        </>
      ) : null}

      {crowns.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-3 text-center text-lg font-extrabold">👑 {d.mostVotedOverall}</h3>
          <div className="flex flex-wrap justify-center gap-4">
            {crowns.map((c, i) => (
              <motion.div key={c.name + i} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.2 + i * 0.15, type: 'spring' }} className="flex w-24 flex-col items-center gap-1">
                <Avatar avatar={c.avatar} size={i === 0 ? 72 : 56} ring={i === 0} />
                <div className="w-full truncate text-center font-bold" dir="auto">{c.name}</div>
                <div className="text-xs text-amber-200">{t(d.timesTop, { n: c.n })}</div>
              </motion.div>
            ))}
          </div>
        </Card>
      )}

      {verdicts && verdicts.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-3 text-lg font-extrabold">📜 {d.titles}</h3>
          <ol className="space-y-2">
            {verdicts.map((v, i) => (
              <li key={i} className="rounded-xl bg-white/5 p-2.5 text-sm">
                <div className="text-white/60" dir="auto">{v.q}</div>
                <div className="mt-1 font-bold text-amber-200" dir="auto">{v.names.length ? `👑 ${v.names.join(' · ')}` : '—'}</div>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {results && (
        <div className="text-center">
          <button type="button" onClick={() => setShowLast((x) => !x)} className="text-sm font-bold text-white/60 hover:text-white">
            {showLast ? '▴' : '▾'} {d.phaseNames.results} · {t(d.roundNoLimit, { n: results.round_no })}
          </button>
          {showLast && <div className="mt-3 text-start"><ResultsView results={results} players={state!.players} me={me} competitive={competitive} fresh={false} /></div>}
        </div>
      )}

      <ReactionBar roomId={roomId} onLocal={data.addLocalReaction} />

      {isOwner ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <Button size="lg" loading={busy} onClick={async () => { setBusy(true); await run(() => api.startGame(roomId)); setBusy(false); }}>
            🔁 {d.rematch}
          </Button>
          <Button size="lg" variant="secondary" onClick={() => run(() => api.backToLobby(roomId))}>🏠 {d.backToLobby}</Button>
        </div>
      ) : (
        <div className="rounded-2xl bg-white/5 p-4 text-center font-bold text-white/70">⏳ {d.waitingHostNext}</div>
      )}
    </div>
  );
}
