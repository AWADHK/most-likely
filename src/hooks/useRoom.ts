import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { api, GameError, type ErrorCode } from '../lib/api';
import type { ChatMessage, Reaction, Results, RoomState, RoundInfo } from '../lib/types';
import { play } from '../lib/sound';

const FATAL: ErrorCode[] = ['KICKED', 'NOT_IN_ROOM', 'ROOM_NOT_FOUND'];
const RESULT_PHASES = ['results', 'final'];

export interface FloatingReaction { key: string; emoji: string; user_id: string; x: number }

export interface RoomData {
  state: RoomState | null;
  round: RoundInfo | null;
  results: Results | null;
  chat: ChatMessage[];
  floating: FloatingReaction[];
  online: Set<string> | null; // null until realtime presence is up
  offset: number;             // server clock - local clock (ms)
  fatal: ErrorCode | null;
  realtime: boolean;
  refresh: () => void;
  reloadRound: () => Promise<void>;
  addLocalReaction: (emoji: string) => void;
}

// Keeps one room in sync: realtime events from Postgres trigger a re-read
// of the state through the secure functions, with a slow poll as a safety net.
export function useRoom(roomId: string, me: string): RoomData {
  const [state, setState] = useState<RoomState | null>(null);
  const [round, setRound] = useState<RoundInfo | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [floating, setFloating] = useState<FloatingReaction[]>([]);
  const [online, setOnline] = useState<Set<string> | null>(null);
  const [offset, setOffset] = useState(0);
  const [fatal, setFatal] = useState<ErrorCode | null>(null);
  const [realtime, setRealtime] = useState(false);

  const loadedKey = useRef('');
  const inflight = useRef(false);
  const again = useRef(false);
  const lastChatId = useRef(0);
  const lastReactionId = useRef(-1);
  const seenReactions = useRef(new Set<number>());
  const alive = useRef(true);

  const handleErr = useCallback((e: unknown) => {
    if (e instanceof GameError && FATAL.includes(e.code)) setFatal(e.code);
  }, []);

  const reloadRound = useCallback(async () => {
    try { setRound(await api.round(roomId)); } catch (e) { handleErr(e); }
  }, [roomId, handleErr]);

  const loadState = useCallback(async () => {
    const before = Date.now();
    const s = await api.roomState(roomId);
    const after = Date.now();
    if (!alive.current) return;
    // estimate the server clock from the middle of the request
    setOffset(Date.parse(s.server_now) - (before + after) / 2);
    setState(s);
    const ph = s.room.phase;
    const key = `${ph}:${s.room.round_no}`;
    // results can be missing for a moment right after the phase changes, so retry until we have them
    const needResults = RESULT_PHASES.includes(ph) && s.room.round_no > 0;
    if (key !== loadedKey.current || (needResults && !resultsRef.current)) {
      const [r, res] = await Promise.all([
        ph === 'lobby' ? null : api.round(roomId),
        needResults ? api.results(roomId) : null,
      ]);
      if (!alive.current) return;
      setRound(r);
      setResults(res);
      resultsRef.current = res;
      loadedKey.current = key;
    }
  }, [roomId]);
  const resultsRef = useRef<Results | null>(null);

  const refresh = useCallback(() => {
    if (inflight.current) { again.current = true; return; }
    inflight.current = true;
    void (async () => {
      try {
        do {
          again.current = false;
          await loadState();
        } while (again.current);
      } catch (e) {
        handleErr(e);
      } finally {
        inflight.current = false;
      }
    })();
  }, [loadState, handleErr]);

  const addChat = useCallback((msgs: ChatMessage[]) => {
    if (!msgs.length) return;
    setChat((prev) => {
      const ids = new Set(prev.map((m) => m.id));
      const fresh = msgs.filter((m) => !ids.has(m.id));
      if (!fresh.length) return prev;
      if (fresh.some((m) => m.user_id !== me)) play('chat');
      const next = [...prev, ...fresh].sort((a, b) => a.id - b.id).slice(-150);
      lastChatId.current = next[next.length - 1].id;
      return next;
    });
  }, [me]);

  const showReaction = useCallback((emoji: string, user: string, key: string) => {
    const item = { key, emoji, user_id: user, x: 8 + Math.random() * 84 };
    setFloating((f) => [...f.slice(-30), item]);
    setTimeout(() => setFloating((f) => f.filter((x) => x.key !== key)), 2600);
  }, []);

  const addReactions = useCallback((rows: Reaction[]) => {
    for (const r of rows) {
      lastReactionId.current = Math.max(lastReactionId.current, r.id);
      if (seenReactions.current.has(r.id)) continue;
      seenReactions.current.add(r.id);
      // my own taps are shown instantly by addLocalReaction
      if (r.user_id !== me && Date.now() - Date.parse(r.created_at) < 8000) showReaction(r.emoji, r.user_id, `r${r.id}`);
    }
  }, [me, showReaction]);

  const addLocalReaction = useCallback((emoji: string) => {
    showReaction(emoji, me, `l${Date.now()}${Math.random()}`);
  }, [me, showReaction]);

  const pollChat = useCallback(async () => {
    try { addChat(await api.chat(roomId, lastChatId.current)); } catch (e) { handleErr(e); }
  }, [roomId, addChat, handleErr]);

  const pollReactions = useCallback(async () => {
    try {
      const rows = await api.reactions(roomId, Math.max(lastReactionId.current, 0));
      if (lastReactionId.current < 0) {
        // first load: don't replay old reactions
        rows.forEach((r) => seenReactions.current.add(r.id));
        lastReactionId.current = rows.length ? rows[rows.length - 1].id : 0;
      } else addReactions(rows);
    } catch (e) { handleErr(e); }
  }, [roomId, addReactions, handleErr]);

  // first load + realtime subscription
  useEffect(() => {
    alive.current = true;
    loadedKey.current = '';
    lastChatId.current = 0;
    lastReactionId.current = -1;
    setChat([]);
    refresh();
    void pollChat();
    void pollReactions();

    const ch = supabase.channel(`ml-room:${roomId}`, { config: { presence: { key: me } } });
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'ml_rooms', filter: `id=eq.${roomId}` }, () => refresh())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ml_players', filter: `room_id=eq.${roomId}` }, () => refresh())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ml_chat', filter: `room_id=eq.${roomId}` },
        (payload) => addChat([payload.new as ChatMessage]))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ml_reactions', filter: `room_id=eq.${roomId}` },
        (payload) => addReactions([payload.new as Reaction]))
      .on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(ch.presenceState()))))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtime(true);
          void ch.track({ at: Date.now() });
          refresh();
          void pollChat();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setRealtime(false);
          setOnline(null);
        }
      });

    return () => {
      alive.current = false;
      void supabase.removeChannel(ch);
    };
  }, [roomId, me, refresh, pollChat, pollReactions, addChat, addReactions]);

  // safety net: poll (faster when realtime is down), heartbeat, refresh on focus
  useEffect(() => {
    const poll = setInterval(() => {
      refresh();
      if (!realtime) { void pollChat(); void pollReactions(); }
    }, realtime ? 5000 : 2000);
    const beat = () => api.heartbeat(roomId).catch(handleErr);
    void beat();
    const hb = setInterval(beat, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') { refresh(); void beat(); void pollChat(); }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      clearInterval(poll);
      clearInterval(hb);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [roomId, realtime, refresh, pollChat, pollReactions, handleErr]);

  // every client asks the server to move on when its timer hits zero;
  // the server checks the time itself and only the first call wins
  const phase = state?.room.phase;
  const roundNo = state?.room.round_no ?? 0;
  const endsAt = state?.room.phase_ends_at;
  useEffect(() => {
    if (!phase || !endsAt || phase === 'lobby' || phase === 'final') return;
    let lastCall = 0;
    let stopped = false;
    const iv = setInterval(() => {
      const now = Date.now() + offset;
      if (now >= Date.parse(endsAt) && Date.now() - lastCall > 3000) {
        lastCall = Date.now();
        setTimeout(() => {
          if (stopped) return;
          api.advance(roomId, phase, roundNo).then((moved) => { if (moved) refresh(); }).catch(handleErr);
        }, Math.random() * 600);
      }
    }, 300);
    return () => { stopped = true; clearInterval(iv); };
  }, [roomId, phase, roundNo, endsAt, offset, refresh, handleErr]);

  return { state, round, results, chat, floating, online, offset, fatal, realtime, refresh, reloadRound, addLocalReaction };
}
