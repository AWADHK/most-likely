import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useRoom, type RoomData } from '../hooks/useRoom';
import { useI18n } from '../lib/i18n';
import { api, GameError } from '../lib/api';
import { play } from '../lib/sound';
import { Timer } from '../components/Timer';
import { Avatar } from '../components/Avatar';
import { Chat } from '../components/Chat';
import { TopControls } from '../components/TopControls';
import { Button, ConfirmModal, Modal, useToast } from '../components/ui';
import { StatusDot } from '../components/PlayerCard';
import { Spinner } from '../App';
import { Lobby } from '../phases/Lobby';
import { QuestionPhase } from '../phases/QuestionPhase';
import { VotingPhase } from '../phases/VotingPhase';
import { ResultsPhase } from '../phases/ResultsPhase';
import { FinalPhase } from '../phases/FinalPhase';
import { FloatingReactions } from '../components/Reactions';
import type { Phase, Player } from '../lib/types';

export interface PhaseProps {
  data: RoomData;
  roomId: string;
  me: string;
  isOwner: boolean;
  run: (fn: () => Promise<unknown>) => Promise<boolean>; // runs an action and shows errors as toasts
  isOnline: (p: Player) => boolean;
}

const TIMED: Phase[] = ['question', 'voting', 'results'];

export function Room({ roomId, me, onExit }: { roomId: string; me: string; onExit: () => void }) {
  const { d, t } = useI18n();
  const toast = useToast();
  const data = useRoom(roomId, me);
  const { state, fatal, online, offset } = data;
  const [playersOpen, setPlayersOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [seenChat, setSeenChat] = useState(0);
  const [confirm, setConfirmRaw] = useState<null | { text: string; action: () => void; danger?: boolean }>(null);

  const phase = state?.room.phase;
  const lastPhase = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (phase && lastPhase.current && phase !== lastPhase.current && phase !== 'results') play('phase');
    lastPhase.current = phase;
  }, [phase]);

  // nothing is unread while the chat is open
  useEffect(() => {
    if (chatOpen) setSeenChat(data.chat.length);
  }, [chatOpen, data.chat.length]);

  async function run(fn: () => Promise<unknown>) {
    try {
      await fn();
      data.refresh();
      return true;
    } catch (e) {
      toast(d.errors[e instanceof GameError ? e.code : 'UNKNOWN'], 'error');
      data.refresh();
      return false;
    }
  }

  if (fatal) {
    return (
      <div className="mx-auto grid min-h-dvh max-w-md place-items-center p-6 text-center">
        <div>
          <div className="mb-3 text-6xl">🚪</div>
          <h2 className="mb-5 text-2xl font-black">{fatal === 'KICKED' ? d.removedTitle : d.roomGone}</h2>
          <Button onClick={onExit}>{d.goHome}</Button>
        </div>
      </div>
    );
  }
  if (!state) return <div className="grid min-h-dvh place-items-center"><Spinner label={d.connecting} /></div>;

  const { room, players } = state;
  const isOwner = room.owner_id === me;
  const isOnline = (p: Player) => (p.user_id === me ? true : online ? online.has(p.user_id) : p.connected);
  const props: PhaseProps = { data, roomId, me, isOwner, run, isOnline };
  const unread = Math.max(0, data.chat.length - seenChat);
  const inGame = room.phase !== 'lobby' && room.phase !== 'final';
  const voting = room.phase === 'voting';
  const roundLabel = room.settings.rounds > 0
    ? t(d.round, { n: room.round_no, total: room.settings.rounds })
    : t(d.roundNoLimit, { n: room.round_no });

  // close the players sheet first so the confirm box isnt hidden behind it
  const setConfirm = (c: null | { text: string; action: () => void; danger?: boolean }) => {
    if (c) setPlayersOpen(false);
    setConfirmRaw(c);
  };

  const leave = () => setConfirm({
    text: d.leaveConfirm, danger: true,
    action: () => { void run(() => api.leaveRoom(roomId)).then(() => onExit()); },
  });

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-3 pb-6 sm:px-5">
      {/* header */}
      <header className="sticky top-0 z-30 -mx-3 mb-3 flex items-center gap-2 border-b border-white/5 bg-[#0b0a1a]/80 px-3 py-2 backdrop-blur-xl sm:-mx-5 sm:px-5">
        <button
          onClick={() => { void navigator.clipboard?.writeText(room.code); toast(d.copied); }}
          className="rounded-xl bg-white/10 px-2.5 py-1.5 font-mono text-sm font-black tracking-widest"
          dir="ltr"
          title={d.copyCode}
        >
          {room.code}
        </button>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-extrabold">{d.phaseNames[room.phase]}</div>
          {inGame && (
            <div className="truncate text-xs text-white/50">
              {roundLabel} · {d.modes[room.settings.mode].name}
            </div>
          )}
        </div>
        {TIMED.includes(room.phase) && (
          <Timer
            key={`${room.phase}-${room.round_no}`}
            startedAt={room.phase_started_at}
            endsAt={room.phase_ends_at}
            offset={offset}
            size={48}
            tick={room.phase === 'voting'}
          />
        )}
        <button onClick={() => setPlayersOpen(true)} className="relative grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-white/20" aria-label={d.players}>
          👥<span className="absolute -end-1 -top-1 rounded-full bg-violet-500 px-1.5 text-[10px] font-black">{players.length}</span>
        </button>
        <div className="hidden sm:block"><TopControls showStats={false} /></div>
        <button onClick={leave} className="grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-rose-500/80" aria-label={d.leave} title={d.leave}>🚪</button>
      </header>

      {/* who has voted (never for whom) */}
      {voting && (
        <div className="no-scrollbar -mx-3 mb-3 flex gap-3 overflow-x-auto px-3 pb-1">
          {players.filter((p) => p.in_round).map((p) => (
            <div key={p.user_id} className="flex w-14 shrink-0 flex-col items-center gap-1">
              <div className="relative">
                <Avatar avatar={p.avatar} size={40} dim={!isOnline(p)} />
                <span className="absolute -bottom-1 -end-1 scale-75"><StatusDot done={p.voted} /></span>
              </div>
              <span className="w-full truncate text-center text-[11px] text-white/70" dir="auto">{p.name}</span>
            </div>
          ))}
        </div>
      )}

      <main className="flex-1 pb-20">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${room.phase}-${room.round_no}`}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            transition={{ duration: 0.25 }}
          >
            {room.phase === 'lobby' && <Lobby {...props} />}
            {room.phase === 'question' && <QuestionPhase {...props} />}
            {room.phase === 'voting' && <VotingPhase {...props} />}
            {room.phase === 'results' && <ResultsPhase {...props} />}
            {room.phase === 'final' && <FinalPhase {...props} />}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* sound + language on phones */}
      <div className="mt-6 flex justify-center sm:hidden"><TopControls showStats={false} /></div>

      <FloatingReactions items={data.floating} />

      <button
        onClick={() => setChatOpen(true)}
        className="fixed bottom-5 end-5 z-40 grid h-14 w-14 place-items-center rounded-full bg-gradient-to-br from-cyan-400 via-violet-500 to-rose-500 text-2xl shadow-xl shadow-violet-500/30"
        aria-label={d.chat}
      >
        💬
        {unread > 0 && <span className="absolute -end-1 -top-1 min-w-6 rounded-full bg-amber-400 px-1.5 text-xs font-black text-black">{unread}</span>}
      </button>

      <Modal open={chatOpen} onClose={() => setChatOpen(false)} title={d.chat}>
        <Chat roomId={roomId} me={me} messages={data.chat} className="h-[60vh]" />
      </Modal>

      <Modal open={playersOpen} onClose={() => setPlayersOpen(false)} title={`${d.players} (${players.length}/${room.settings.max_players})`}>
        <div className="space-y-2">
          {players.map((p) => (
            <div key={p.user_id} className="flex items-center gap-3 rounded-2xl bg-white/5 p-2.5">
              <Avatar avatar={p.avatar} size={40} dim={!isOnline(p)} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-bold" dir="auto">
                  {p.user_id === room.owner_id && '👑 '}{p.name}{p.user_id === me && <span className="text-white/50"> ({d.you})</span>}
                </div>
                <div className="text-xs text-white/50">
                  {room.settings.mode === 'competitive' ? `${p.score} ${d.pts}` : ''}
                  {!isOnline(p) && `${room.settings.mode === 'competitive' ? ' · ' : ''}${d.offline}`}
                </div>
              </div>
              {isOwner && p.user_id !== me && (
                <div className="flex gap-1.5">
                  <Button
                    size="sm" variant="secondary" title={d.makeHost} aria-label={d.makeHost}
                    onClick={() => setConfirm({ text: t(d.makeHostConfirm, { name: p.name }), action: () => void run(() => api.makeHost(roomId, p.user_id)) })}
                  >
                    👑
                  </Button>
                  <Button
                    size="sm" variant="secondary"
                    onClick={() => setConfirm({ text: t(d.kickConfirm, { name: p.name }), danger: true, action: () => void run(() => api.kick(roomId, p.user_id)) })}
                  >
                    {d.kick}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
        {isOwner && inGame && (
          <Button
            variant="danger" className="mt-4 w-full"
            onClick={() => setConfirm({ text: d.endGameConfirm, danger: true, action: () => void run(() => api.endGame(roomId)) })}
          >
            {d.endGame}
          </Button>
        )}
      </Modal>

      <ConfirmModal
        open={!!confirm}
        text={confirm?.text ?? ''}
        danger={confirm?.danger}
        confirmLabel={d.confirm}
        cancelLabel={d.cancel}
        onConfirm={() => confirm?.action()}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}
