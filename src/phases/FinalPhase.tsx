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
  const heights = ['h-20', 'h-28', 'h-14'];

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

  const podiumColor = ['bg-sun', 'bg-slate-300', 'bg-orange-300'];

  return (
    <div className="space-y-4">
      {(winners.length > 0 || crowns.length > 0) && <Confetti />}

      {/* header card */}
      <div className="relative overflow-hidden rounded-[32px] bg-ink px-5 pb-6 pt-6 text-center text-white shadow-lift">
        <div className="pointer-events-none absolute inset-x-0 -top-24 mx-auto h-64 w-64 rounded-full bg-brand/40 blur-3xl" aria-hidden />
        <div className="relative">
          <div className="text-4xl">🏁</div>
          <div className="mt-1 font-display text-3xl">{d.gameOver}</div>
          {competitive && (
            <div className="mt-3">
              <div className="text-xs font-bold text-sun">{winners.length > 1 ? d.champions : d.champion}</div>
              <div className={`font-extrabold ${winners.length > 1 ? 'text-xl' : 'text-2xl'}`} dir="auto">{winners.map((w) => w.name).join(' · ') || '—'}</div>
            </div>
          )}

          {competitive && (
            <div className="mt-5 flex items-end justify-center gap-2.5">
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
                    <Avatar avatar={p.avatar} size={place === 0 ? 68 : 52} ring={place === 0} />
                    <div className="w-full truncate text-center text-sm font-bold" dir="auto">{p.name}</div>
                    <div className={`w-full rounded-t-2xl ${podiumColor[p.rank - 1] ?? 'bg-white/20'} ${heights[slot]} flex flex-col items-center justify-start pt-2 text-ink`}>
                      <span className="text-2xl font-black">{p.rank}</span>
                      <span className="text-xs font-bold opacity-70">{p.score} {d.pts}</span>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {competitive && ranked.length > 3 && (
        <Card className="space-y-1 p-2">
          {ranked.slice(3).map((p) => (
            <div key={p.user_id} className="flex items-center gap-3 rounded-2xl px-2.5 py-2">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-cream text-xs font-black text-ink/50">{p.rank}</span>
              <Avatar avatar={p.avatar} size={32} />
              <span className="flex-1 truncate font-bold" dir="auto">{p.name}</span>
              <span className="font-black tabular-nums">{p.score}</span>
            </div>
          ))}
        </Card>
      )}

      {crowns.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-4 text-center text-base font-extrabold">👑 {d.mostVotedOverall}</h3>
          <div className="flex flex-wrap justify-center gap-4">
            {crowns.map((c, i) => (
              <motion.div key={c.name + i} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.2 + i * 0.15, type: 'spring' }} className="flex w-24 flex-col items-center gap-1">
                <Avatar avatar={c.avatar} size={i === 0 ? 72 : 56} ring={i === 0} />
                <div className="w-full truncate text-center font-bold" dir="auto">{c.name}</div>
                <div className="rounded-full bg-sun/20 px-2 py-0.5 text-[11px] font-bold text-amber-700">{t(d.timesTop, { n: c.n })}</div>
              </motion.div>
            ))}
          </div>
        </Card>
      )}

      {verdicts && verdicts.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-3 text-base font-extrabold">📜 {d.titles}</h3>
          <ol className="space-y-2">
            {verdicts.map((v, i) => (
              <li key={i} className="flex gap-3 rounded-2xl bg-cream p-3 text-sm">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-paper text-[11px] font-black text-ink/50">{i + 1}</span>
                <div className="min-w-0">
                  <div className="text-ink/60" dir="auto">{v.q}</div>
                  <div className="mt-1 font-bold text-brand" dir="auto">{v.names.length ? `👑 ${v.names.join(' · ')}` : '—'}</div>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {results && (
        <div className="text-center">
          <button type="button" onClick={() => setShowLast((x) => !x)} className="rounded-full bg-paper px-4 py-2 text-sm font-bold text-ink/60 shadow-soft hover:text-ink">
            {showLast ? '▴' : '▾'} {d.phaseNames.results} · {t(d.roundNoLimit, { n: results.round_no })}
          </button>
          {showLast && <div className="mt-3 text-start"><ResultsView results={results} players={state!.players} me={me} competitive={competitive} fresh={false} /></div>}
        </div>
      )}

      <ReactionBar roomId={roomId} onLocal={data.addLocalReaction} />

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md">
        <div className="mx-auto max-w-xl">
          {isOwner ? (
            <div className="flex gap-2">
              <Button size="lg" variant="secondary" className="flex-1" onClick={() => run(() => api.backToLobby(roomId))}>🏠 {d.backToLobby}</Button>
              <Button size="lg" className="flex-1" loading={busy} onClick={async () => { setBusy(true); await run(() => api.startGame(roomId)); setBusy(false); }}>
                🔁 {d.rematch}
              </Button>
            </div>
          ) : (
            <div className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-cream font-bold text-ink/60">⏳ {d.waitingHostNext}</div>
          )}
        </div>
      </div>
    </div>
  );
}
