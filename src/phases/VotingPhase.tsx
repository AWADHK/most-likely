import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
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
    <div className="space-y-4">
      <QuestionCard question={round.question} custom={round.custom} author={round.author} category={round.category} />

      <div className="flex items-center justify-between px-1 text-sm">
        <span className="font-bold text-ink/60">{myVote ? d.voteLocked : round.participating ? d.pickSomeone : ''}</span>
        <span className="rounded-full bg-paper px-3 py-1 font-bold tabular-nums shadow-soft">{t(d.votedCount, { n: votedN, total: inRound.length })}</span>
      </div>

      {!round.participating ? (
        <div className="rounded-3xl bg-paper p-8 text-center shadow-soft">
          <div className="mb-2 text-5xl">👀</div>
          <p className="font-bold text-ink/70">{d.spectating}</p>
        </div>
      ) : myVote ? (
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', damping: 16 }} className="overflow-hidden rounded-3xl bg-paper text-center shadow-soft">
          <div className="bg-mint/10 px-6 pb-5 pt-6">
            <div className="mx-auto mb-3 w-fit"><Avatar avatar={votedFor?.avatar ?? ''} size={84} ring /></div>
            <div className="text-xl font-extrabold" dir="auto">{t(d.youVotedFor, { name: votedFor?.name ?? '—' })}</div>
            {round.my_predict_tie && <div className="mt-1 text-sm font-semibold text-ink/55">🤝 {d.predictTie}</div>}
          </div>
          <div className="flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-mint">
            <span className="grid h-5 w-5 place-items-center rounded-full bg-mint text-[10px] text-white">✓</span>
            {votedN < inRound.length ? t(d.waitingVotes, { n: inRound.length - votedN }) : d.voteLocked}
          </div>
        </motion.div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {candidates.map((p, i) => {
              const self = p.user_id === me;
              const selected = pick === p.user_id;
              return (
                <motion.button
                  key={p.user_id}
                  type="button"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: self ? 0.45 : 1, y: 0, scale: selected ? 1.02 : 1 }}
                  transition={{ delay: i * 0.03 }}
                  whileTap={self ? undefined : { scale: 0.95 }}
                  onClick={() => {
                    if (self) { toast(d.cantVoteSelf); return; }
                    play('click');
                    setPick(p.user_id);
                  }}
                  aria-pressed={selected}
                  aria-label={p.name}
                  className={`relative flex flex-col items-center gap-2 rounded-3xl border-2 px-3 pb-4 pt-5 text-center transition-colors ${
                    self ? 'cursor-not-allowed border-dashed border-line bg-transparent'
                      : selected ? 'border-brand bg-brand-soft shadow-lift'
                        : 'border-transparent bg-paper shadow-soft hover:border-line'
                  }`}
                >
                  <AnimatePresence>
                    {selected && (
                      <motion.span
                        initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}
                        className="absolute end-3 top-3 grid h-7 w-7 place-items-center rounded-full bg-brand text-sm font-black text-white"
                      >
                        ✓
                      </motion.span>
                    )}
                  </AnimatePresence>
                  <Avatar avatar={p.avatar} size={64} dim={!isOnline(p)} ring={selected} />
                  <span className="w-full truncate font-bold" dir="auto">{p.name}</span>
                  {self && <span className="-mt-1.5 text-xs font-semibold text-ink/40">({d.you})</span>}
                </motion.button>
              );
            })}
          </div>

          {competitive && (
            <label className={`flex cursor-pointer items-center gap-3 rounded-3xl border-2 px-4 py-3.5 transition ${tie ? 'border-sun bg-sun/10' : 'border-transparent bg-paper shadow-soft'}`}>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{d.predictTie}</span>
                <span className="block text-xs text-ink/50">{d.predictTieHint}</span>
              </span>
              <input type="checkbox" checked={tie} onChange={(e) => setTie(e.target.checked)} className="h-6 w-6 accent-amber-500" />
            </label>
          )}

          <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md">
            <div className="mx-auto max-w-xl">
              <Button size="lg" className="w-full" disabled={!pick} loading={sending} onClick={submit}>
                🗳️ {pick ? `${d.confirmVote} · ${players.find((p) => p.user_id === pick)?.name ?? ''}` : d.confirmVote}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
