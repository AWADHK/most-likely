import { motion } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { secondsLeft } from '../lib/game';
import { QuestionCard } from '../components/QuestionCard';
import { Button } from '../components/ui';
import { Spinner } from '../App';
import { useEffect, useState } from 'react';

export function QuestionPhase({ data, roomId, isOwner, run }: PhaseProps) {
  const { d } = useI18n();
  const { round, state, offset } = data;
  const room = state!.room;
  const [, tick] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => tick((x) => x + 1), 250);
    return () => clearInterval(iv);
  }, []);
  if (!round) return <div className="grid place-items-center py-20"><Spinner /></div>;
  const left = secondsLeft(room.phase_ends_at, offset);

  return (
    <div className="mx-auto max-w-2xl space-y-6 pt-2 sm:pt-6">
      <QuestionCard question={round.question} custom={round.custom} author={round.author} category={round.category} big />
      <div className="flex flex-col items-center gap-3 text-center">
        <motion.div
          key={left}
          initial={{ scale: 1.4 }}
          animate={{ scale: 1 }}
          transition={{ duration: 0.25 }}
          className="font-display text-7xl tabular-nums text-white/90"
        >
          {left}
        </motion.div>
        <p className="font-bold text-white/60">🤔 {d.thinkTime}</p>
      </div>
      {isOwner && (
        <Button variant="secondary" className="w-full" onClick={() => run(() => api.skip(roomId, 'question', room.round_no))}>
          ⏭️ {d.startVotingNow}
        </Button>
      )}
    </div>
  );
}
