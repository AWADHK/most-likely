import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { percentages, rankPlayers, sortTally } from '../lib/game';
import { play } from '../lib/sound';
import { Avatar } from '../components/Avatar';
import { Button, Card } from '../components/ui';
import { QuestionCard } from '../components/QuestionCard';
import { Confetti } from '../components/Confetti';
import { CountUp } from '../components/CountUp';
import { ReactionBar } from '../components/Reactions';
import { Spinner } from '../App';
import type { Player, Results } from '../lib/types';

const DRUMROLL_MS = 1900;

export function ResultsView({ results, players, me, competitive, fresh }: {
  results: Results; players: Player[]; me: string; competitive: boolean; fresh: boolean;
}) {
  const { d, t } = useI18n();
  // only play the drumroll when we arrive as the results come in, not after a refresh
  const [revealed, setRevealed] = useState(!fresh);
  useEffect(() => {
    if (revealed) return;
    play('drum');
    const tm = setTimeout(() => { setRevealed(true); play(results.total_votes ? 'reveal' : 'lose'); }, DRUMROLL_MS);
    return () => clearTimeout(tm);
  }, [revealed, results.total_votes]);

  const byId = useMemo(() => new Map(players.map((p) => [p.user_id, p])), [players]);
  const nameOf = (id: string) => byId.get(id)?.name ?? '—';
  const rows = sortTally(results.tally, nameOf);
  const pcts = percentages(rows.map((r) => r.votes));
  const top = rows.filter((r) => r.is_top);
  const mine = results.tally.find((r) => r.user_id === me);
  const myTarget = results.my_vote;

  return (
    <div className="space-y-4">
      <QuestionCard question={results.question} custom={results.custom} author={results.author} />

      <AnimatePresence mode="wait">
        {!revealed ? (
          <motion.div key="drum" exit={{ opacity: 0, scale: 0.9 }} className="grid place-items-center gap-4 py-10 text-center">
            <motion.div animate={{ rotate: [0, -12, 12, -12, 12, 0], scale: [1, 1.15, 1] }} transition={{ repeat: Infinity, duration: 0.6 }} className="text-6xl">🥁</motion.div>
            <div className="font-display text-3xl text-white/90">{d.drumroll}</div>
          </motion.div>
        ) : (
          <motion.div key="win" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
            {top.length > 0 && <Confetti count={top.length > 1 ? 50 : 80} />}
            <div className="text-center">
              {results.total_votes === 0 ? (
                <div className="py-6 font-display text-3xl text-white/80">{d.noVotes}</div>
              ) : (
                <>
                  {results.tie && (
                    <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring' }} className="mx-auto mb-3 w-fit rounded-full bg-amber-400 px-4 py-1 font-display text-xl text-amber-950">
                      🤝 {d.tie}
                    </motion.div>
                  )}
                  <div className="text-xs font-bold uppercase tracking-widest text-amber-200/80">👑 {d.winnerIs}</div>
                  <div className="mt-3 flex flex-wrap items-start justify-center gap-4">
                    {top.map((r, i) => {
                      const p = byId.get(r.user_id);
                      return (
                        <motion.div
                          key={r.user_id}
                          initial={{ scale: 0.2, opacity: 0, y: 30 }}
                          animate={{ scale: 1, opacity: 1, y: 0 }}
                          transition={{ type: 'spring', damping: 11, delay: i * 0.15 }}
                          className="flex w-28 flex-col items-center gap-1.5"
                        >
                          <motion.span animate={{ y: [0, -6, 0] }} transition={{ repeat: Infinity, duration: 1.6 }} className="text-4xl">👑</motion.span>
                          <Avatar avatar={p?.avatar ?? ''} size={top.length > 2 ? 64 : 88} ring />
                          <div className="w-full truncate font-display text-2xl" dir="auto">{p?.name ?? '—'}{r.user_id === me && ' 🫵'}</div>
                          <div className="text-sm font-bold text-white/60">{r.votes} {r.votes === 1 ? d.vote1 : d.votes}</div>
                        </motion.div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* what this round meant for me */}
            <div className="flex flex-wrap justify-center gap-2 text-sm font-bold">
              {mine && mine.votes > 0 && <span className="rounded-full bg-white/10 px-3 py-1">🗳️ {t(d.youGot, { n: mine.votes })}</span>}
              {mine && (myTarget ? (
                <span className={`rounded-full px-3 py-1 ${mine.correct ? 'bg-emerald-400/20 text-emerald-200' : 'bg-white/10'}`} dir="auto">
                  {t(mine.correct ? d.yourGuessRight : d.yourGuessWrong, { name: nameOf(myTarget) })}
                </span>
              ) : <span className="rounded-full bg-white/10 px-3 py-1 text-white/60">{d.didntVote}</span>)}
              {competitive && mine?.predict_tie && (
                <span className={`rounded-full px-3 py-1 ${results.tie ? 'bg-amber-400/20 text-amber-200' : 'bg-rose-500/20 text-rose-200'}`}>
                  {results.tie ? d.tieRight : d.tieWrong}
                </span>
              )}
              {competitive && mine && mine.points > 0 && (
                <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', delay: 0.6 }} className="rounded-full bg-emerald-400 px-3 py-1 font-black text-emerald-950" dir="ltr">
                  +{mine.points} {d.pts}
                </motion.span>
              )}
            </div>

            {/* all votes */}
            {results.total_votes > 0 && (
              <Card className="p-4">
                <div className="mb-3 flex items-center justify-between text-sm">
                  <span className="font-extrabold">📊 {t(d.totalVotes, { n: results.total_votes })}</span>
                  {!results.public && <span className="text-white/50">🙈 {d.votersHidden}</span>}
                </div>
                <div className="space-y-2.5">
                  {rows.map((r, i) => {
                    const p = byId.get(r.user_id);
                    return (
                      <div key={r.user_id}>
                        <div className="flex items-center gap-2.5">
                          <Avatar avatar={p?.avatar ?? ''} size={34} />
                          <div className="min-w-0 flex-1">
                            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                              <span className="truncate font-bold" dir="auto">{r.is_top && '👑 '}{nameOf(r.user_id)}{r.user_id === me && <span className="text-white/50"> ({d.you})</span>}</span>
                              <span className="shrink-0 tabular-nums text-white/70" dir="ltr">
                                <b className="text-white"><CountUp to={r.votes} delay={300 + i * 90} /></b> · <CountUp to={pcts[i]} delay={300 + i * 90} suffix="%" />
                              </span>
                            </div>
                            <div className="h-2.5 overflow-hidden rounded-full bg-white/10">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${pcts[i]}%` }}
                                transition={{ duration: 0.9, delay: 0.3 + i * 0.09, ease: 'easeOut' }}
                                className={`h-full rounded-full ${r.is_top ? 'bg-gradient-to-r from-amber-300 to-rose-400' : 'bg-gradient-to-r from-cyan-400 to-violet-500'}`}
                              />
                            </div>
                          </div>
                        </div>
                        {results.public && r.voters && r.voters.length > 0 && (
                          <div className="ms-11 mt-1.5 flex flex-wrap items-center gap-1">
                            {r.voters.map((v) => (
                              <span key={v} className="inline-flex items-center gap-1 rounded-full bg-white/5 py-0.5 pe-2 ps-0.5 text-[11px] text-white/70">
                                <Avatar avatar={byId.get(v)?.avatar ?? ''} size={18} />
                                <span dir="auto">{nameOf(v)}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Leaderboard({ players, results, me }: { players: Player[]; results: Results | null; me: string }) {
  const { d } = useI18n();
  const ranked = rankPlayers(players.filter((p) => p.in_round || p.score > 0));
  const pts = (id: string) => results?.tally.find((t) => t.user_id === id)?.points ?? 0;
  return (
    <Card className="p-4">
      <h3 className="mb-3 text-lg font-extrabold">🏆 {d.leaderboard}</h3>
      <div className="space-y-1.5">
        {ranked.map((p) => (
          <motion.div layout key={p.user_id} className={`flex items-center gap-3 rounded-2xl p-2 ${p.user_id === me ? 'bg-violet-500/20' : 'bg-white/5'}`}>
            <span className="w-7 text-center text-lg font-black text-white/60">{p.rank <= 3 ? ['🥇', '🥈', '🥉'][p.rank - 1] : p.rank}</span>
            <Avatar avatar={p.avatar} size={32} />
            <span className="min-w-0 flex-1 truncate font-bold" dir="auto">{p.name}</span>
            {pts(p.user_id) > 0 && (
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.5, type: 'spring' }} dir="ltr" className="rounded-full bg-emerald-400/20 px-2 py-0.5 text-sm font-black text-emerald-300">
                +{pts(p.user_id)}
              </motion.span>
            )}
            <span className="w-10 text-end text-lg font-black tabular-nums">{p.score}</span>
          </motion.div>
        ))}
      </div>
    </Card>
  );
}

export function ResultsPhase({ data, roomId, me, isOwner, run }: PhaseProps) {
  const { d } = useI18n();
  const { results, state, offset } = data;
  const room = state!.room;
  const competitive = room.settings.mode === 'competitive';
  const last = room.settings.rounds > 0 && room.round_no >= room.settings.rounds;
  const fresh = room.phase_started_at ? Date.now() + offset - Date.parse(room.phase_started_at) < 3000 : false;
  const [fresh0] = useState(fresh);

  if (!results) return <div className="grid place-items-center py-20"><Spinner /></div>;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <ResultsView results={results} players={state!.players} me={me} competitive={competitive} fresh={fresh0} />
      {competitive && <Leaderboard players={state!.players} results={results} me={me} />}
      <ReactionBar roomId={roomId} onLocal={data.addLocalReaction} />
      {isOwner && (
        <Button size="lg" className="w-full" onClick={() => run(() => api.skip(roomId, 'results', room.round_no))}>
          {last ? `🏁 ${d.finalResults}` : `➡️ ${d.nextRound}`}
        </Button>
      )}
    </div>
  );
}
