// Multiplayer sync test against a running Supabase (local `supabase start`
// or a real project). Signs in several anonymous players, each with its own
// realtime connection, and plays through the public API like the app does.
//
// run: SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=... node scripts/sync-test.mjs
import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';

const URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const KEY = process.env.SUPABASE_ANON_KEY;
if (!KEY) { console.error('set SUPABASE_ANON_KEY'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0; const failures = [];
async function step(name, fn) {
  const t0 = Date.now();
  try { await fn(); passed++; console.log(`  ✓ ${name} (${Date.now() - t0}ms)`); }
  catch (e) { failures.push(name); console.log(`  ✗ ${name}\n     ${e.message}`); }
}

class Player {
  constructor(name) {
    this.name = name;
    this.sb = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    this.events = [];
    this.chat = [];
    this.reactions = [];
  }
  async signIn() {
    const { data, error } = await this.sb.auth.signInAnonymously();
    if (error) throw error;
    this.id = data.user.id;
    this.session = data.session;
  }
  async rpc(fn, args = {}) {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  }
  subscribe(roomId) {
    return new Promise((resolve, reject) => {
      this.ch = this.sb.channel(`ml-room:${roomId}`, { config: { presence: { key: this.id } } })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'ml_rooms', filter: `id=eq.${roomId}` },
          (p) => this.events.push({ t: 'room', phase: p.new?.phase, round: p.new?.round_no, at: Date.now() }))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'ml_players', filter: `room_id=eq.${roomId}` },
          (p) => this.events.push({ t: 'player', row: p.new, at: Date.now() }))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ml_chat', filter: `room_id=eq.${roomId}` },
          (p) => this.chat.push(p.new))
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ml_reactions', filter: `room_id=eq.${roomId}` },
          (p) => this.reactions.push(p.new))
        .on('presence', { event: 'sync' }, () => { this.presence = Object.keys(this.ch.presenceState()); })
        .subscribe((s) => {
          if (s === 'SUBSCRIBED') { this.ch.track({ at: Date.now() }); resolve(); }
          if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') reject(new Error(`${this.name}: ${s}`));
        });
    });
  }
  sawPhase(phase, round) { return this.events.some((e) => e.t === 'room' && e.phase === phase && e.round === round); }
  async close() { if (this.ch) await this.sb.removeChannel(this.ch); }
}

async function waitFor(cond, ms = 8000, what = 'condition') {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await cond()) return; await sleep(100); }
  throw new Error(`timed out waiting for ${what}`);
}

const names = ['Awad', 'Hassan', 'Rabee', 'Shams', 'Muhammad', 'Late'];
const P = names.map((n) => new Player(n));
const outsider = new Player('Outsider');
const AV = '🦊|1';
let room, code;
const [host] = P;
const players5 = P.slice(0, 5);

try {
  console.log(`Supabase at ${URL}\n`);
  await step('6 players + 1 outsider sign in anonymously', async () => {
    await Promise.all([...P, outsider].map((p) => p.signIn()));
    assert.equal(new Set(P.map((p) => p.id)).size, 6);
  });
  await step('host creates a room, 4 friends join by code', async () => {
    const r = await host.rpc('ml_create_room', { p_name: host.name, p_avatar: AV, p_settings: { mode: 'competitive', anonymous: false, rounds: 5, vote_time: 15 } });
    room = r.room_id; code = r.code;
    for (const p of players5.slice(1)) await p.rpc('ml_join_room', { p_code: code, p_name: p.name, p_avatar: AV });
  });
  await step('everyone (and the outsider) opens a realtime connection; presence sees 5', async () => {
    await Promise.all([...players5, outsider].map((p) => p.subscribe(room)));
    await waitFor(() => players5.every((p) => p.presence?.length >= 5), 8000, 'presence');
  });
  await step('a 6th player joining shows up on everyone else\'s screen', async () => {
    await P[5].rpc('ml_join_room', { p_code: code, p_name: P[5].name, p_avatar: AV });
    await waitFor(() => players5.every((p) => p.events.some((e) => e.t === 'player' && e.row?.user_id === P[5].id)), 8000, 'join event');
    await P[5].subscribe(room);
  });
  await step('chat and emoji reactions reach every member in real time', async () => {
    await P[1].rpc('ml_send_chat', { p_room: room, p_body: 'يلا 🔥' });
    await P[2].rpc('ml_react', { p_room: room, p_emoji: '😂' });
    await waitFor(() => P.every((p) => p.chat.length === 1 && p.reactions.length === 1), 8000, 'chat + reaction');
  });
  await step('host starts: every client gets the question phase', async () => {
    await host.rpc('ml_start_game', { p_room: room });
    await waitFor(() => P.every((p) => p.sawPhase('question', 1)), 8000, 'question phase');
    const qs = await Promise.all(P.map((p) => p.rpc('ml_get_round', { p_room: room })));
    assert.ok(qs.every((q) => q.question.ar === qs[0].question.ar && q.question.en));
  });
  await step('the 10 second timer: all 6 clients call advance at once, exactly one moves the game', async () => {
    await sleep(10200);
    const res = await Promise.all(P.map((p) => p.rpc('ml_advance_phase', { p_room: room, p_phase: 'question', p_round: 1 })));
    assert.equal(res.filter(Boolean).length, 1);
    await waitFor(() => P.every((p) => p.sawPhase('voting', 1)), 8000, 'voting phase');
  });
  await step('votes arrive in parallel; others see who voted, the last one shows results', async () => {
    // 4 vote for Hassan, Hassan votes Awad, Late votes Hassan
    const target = (p) => (p === P[1] ? P[0] : P[1]);
    const others = P.filter((p) => p !== P[1]);
    const results = await Promise.allSettled([
      ...others.map((p) => p.rpc('ml_cast_vote', { p_room: room, p_target: target(p).id, p_predict_tie: false })),
      // a double tap: the same vote sent twice at the same moment
      P[3].rpc('ml_cast_vote', { p_room: room, p_target: P[1].id, p_predict_tie: false }),
    ]);
    assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
    await waitFor(() => P[1].events.some((e) => e.t === 'player' && e.row?.voted), 8000, 'voted flag');
    const flags = await P[1].rpc('ml_get_room_state', { p_room: room });
    assert.equal(flags.players.filter((p) => p.voted).length, 5);
    assert.equal(await P[1].rpc('ml_get_results', { p_room: room }), null);
    await P[1].rpc('ml_cast_vote', { p_room: room, p_target: P[0].id, p_predict_tie: true });
    await waitFor(() => P.every((p) => p.sawPhase('results', 1)), 8000, 'results phase');
    const all = await Promise.all(P.map((p) => p.rpc('ml_get_results', { p_room: room })));
    for (const r of all) {
      const top = r.tally.filter((t) => t.is_top);
      assert.equal(top.length, 1); assert.equal(top[0].user_id, P[1].id); assert.equal(top[0].votes, 5);
      assert.equal(r.total_votes, 6); assert.equal(r.public, true);
      assert.equal(top[0].voters.length, 5);
    }
    const me = all[0].tally.find((t) => t.user_id === P[0].id);
    assert.equal(me.points, 1);
    assert.equal(all[0].tally.find((t) => t.user_id === P[1].id).points, 0); // predicted a tie, no tie
  });
  await step('reconnect: a new client with the same session keeps the seat', async () => {
    const again = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    await again.auth.setSession({ access_token: P[2].session.access_token, refresh_token: P[2].session.refresh_token });
    const { data, error } = await again.rpc('ml_join_room', { p_code: code, p_name: P[2].name, p_avatar: AV });
    if (error) throw new Error(error.message);
    assert.equal(data.room_id, room);
    const st = (await again.rpc('ml_get_room_state', { p_room: room })).data;
    assert.equal(st.players.length, 6);
    assert.equal(st.players.find((p) => p.user_id === P[2].id).score, 1);
  });
  await step('kick: the removed player stops getting room updates and is refused', async () => {
    await host.rpc('ml_kick_player', { p_room: room, p_target: P[5].id });
    const before = P[5].events.filter((e) => e.t === 'room').length;
    await host.rpc('ml_skip_phase', { p_room: room, p_phase: 'results', p_round: 1 });
    await waitFor(() => players5.every((p) => p.sawPhase('question', 2)), 8000, 'next round');
    await sleep(1000);
    assert.equal(P[5].events.filter((e) => e.t === 'room').length, before);
    await assert.rejects(P[5].rpc('ml_get_room_state', { p_room: room }), /KICKED/);
  });
  await step('host ends the game; final screen and history for everyone', async () => {
    await host.rpc('ml_end_game', { p_room: room });
    await waitFor(() => players5.every((p) => p.sawPhase('final', 2)), 8000, 'final');
    const h = await P[1].rpc('ml_get_my_history');
    assert.equal(h[0].code, code);
    assert.equal(h[0].rounds.length, 1);
    assert.equal(h[0].rounds[0].top[0].name, 'Hassan');
  });
  await step('the outsider received nothing at all (RLS on realtime)', async () => {
    assert.equal(outsider.events.length + outsider.chat.length + outsider.reactions.length, 0);
    const { data } = await outsider.sb.from('ml_rooms').select('*');
    assert.equal(data.length, 0);
  });
} finally {
  console.log(`\n${passed} passed, ${failures.length} failed`);
  await Promise.all([...P, outsider].map((p) => p.close().catch(() => {})));
  process.exit(failures.length ? 1 : 0);
}
