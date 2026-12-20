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

  const topPct = rows.length ? pcts[0] : 0;

  return (
    <div className="space-y-4">
      <QuestionCard question={results.question} custom={results.custom} author={results.author} />

      <AnimatePresence mode="wait">
        {!revealed ? (
          <motion.div key="drum" exit={{ opacity: 0, scale: 0.9 }} className="grid place-items-center gap-3 rounded-3xl bg-paper py-12 text-center shadow-soft">
            <motion.div animate={{ rotate: [0, -12, 12, -12, 12, 0], scale: [1, 1.15, 1] }} transition={{ repeat: Infinity, duration: 0.6 }} className="text-6xl">🥁</motion.div>
            <div className="text-2xl font-extrabold text-ink/80">{d.drumroll}</div>
          </motion.div>
        ) : (
          <motion.div key="win" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
            {top.length > 0 && <Confetti count={top.length > 1 ? 50 : 80} />}

            {/* the spotlight */}
            <div className="relative overflow-hidden rounded-[32px] bg-ink px-5 pb-6 pt-5 text-center text-white shadow-lift">
              <div className="pointer-events-none absolute inset-x-0 -top-24 mx-auto h-64 w-64 rounded-full bg-brand/40 blur-3xl" aria-hidden />
              {results.total_votes === 0 ? (
                <div className="relative py-8 text-2xl font-extrabold text-white/80">{d.noVotes}</div>
              ) : (
                <div className="relative">
                  <div className="mb-4 flex items-center justify-center gap-2">
                    <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold text-sun">👑 {d.winnerIs}</span>
                    {results.tie && (
                      <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring' }} className="rounded-full bg-sun px-3 py-1 text-xs font-black text-ink">
                        🤝 {d.tie}
                      </motion.span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-start justify-center gap-5">
                    {top.map((r, i) => {
                      const p = byId.get(r.user_id);
                      return (
                        <motion.div
                          key={r.user_id}
                          initial={{ scale: 0.3, opacity: 0, y: 30 }}
                          animate={{ scale: 1, opacity: 1, y: 0 }}
                          transition={{ type: 'spring', damping: 12, delay: i * 0.15 }}
                          className="flex w-28 flex-col items-center gap-2"
                        >
                          <motion.span animate={{ y: [0, -5, 0], rotate: [-6, 6, -6] }} transition={{ repeat: Infinity, duration: 1.8 }} className="-mb-3 text-4xl">👑</motion.span>
                          <Avatar avatar={p?.avatar ?? ''} size={top.length > 2 ? 68 : 96} ring />
                          <div className="w-full truncate text-2xl font-extrabold" dir="auto">{p?.name ?? '—'}{r.user_id === me && ' 🫵'}</div>
                        </motion.div>
                      );
                    })}
                  </div>
                  <div className="mt-4 flex justify-center gap-6">
                    <div><div className="text-3xl font-black tabular-nums"><CountUp to={top[0]?.votes ?? 0} delay={200} /></div><div className="text-xs text-white/50">{(top[0]?.votes ?? 0) === 1 ? d.vote1 : d.votes}</div></div>
                    <div className="w-px bg-white/15" />
                    <div><div className="text-3xl font-black tabular-nums" dir="ltr"><CountUp to={topPct} delay={200} suffix="%" /></div><div className="text-xs text-white/50">{t(d.totalVotes, { n: results.total_votes })}</div></div>
                  </div>
                </div>
              )}
            </div>

            {/* what this round meant for me */}
            <div className="flex flex-wrap justify-center gap-2 text-sm font-semibold">
              {mine && mine.votes > 0 && <span className="rounded-full bg-paper px-3 py-1.5 shadow-soft">🗳️ {t(d.youGot, { n: mine.votes })}</span>}
              {mine && (myTarget ? (
                <span className={`rounded-full px-3 py-1.5 ${mine.correct ? 'bg-mint/15 text-emerald-700' : 'bg-paper shadow-soft'}`} dir="auto">
                  {t(mine.correct ? d.yourGuessRight : d.yourGuessWrong, { name: nameOf(myTarget) })}
                </span>
              ) : <span className="rounded-full bg-paper px-3 py-1.5 text-ink/50 shadow-soft">{d.didntVote}</span>)}
              {competitive && mine?.predict_tie && (
                <span className={`rounded-full px-3 py-1.5 ${results.tie ? 'bg-sun/20 text-amber-700' : 'bg-rose-100 text-rose-600'}`}>
                  {results.tie ? d.tieRight : d.tieWrong}
                </span>
              )}
              {competitive && mine && mine.points > 0 && (
                <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', delay: 0.6 }} className="rounded-full bg-mint px-3 py-1.5 font-black text-white" dir="ltr">
                  +{mine.points} {d.pts}
                </motion.span>
              )}
            </div>

            {/* all votes */}
            {results.total_votes > 0 && (
              <Card className="p-4">
                <div className="mb-4 flex items-center justify-between text-sm">
                  <span className="font-extrabold">📊 {t(d.totalVotes, { n: results.total_votes })}</span>
                  {!results.public && <span className="rounded-full bg-cream px-2.5 py-1 text-xs font-semibold text-ink/50">🙈 {d.votersHidden}</span>}
                </div>
                <div className="space-y-3.5">
                  {rows.map((r, i) => {
                    const p = byId.get(r.user_id);
                    return (
                      <div key={r.user_id}>
                        <div className="flex items-center gap-3">
                          <Avatar avatar={p?.avatar ?? ''} size={38} />
                          <div className="min-w-0 flex-1">
                            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                              <span className="truncate font-bold" dir="auto">{r.is_top && '👑 '}{nameOf(r.user_id)}{r.user_id === me && <span className="font-medium text-ink/40"> ({d.you})</span>}</span>
                              <span className="shrink-0 tabular-nums text-ink/50" dir="ltr">
                                <b className="text-ink"><CountUp to={r.votes} delay={300 + i * 90} /></b> · <CountUp to={pcts[i]} delay={300 + i * 90} suffix="%" />
                              </span>
                            </div>
                            <div className="h-2.5 overflow-hidden rounded-full bg-cream">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${pcts[i]}%` }}
                                transition={{ duration: 0.9, delay: 0.3 + i * 0.09, ease: 'easeOut' }}
                                className={`h-full rounded-full ${r.is_top ? 'hero-grad' : 'bg-sea/70'}`}
                              />
                            </div>
                          </div>
                        </div>
                        {results.public && r.voters && r.voters.length > 0 && (
                          <div className="ms-[50px] mt-2 flex flex-wrap items-center gap-1">
                            {r.voters.map((v) => (
                              <span key={v} className="inline-flex items-center gap-1 rounded-full bg-cream py-0.5 pe-2 ps-0.5 text-[11px] font-medium text-ink/60">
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
      <h3 className="mb-3 text-base font-extrabold">🏆 {d.leaderboard}</h3>
      <div className="space-y-1.5">
        {ranked.map((p) => (
          <motion.div layout key={p.user_id} className={`flex items-center gap-3 rounded-2xl px-2.5 py-2 ${p.user_id === me ? 'bg-brand-soft' : 'bg-cream'}`}>
            <span className={`grid h-7 w-7 place-items-center rounded-full text-xs font-black ${p.rank === 1 ? 'bg-sun text-ink' : p.rank === 2 ? 'bg-slate-300 text-ink' : p.rank === 3 ? 'bg-orange-300 text-ink' : 'bg-paper text-ink/50'}`}>{p.rank}</span>
            <Avatar avatar={p.avatar} size={34} />
            <span className="min-w-0 flex-1 truncate font-bold" dir="auto">{p.name}</span>
            {pts(p.user_id) > 0 && (
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.5, type: 'spring' }} dir="ltr" className="rounded-full bg-mint/15 px-2 py-0.5 text-xs font-black text-emerald-700">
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
    <div className="space-y-4">
      <ResultsView results={results} players={state!.players} me={me} competitive={competitive} fresh={fresh0} />
      {competitive && <Leaderboard players={state!.players} results={results} me={me} />}
      <ReactionBar roomId={roomId} onLocal={data.addLocalReaction} />
      {isOwner && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md">
          <div className="mx-auto max-w-xl">
            <Button size="lg" className="w-full" onClick={() => run(() => api.skip(roomId, 'results', room.round_no))}>
              {last ? `🏁 ${d.finalResults}` : `⏭️ ${d.nextRound}`}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
