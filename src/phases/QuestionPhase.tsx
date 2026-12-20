import { motion } from 'framer-motion';
import type { PhaseProps } from '../screens/Room';
import { useI18n } from '../lib/i18n';
import { api } from '../lib/api';
import { QuestionCard } from '../components/QuestionCard';
import { Timer } from '../components/Timer';
import { Button } from '../components/ui';
import { Spinner } from '../App';

export function QuestionPhase({ data, roomId, isOwner, run }: PhaseProps) {
  const { d } = useI18n();
  const { round, state, offset } = data;
  const room = state!.room;
  if (!round) return <div className="grid place-items-center py-20"><Spinner /></div>;

  return (
    <div className="space-y-8 pt-2">
      <QuestionCard question={round.question} custom={round.custom} author={round.author} category={round.category} big />
      <div className="flex flex-col items-center gap-3 text-center">
        <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', damping: 14 }}>
          <Timer startedAt={room.phase_started_at} endsAt={room.phase_ends_at} offset={offset} size={112} tick={false} />
        </motion.div>
        <p className="font-semibold text-ink/55">🤔 {d.thinkTime}</p>
      </div>
      {isOwner && (
        <Button variant="secondary" className="w-full" onClick={() => run(() => api.skip(roomId, 'question', room.round_no))}>
          ⏭️ {d.startVotingNow}
        </Button>
      )}
    </div>
  );
}
