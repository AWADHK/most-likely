import { useState } from 'react';
import { motion } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { play } from '../lib/sound';
import { QuestionCard } from '../components/QuestionCard';
import { Avatar } from '../components/Avatar';
import { Button, useToast } from '../components/ui';
import { Spinner } from '../App';

export function VotingPhase({ data, roomId, me, run, isOnline }: PhaseProps) {
  const { d, t } = useI18n();
  const toast = useToast();
  const { round, state } = data;
  const [pick, setPick] = useState<string | null>(null);
  const [tie, setTie] = useState(false);
  const [sending, setSending] = useState(false);
  if (!round || !state) return <div className="grid place-items-center py-20"><Spinner /></div>;

  const players = state.players;
  const competitive = state.room.settings.mode === 'competitive';
  const candidates = players.filter((p) => round.candidates.includes(p.user_id));
  const inRound = players.filter((p) => p.in_round);
  const votedN = inRound.filter((p) => p.voted).length;
  const myVote = round.my_vote;
  const votedFor = myVote ? players.find((p) => p.user_id === myVote) : undefined;

  async function submit() {
    if (!pick) return;
    setSending(true);
    const ok = await run(() => api.vote(roomId, pick, competitive && tie));
    setSending(false);
    if (ok) { play('submit'); await data.reloadRound(); }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <QuestionCard question={round.question} custom={round.custom} author={round.author} category={round.category} />

      <div className="flex items-center justify-between px-1 text-sm">
        <span className="font-bold text-white/70">{myVote ? d.voteLocked : round.participating ? d.pickSomeone : ''}</span>
        <span className="rounded-full bg-white/10 px-2.5 py-0.5 font-bold tabular-nums">{t(d.votedCount, { n: votedN, total: inRound.length })}</span>
      </div>

      {!round.participating ? (
        <div className="rounded-3xl bg-white/5 p-8 text-center">
          <div className="mb-2 text-5xl">👀</div>
          <p className="font-bold text-white/80">{d.spectating}</p>
        </div>
      ) : myVote ? (
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="rounded-3xl border border-emerald-400/30 bg-emerald-500/10 p-6 text-center">
          <div className="mx-auto mb-3 w-fit"><Avatar avatar={votedFor?.avatar ?? ''} size={80} ring /></div>
          <div className="text-xl font-black" dir="auto">✅ {t(d.youVotedFor, { name: votedFor?.name ?? '—' })}</div>
          {round.my_predict_tie && <div className="mt-1 text-sm text-white/60">🤝 {d.predictTie}</div>}
          {votedN < inRound.length && <div className="mt-3 text-sm text-white/60">⏳ {t(d.waitingVotes, { n: inRound.length - votedN })}</div>}
        </motion.div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
            {candidates.map((p, i) => {
              const self = p.user_id === me;
              const selected = pick === p.user_id;
              return (
                <motion.button
                  key={p.user_id}
                  type="button"
                  initial={{ opacity: 0, y: 14, scale: 0.9 }}
                  animate={{ opacity: self ? 0.4 : 1, y: 0, scale: selected ? 1.04 : 1 }}
                  transition={{ delay: i * 0.03 }}
                  whileTap={self ? undefined : { scale: 0.93 }}
                  onClick={() => {
                    if (self) { toast(d.cantVoteSelf); return; }
                    play('click');
                    setPick(p.user_id);
                  }}
                  aria-pressed={selected}
                  aria-label={p.name}
                  className={`relative flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-center transition ${
                    self ? 'cursor-not-allowed border-white/5 bg-white/[0.02] grayscale'
                      : selected ? 'border-amber-300 bg-gradient-to-b from-amber-400/25 to-rose-500/20 shadow-xl shadow-amber-500/20'
                        : 'border-white/10 bg-white/[0.05] hover:bg-white/10'
                  }`}
                >
                  {selected && <span className="absolute -top-3 text-2xl">👑</span>}
                  <Avatar avatar={p.avatar} size={56} dim={!isOnline(p)} ring={selected} />
                  <span className="w-full truncate text-sm font-bold" dir="auto">{p.name}{self && <span className="text-white/50"> ({d.you})</span>}</span>
                  {p.voted && <span className="absolute end-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-emerald-400 text-[10px] font-black text-emerald-950">✓</span>}
                </motion.button>
              );
            })}
          </div>

          {competitive && (
            <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
              <input type="checkbox" checked={tie} onChange={(e) => setTie(e.target.checked)} className="h-5 w-5 accent-violet-500" />
              <span>
                <span className="block font-bold">{d.predictTie}</span>
                <span className="block text-xs text-white/55">{d.predictTieHint}</span>
              </span>
            </label>
          )}

          <div className="sticky bottom-3 z-20">
            <Button size="lg" className="w-full" disabled={!pick} loading={sending} onClick={submit}>
              🗳️ {d.confirmVote}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
