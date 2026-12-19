// Server-side game tests. Loads the real migrations into a throwaway local
// Postgres (with a small Supabase stand-in for auth.uid() and the roles), then
// plays games through the same RPCs the app calls, as different users.
// If WD_MIGRATIONS points at another game's migrations folder, those are
// loaded first, to prove the two games live side by side in one project.
//
// run: DATABASE_URL=postgres://postgres@localhost:54339/postgres npm run test:db
import pg from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const adminUrl = process.env.DATABASE_URL ?? 'postgres://postgres@localhost:54339/postgres';
const DB = 'ml_test_' + Date.now();

const admin0 = new pg.Client({ connectionString: adminUrl });
await admin0.connect();
await admin0.query(`create database ${DB}`);
const dbUrl = adminUrl.replace(/\/[^/]*$/, '/' + DB);
const admin = new pg.Client({ connectionString: dbUrl });
await admin.connect();
const pool = new pg.Pool({ connectionString: dbUrl, max: 25 });

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✓', name); }
  catch (e) { failures.push(name); console.log('  ✗', name, '\n     ', e.message); }
}

// run SQL as a signed-in Supabase user (role authenticated + JWT sub)
async function as(user, sql, params = []) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query('set local role authenticated');
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(user ? { sub: user } : {})]);
    const r = await c.query(sql, params);
    await c.query('commit');
    return r.rows;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally { c.release(); }
}
const rpc = async (user, fn, args = []) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(', ');
  const rows = await as(user, `select public.${fn}(${ph}) as v`, args);
  return rows[0].v;
};
async function expectErr(p, code) {
  try { await p; } catch (e) { assert.match(e.message, new RegExp(code)); return; }
  throw new Error(`expected error ${code}`);
}
const q = async (sql, params) => (await admin.query(sql, params)).rows;
const expire = (room) => q(`update public.ml_rooms set phase_ends_at = now() - interval '2 seconds',
                                   phase_started_at = now() - interval '60 seconds' where id = $1`, [room]);
const roomRow = async (room) => (await q('select * from public.ml_rooms where id = $1', [room]))[0];
const S = (o) => JSON.stringify(o);
const AV = '🦊|3';

// moves a room from 'question' into 'voting'
async function toVoting(room, user) {
  const r = await roomRow(room);
  assert.equal(r.phase, 'question');
  await expire(room);
  assert.equal(await rpc(user, 'ml_advance_phase', [room, 'question', r.round_no]), true);
  assert.equal((await roomRow(room)).phase, 'voting');
}

try {
  console.log('loading migrations');
  await admin.query(readFileSync(join(root, 'tests/db/supabase-stub.sql'), 'utf8'));
  const other = process.env.WD_MIGRATIONS;
  if (other) {
    for (const f of readdirSync(other).sort()) await admin.query(readFileSync(join(other, f), 'utf8'));
    console.log('  (other game loaded first:', readdirSync(other).length, 'files)');
  }
  for (const f of readdirSync(join(root, 'supabase/migrations')).sort()) {
    await admin.query(readFileSync(join(root, 'supabase/migrations', f), 'utf8'));
  }
  // migrations must be safe to run twice
  for (const f of readdirSync(join(root, 'supabase/migrations')).sort()) {
    await admin.query(readFileSync(join(root, 'supabase/migrations', f), 'utf8'));
  }

  const U = Array.from({ length: 24 }, () => randomUUID());
  for (const u of U) await q('insert into auth.users(id) values ($1)', [u]);
  const [u1, u2, u3, u4, u5, u6, u7, u8] = U;
  let room, code;

  console.log('\nquestions');
  await test('question bank has 300+ questions in all 10 categories, both languages', async () => {
    const [{ n }] = await q('select count(*)::int n from ml_private.questions where not adult');
    assert.ok(n >= 300, `only ${n}`);
    const cats = await q('select category, count(*)::int n from ml_private.questions group by 1');
    assert.equal(cats.length, 10);
    for (const c of cats) assert.ok(c.n >= 30, `${c.category} has ${c.n}`);
    const [{ e }] = await q(`select count(*)::int e from ml_private.questions where btrim(en) = '' or btrim(ar) = '' or ar !~ '[ء-ي]'`);
    assert.equal(e, 0);
  });

  console.log('\nrooms and lobby');
  await test('signed-out caller is refused', () => expectErr(rpc(null, 'ml_create_room', ['A', AV, '{}']), 'NOT_AUTHENTICATED'));
  await test('anon role cannot call the API at all', async () => {
    const c = await pool.connect();
    try {
      await c.query('begin'); await c.query('set local role anon');
      await assert.rejects(c.query(`select public.ml_create_room('x', '🦊|1', '{}')`), /permission denied/);
    } finally { await c.query('rollback'); c.release(); }
  });
  await test('host creates a room with a 6-character code', async () => {
    const r = await rpc(u1, 'ml_create_room', ['Awad', AV, S({ mode: 'competitive', rounds: 5, vote_time: 15 })]);
    room = r.room_id; code = r.code;
    assert.match(code, /^[A-Z2-9]{6}$/);
    const rr = await roomRow(room);
    assert.equal(rr.settings.mode, 'competitive');
    assert.equal(rr.settings.rounds, 5);
    assert.equal(rr.settings.vote_time, 15);
  });
  await test('bad names and avatars are refused', async () => {
    await expectErr(rpc(u2, 'ml_join_room', [code, '   ', AV]), 'INVALID_NAME');
    await expectErr(rpc(u2, 'ml_join_room', [code, 'x'.repeat(21), AV]), 'INVALID_NAME');
    await expectErr(rpc(u2, 'ml_join_room', [code, 'Ok', 'nope']), 'INVALID_AVATAR');
  });
  await test('wrong code is refused, lower case code works', async () => {
    await expectErr(rpc(u2, 'ml_join_room', ['ZZZZZZ', 'Sara', AV]), 'ROOM_NOT_FOUND');
    const r = await rpc(u2, 'ml_join_room', [code.toLowerCase(), 'سارة', AV]);
    assert.equal(r.room_id, room);
  });
  await test('two players are not enough to start', () => expectErr(rpc(u1, 'ml_start_game', [room]), 'NOT_ENOUGH_PLAYERS'));
  await test('more players join', async () => {
    await rpc(u3, 'ml_join_room', [code, 'Omar', AV]);
    await rpc(u4, 'ml_join_room', [code, 'Lina', AV]);
    const st = await rpc(u4, 'ml_get_room_state', [room]);
    assert.equal(st.players.length, 4);
    assert.equal(st.room.owner_id, u1);
  });
  await test('outsiders see nothing (RLS) and cannot call room functions', async () => {
    assert.equal((await as(u8, 'select * from public.ml_rooms')).length, 0);
    assert.equal((await as(u8, 'select * from public.ml_players')).length, 0);
    assert.equal((await as(u2, 'select * from public.ml_rooms')).length, 1);
    await expectErr(rpc(u8, 'ml_get_room_state', [room]), 'NOT_IN_ROOM');
    await expectErr(rpc(u8, 'ml_send_chat', [room, 'hi']), 'NOT_IN_ROOM');
  });
  await test('private tables and direct writes are blocked', async () => {
    await assert.rejects(as(u1, 'select * from ml_private.questions'), /permission denied/);
    await assert.rejects(as(u1, 'select * from ml_private.round_players'), /permission denied/);
    await assert.rejects(as(u1, `update public.ml_players set score = 99`), /permission denied/);
    await assert.rejects(as(u1, `insert into public.ml_chat(room_id,user_id,name,avatar,body) values ($1,$2,'a','a','x')`, [room, u1]), /permission denied/);
    await assert.rejects(as(u1, `select ml_private.start_round($1)`, [room]), /permission denied/);
  });
  await test('only the host changes settings, and values are cleaned', async () => {
    await expectErr(rpc(u2, 'ml_update_settings', [room, S({ rounds: 15 })]), 'NOT_OWNER');
    const s = await rpc(u1, 'ml_update_settings', [room, S({ mode: 'hack', rounds: 7, vote_time: 99, max_players: 50, anonymous: false, adult: 'yes', categories: ['food', 'bogus'] })]);
    assert.equal(s.mode, 'casual');
    assert.equal(s.rounds, 10);
    assert.equal(s.vote_time, 30);
    assert.equal(s.max_players, 20);
    assert.equal(s.anonymous, false);
    assert.equal(s.adult, false);
    assert.deepEqual(s.categories, ['food']);
    const s2 = await rpc(u1, 'ml_update_settings', [room, S({ mode: 'competitive', rounds: 0, vote_time: 60, max_players: 2 })]);
    assert.equal(s2.rounds, 0);
    assert.equal(s2.max_players, 4); // never below the players already in the room
    assert.equal(s2.categories.length, 10);
  });
  await test('only the host can start or kick', async () => {
    await expectErr(rpc(u2, 'ml_start_game', [room]), 'NOT_OWNER');
    await expectErr(rpc(u2, 'ml_kick_player', [room, u3]), 'NOT_OWNER');
  });
  await test('room full is refused', async () => {
    await expectErr(rpc(u5, 'ml_join_room', [code, 'Late', AV]), 'ROOM_FULL');
    await rpc(u1, 'ml_update_settings', [room, S({ mode: 'competitive', rounds: 5, vote_time: 30, anonymous: true, categories: ['food', 'gaming'] })]);
    // shortcut for the test: a 3-round game (the app offers 5, 10, 15 or unlimited)
    await q(`update public.ml_rooms set settings = jsonb_set(settings, '{rounds}', '3') where id = $1`, [room]);
  });
  await test('chat: members send, rate limit, length check', async () => {
    await rpc(u2, 'ml_send_chat', [room, 'يلا نبدأ']);
    await expectErr(rpc(u2, 'ml_send_chat', [room, 'again']), 'RATE_LIMIT');
    await expectErr(rpc(u3, 'ml_send_chat', [room, '   ']), 'INVALID_MESSAGE');
    const rows = await as(u3, 'select body from public.ml_chat where room_id = $1', [room]);
    assert.equal(rows.length, 1);
    assert.equal((await as(u8, 'select body from public.ml_chat')).length, 0);
  });
  await test('emoji reactions: allowed set only, rate limited, outsiders blocked', async () => {
    await rpc(u3, 'ml_react', [room, '😂']);
    await expectErr(rpc(u3, 'ml_react', [room, '🔥']), 'RATE_LIMIT');
    await expectErr(rpc(u4, 'ml_react', [room, 'lol']), 'INVALID_MESSAGE');
    await expectErr(rpc(u8, 'ml_react', [room, '😂']), 'NOT_IN_ROOM');
    assert.equal((await as(u4, 'select * from public.ml_reactions where room_id = $1', [room])).length, 1);
  });
  await test('custom questions: suggest, own list, host sees all, delete', async () => {
    await rpc(u2, 'ml_suggest_question', [room, 'eat the last slice of pizza?']);
    await rpc(u3, 'ml_suggest_question', [room, 'ينسى عيد ميلاد أمه']);
    await expectErr(rpc(u3, 'ml_suggest_question', [room, 'no']), 'INVALID_QUESTION');
    const mine = await rpc(u2, 'ml_list_suggestions', [room]);
    assert.equal(mine.waiting, 2);
    assert.equal(mine.items.length, 1);
    assert.equal(mine.items[0].body, 'eat the last slice of pizza'); // trailing "?" trimmed
    const host = await rpc(u1, 'ml_list_suggestions', [room]);
    assert.equal(host.items.length, 2);
    const omar = host.items.find((i) => i.author === 'Omar');
    await expectErr(rpc(u2, 'ml_delete_suggestion', [room, omar.id]), 'NOT_FOUND');
    await rpc(u1, 'ml_suggest_question', [room, 'temp question']);
    const tmp = (await rpc(u1, 'ml_list_suggestions', [room])).items.find((i) => i.body === 'temp question');
    await rpc(u1, 'ml_delete_suggestion', [room, tmp.id]);
    assert.equal((await rpc(u1, 'ml_list_suggestions', [room])).waiting, 2);
  });

  console.log('\na competitive game');
  let round;
  await test('host starts: everyone gets the same question for 10 seconds', async () => {
    await rpc(u1, 'ml_start_game', [room]);
    const r = await roomRow(room);
    assert.equal(r.phase, 'question');
    assert.equal(r.round_no, 1);
    const secs = (new Date(r.phase_ends_at) - new Date(r.phase_started_at)) / 1000;
    assert.ok(Math.abs(secs - 10) < 0.5);
    const a = await rpc(u1, 'ml_get_round', [room]);
    const b = await rpc(u4, 'ml_get_round', [room]);
    assert.deepEqual(a.question, b.question);
    assert.ok(a.question.ar && a.question.en);
    assert.equal(a.candidates.length, 4);
    round = a;
  });
  await test('settings are locked during the game', () => expectErr(rpc(u1, 'ml_update_settings', [room, '{}']), 'GAME_IN_PROGRESS'));
  await test('no voting before the voting phase; early advance does nothing', async () => {
    await expectErr(rpc(u2, 'ml_cast_vote', [room, u3, false]), 'WRONG_PHASE');
    assert.equal(await rpc(u2, 'ml_advance_phase', [room, 'question', 1]), false);
  });
  await test('20 parallel advance calls move the game exactly once', async () => {
    await expire(room);
    const res = await Promise.all(Array.from({ length: 20 }, (_, i) => rpc([u1, u2, u3, u4][i % 4], 'ml_advance_phase', [room, 'question', 1])));
    assert.equal(res.filter(Boolean).length, 1);
    const r = await roomRow(room);
    assert.equal(r.phase, 'voting');
    const secs = (new Date(r.phase_ends_at) - new Date(r.phase_started_at)) / 1000;
    assert.ok(Math.abs(secs - 30) < 0.5);
  });
  await test('cannot vote for yourself or for someone outside the round', async () => {
    await expectErr(rpc(u2, 'ml_cast_vote', [room, u2, false]), 'INVALID_VOTE');
    await expectErr(rpc(u2, 'ml_cast_vote', [room, u8, false]), 'INVALID_VOTE');
    await expectErr(rpc(u2, 'ml_cast_vote', [room, null, false]), 'INVALID_VOTE');
  });
  await test('a vote counts once, even when sent 5 times in parallel', async () => {
    const res = await Promise.allSettled(Array.from({ length: 5 }, () => rpc(u2, 'ml_cast_vote', [room, u3, false])));
    assert.equal(res.filter((r) => r.status === 'fulfilled').length, 1);
    assert.ok(res.filter((r) => r.status === 'rejected').every((r) => /ALREADY_VOTED/.test(r.reason.message)));
  });
  await test('others see THAT someone voted, never for whom', async () => {
    const st = await rpc(u4, 'ml_get_room_state', [room]);
    assert.equal(st.players.find((p) => p.user_id === u2).voted, true);
    assert.equal(st.players.find((p) => p.user_id === u3).voted, false);
    assert.equal(await rpc(u4, 'ml_get_results', [room]), null);
    const mine = await rpc(u2, 'ml_get_round', [room]);
    assert.equal(mine.my_vote, u3);
    const theirs = await rpc(u4, 'ml_get_round', [room]);
    assert.equal(theirs.my_vote, null);
    assert.ok(!JSON.stringify(await rpc(u4, 'ml_get_room_state', [room])).includes('vote_target'));
  });
  await test('the last vote ends voting at once and scores the round', async () => {
    // u2->u3, u1->u3, u4->u1 (predicts tie, wrong), u3->u1  => u3: 2 votes, u1: 2 votes => TIE
    await rpc(u1, 'ml_cast_vote', [room, u3, false]);
    await rpc(u4, 'ml_cast_vote', [room, u1, true]);
    assert.equal((await roomRow(room)).phase, 'voting');
    await rpc(u3, 'ml_cast_vote', [room, u1, false]);
    assert.equal((await roomRow(room)).phase, 'results');
    const res = await rpc(u2, 'ml_get_results', [room]);
    assert.equal(res.tie, true);
    assert.equal(res.total_votes, 4);
    assert.equal(res.public, false);
    const by = Object.fromEntries(res.tally.map((t) => [t.user_id, t]));
    assert.equal(by[u3].votes, 2); assert.equal(by[u1].votes, 2); assert.equal(by[u2].votes, 0);
    assert.ok(by[u3].is_top && by[u1].is_top && !by[u2].is_top);
    // tie: everyone voted for a top player (+1), u4 also predicted the tie (+2)
    assert.equal(by[u2].points, 1); assert.equal(by[u1].points, 1); assert.equal(by[u3].points, 1);
    assert.equal(by[u4].points, 3);
    assert.equal(by[u4].voters, null); // anonymous voting hides who voted for whom
    const st = await rpc(u1, 'ml_get_room_state', [room]);
    assert.equal(st.players.find((p) => p.user_id === u4).score, 3);
  });
  await test('stats are updated after the round', async () => {
    const s = await rpc(u3, 'ml_get_my_stats');
    assert.equal(s.rounds_played, 1); assert.equal(s.times_top, 1); assert.equal(s.votes_received, 2);
    assert.equal(s.votes_cast, 1); assert.equal(s.correct_guesses, 1); assert.equal(s.total_points, 1);
  });
  await test('host can skip results; the next question is a new one', async () => {
    await expectErr(rpc(u2, 'ml_skip_phase', [room, 'results', 1]), 'NOT_OWNER');
    assert.equal(await rpc(u1, 'ml_skip_phase', [room, 'results', 1]), true);
    const r = await roomRow(room);
    assert.equal(r.phase, 'question'); assert.equal(r.round_no, 2);
    const nr = await rpc(u1, 'ml_get_round', [room]);
    assert.notDeepEqual(nr.question, round.question);
    assert.equal(nr.my_vote, null);
    const st = await rpc(u1, 'ml_get_room_state', [room]);
    assert.ok(st.players.every((p) => !p.voted));
  });
  await test('a player joining mid-game watches this round and plays the next', async () => {
    await rpc(u1, 'ml_update_settings', [room, '{}']).catch(() => {});
    await q(`update public.ml_rooms set settings = jsonb_set(settings, '{max_players}', '6') where id = $1`, [room]);
    await rpc(u5, 'ml_join_room', [code, 'Newbie', AV]);
    const me = await rpc(u5, 'ml_get_round', [room]);
    assert.equal(me.participating, false);
    assert.ok(!me.candidates.includes(u5));
    await toVoting(room, u5);
    await expectErr(rpc(u5, 'ml_cast_vote', [room, u1, false]), 'NOT_IN_ROUND');
    await expectErr(rpc(u1, 'ml_cast_vote', [room, u5, false]), 'INVALID_VOTE');
  });
  await test('no tie: +1 for the right guess, a wrong tie prediction scores 0', async () => {
    // u1,u2,u4 -> u3 ; u3 -> u1 (predicts tie)
    await rpc(u1, 'ml_cast_vote', [room, u3, false]);
    await rpc(u2, 'ml_cast_vote', [room, u3, false]);
    await rpc(u3, 'ml_cast_vote', [room, u1, true]);
    await rpc(u4, 'ml_cast_vote', [room, u3, false]);
    const res = await rpc(u1, 'ml_get_results', [room]);
    assert.equal(res.tie, false);
    const by = Object.fromEntries(res.tally.map((t) => [t.user_id, t]));
    assert.equal(by[u3].votes, 3); assert.ok(by[u3].is_top && !by[u1].is_top);
    assert.equal(by[u1].points, 1); assert.equal(by[u2].points, 1); assert.equal(by[u4].points, 1);
    assert.equal(by[u3].points, 0);
  });
  await test('round 3 includes the newcomer; when time runs out, missing votes just do not count', async () => {
    await expire(room);
    assert.equal(await rpc(u2, 'ml_advance_phase', [room, 'results', 2]), true);
    const r = await rpc(u5, 'ml_get_round', [room]);
    assert.equal(r.participating, true);
    await toVoting(room, u5);
    await rpc(u5, 'ml_cast_vote', [room, u2, false]);
    await expire(room);
    assert.equal(await rpc(u1, 'ml_advance_phase', [room, 'voting', 3]), true);
    const res = await rpc(u1, 'ml_get_results', [room]);
    assert.equal(res.total_votes, 1);
    assert.equal(res.voters, 1);
  });
  await test('after the last round the game ends and history is saved', async () => {
    await expire(room);
    await rpc(u3, 'ml_advance_phase', [room, 'results', 3]);
    const r = await roomRow(room);
    assert.equal(r.phase, 'final');
    const h = await rpc(u4, 'ml_get_my_history');
    assert.equal(h.length, 1);
    assert.equal(h[0].rounds_played, 3);
    assert.equal(h[0].rounds.length, 3);
    assert.equal(h[0].my_score, 4);
    assert.equal(h[0].won, true);
    assert.equal(h[0].my_rank, 1);
    assert.equal(h[0].scoreboard.length, 5);
    assert.ok(h[0].rounds[0].q.ar && h[0].rounds[0].top.length === 2);
    const s4 = await rpc(u4, 'ml_get_my_stats');
    assert.equal(s4.games_played, 1); assert.equal(s4.wins, 1);
    assert.equal((await rpc(u8, 'ml_get_my_history')).length, 0);
    assert.equal((await as(u8, 'select * from public.ml_games')).length, 0);
  });
  await test('final screen still shows the last round results', async () => {
    const res = await rpc(u2, 'ml_get_results', [room]);
    assert.equal(res.round_no, 3);
  });
  await test('rematch resets scores and starts round 1', async () => {
    await rpc(u1, 'ml_start_game', [room]);
    const st = await rpc(u1, 'ml_get_room_state', [room]);
    assert.equal(st.room.round_no, 1);
    assert.ok(st.players.every((p) => p.score === 0));
    assert.equal(st.players.filter((p) => p.in_round).length, 5);
  });

  console.log('\nleaving, kicking, reconnecting');
  await test('a player who leaves during voting no longer holds up the round', async () => {
    await toVoting(room, u1);
    for (const [a, b] of [[u1, u2], [u2, u1], [u3, u1], [u4, u1]]) await rpc(a, 'ml_cast_vote', [room, b, false]);
    assert.equal((await roomRow(room)).phase, 'voting');
    await rpc(u5, 'ml_leave_room', [room]);
    assert.equal((await roomRow(room)).phase, 'results');
  });
  await test('reconnecting keeps the same seat and score', async () => {
    const before = (await rpc(u2, 'ml_get_room_state', [room])).players.find((p) => p.user_id === u2).score;
    await rpc(u2, 'ml_join_room', [code, 'سارة', AV]);
    const st = await rpc(u2, 'ml_get_room_state', [room]);
    assert.equal(st.players.filter((p) => p.user_id === u2).length, 1);
    assert.equal(st.players.find((p) => p.user_id === u2).score, before);
    await rpc(u5, 'ml_join_room', [code, 'Newbie', AV]); // came back after leaving
    assert.equal((await rpc(u5, 'ml_get_room_state', [room])).players.length, 5);
  });
  await test('kicked players are out for good', async () => {
    await rpc(u1, 'ml_kick_player', [room, u5]);
    await expectErr(rpc(u5, 'ml_get_room_state', [room]), 'KICKED');
    await expectErr(rpc(u5, 'ml_join_room', [code, 'Again', AV]), 'KICKED');
    assert.equal((await as(u5, 'select * from public.ml_rooms')).length, 0);
    await expectErr(rpc(u1, 'ml_kick_player', [room, u1]), 'CANNOT_KICK_SELF');
  });
  await test('host can hand the crown to another player', async () => {
    await rpc(u1, 'ml_transfer_host', [room, u2]);
    assert.equal((await roomRow(room)).owner_id, u2);
    await expectErr(rpc(u1, 'ml_skip_phase', [room, 'results', 1]), 'NOT_OWNER');
    await rpc(u2, 'ml_transfer_host', [room, u1]);
  });
  await test('when the host leaves, the room passes to someone else', async () => {
    await rpc(u1, 'ml_leave_room', [room]);
    const r = await roomRow(room);
    assert.notEqual(r.owner_id, u1);
    assert.ok([u2, u3, u4].includes(r.owner_id));
  });
  await test('dropping below 3 players ends the game', async () => {
    await rpc(u4, 'ml_leave_room', [room]);
    assert.equal((await roomRow(room)).phase, 'final');
  });
  await test('host who disappears for 60s+ loses the crown on the next heartbeat', async () => {
    const r = await roomRow(room);
    const other = [u2, u3].find((x) => x !== r.owner_id);
    await q(`update ml_private.room_presence set last_seen = now() - interval '2 minutes' where room_id = $1 and user_id = $2`, [room, r.owner_id]);
    await rpc(other, 'ml_heartbeat', [room]);
    assert.equal((await roomRow(room)).owner_id, other);
  });

  console.log('\ncasual game, public votes, settings');
  let room2, code2;
  await test('casual + public votes: no points, everyone sees who voted for whom', async () => {
    const r = await rpc(u6, 'ml_create_room', ['Host', AV, S({ mode: 'casual', anonymous: false, rounds: 5, categories: ['travel'], custom: false })]);
    room2 = r.room_id; code2 = r.code;
    for (const [u, n] of [[u7, 'B'], [u8, 'C']]) await rpc(u, 'ml_join_room', [code2, n, AV]);
    await rpc(u6, 'ml_start_game', [room2]);
    const rd = await rpc(u7, 'ml_get_round', [room2]);
    assert.equal(rd.category, 'travel');
    await rpc(u6, 'ml_skip_phase', [room2, 'question', 1]);
    await rpc(u6, 'ml_cast_vote', [room2, u7, true]);
    await rpc(u7, 'ml_cast_vote', [room2, u6, false]);
    await rpc(u8, 'ml_cast_vote', [room2, u7, false]);
    const res = await rpc(u8, 'ml_get_results', [room2]);
    const by = Object.fromEntries(res.tally.map((t) => [t.user_id, t]));
    assert.equal(res.public, true);
    assert.deepEqual(by[u7].voters.sort(), [u6, u8].sort());
    assert.ok(res.tally.every((t) => t.points === 0 && !t.predict_tie));
  });
  await test('custom questions can be switched off', () => expectErr(rpc(u7, 'ml_suggest_question', [room2, 'something fun']), 'CUSTOM_OFF'));
  await test('host ends an unlimited game whenever they want', async () => {
    await rpc(u6, 'ml_end_game', [room2]);
    await rpc(u6, 'ml_update_settings', [room2, S({ rounds: 0, adult: false, categories: ['school'] })]);
    await rpc(u6, 'ml_start_game', [room2]);
    for (let i = 1; i <= 12; i++) {
      const r = await roomRow(room2);
      assert.equal(r.round_no, i);
      await rpc(u6, 'ml_skip_phase', [room2, 'question', i]);
      await expire(room2);
      await rpc(u7, 'ml_advance_phase', [room2, 'voting', i]);
      await rpc(u6, 'ml_skip_phase', [room2, 'results', i]);
    }
    assert.equal((await roomRow(room2)).phase, 'question');
    await rpc(u6, 'ml_end_game', [room2]);
    assert.equal((await roomRow(room2)).phase, 'final');
    const used = (await roomRow(room2)).used_questions;
    assert.equal(new Set(used).size, used.length, 'a question was repeated');
    const cats = await q(`select distinct category from ml_private.rounds where room_id = $1 and category is not null and created_at > (select started_at from public.ml_games where room_id = $1 order by started_at desc limit 1)`, [room2]);
    assert.deepEqual(cats.map((c) => c.category), ['school']);
  });
  await test('adult questions only appear when the host turns them on', async () => {
    await rpc(u6, 'ml_back_to_lobby', [room2]);
    const ids = async () => (await q('select question_id from ml_private.rounds where room_id = $1 and question_id is not null', [room2])).map((r) => r.question_id);
    const adultUsed = async () => (await q('select count(*)::int n from ml_private.questions where adult and id = any($1)', [await ids()]))[0].n;
    assert.equal(await adultUsed(), 0);
    // only adult-heavy pool: everything played so far is clean
    await rpc(u6, 'ml_update_settings', [room2, S({ rounds: 0, adult: true, custom: false })]);
    await rpc(u6, 'ml_start_game', [room2]);
    for (let i = 1; i <= 40; i++) {
      await rpc(u6, 'ml_skip_phase', [room2, 'question', i]);
      await expire(room2);
      await rpc(u7, 'ml_advance_phase', [room2, 'voting', i]);
      await rpc(u6, 'ml_skip_phase', [room2, 'results', i]);
    }
    assert.ok(await adultUsed() > 0, 'no adult question in 40 rounds');
    await rpc(u6, 'ml_end_game', [room2]);
  });
  await test('suggested questions get played', async () => {
    await rpc(u6, 'ml_update_settings', [room2, S({ rounds: 0, custom: true })]);
    await rpc(u7, 'ml_suggest_question', [room2, 'سمّى قطته على اسم أكلة']);
    await rpc(u8, 'ml_suggest_question', [room2, 'text their boss by mistake']);
    await rpc(u6, 'ml_start_game', [room2]);
    const seen = [];
    for (let i = 1; i <= 30 && seen.length < 2; i++) {
      const r = await rpc(u8, 'ml_get_round', [room2]);
      if (r.custom) seen.push(r);
      await rpc(u6, 'ml_skip_phase', [room2, 'question', i]);
      await expire(room2);
      await rpc(u7, 'ml_advance_phase', [room2, 'voting', i]);
      await rpc(u6, 'ml_skip_phase', [room2, 'results', i]);
    }
    assert.equal(seen.length, 2);
    assert.ok(seen.some((s) => s.author === 'B'));
    assert.equal((await rpc(u7, 'ml_list_suggestions', [room2])).waiting, 0);
  });

  console.log('\n20 players');
  await test('a 20-player room fills, the 21st is refused, all vote at once', async () => {
    const P = U.slice(0, 20);
    const r = await rpc(P[0], 'ml_create_room', ['P0', AV, S({ max_players: 20 })]);
    for (let i = 1; i < 20; i++) await rpc(P[i], 'ml_join_room', [r.code, 'P' + i, AV]);
    await expectErr(rpc(U[20], 'ml_join_room', [r.code, 'X', AV]), 'ROOM_FULL');
    await rpc(P[0], 'ml_start_game', [r.room_id]);
    await rpc(P[0], 'ml_skip_phase', [r.room_id, 'question', 1]);
    await Promise.all(P.map((u, i) => rpc(u, 'ml_cast_vote', [r.room_id, P[(i + 1) % 20], false])));
    const res = await rpc(P[3], 'ml_get_results', [r.room_id]);
    assert.equal(res.total_votes, 20);
    assert.equal(res.tally.filter((t) => t.is_top).length, 20); // everyone got 1 vote: a 20-way tie
    assert.equal((await roomRow(r.room_id)).phase, 'results');
  });

  if (other) {
    console.log('\nother game in the same database');
    await test("the other game's tables and functions still work", async () => {
      const r = await rpc(u1, 'create_room', ['Awad', AV, '{}']);
      assert.match(r.code, /^[A-Z2-9]{6}$/);
      const [{ n }] = await q('select count(*)::int n from game_private.question_pairs');
      assert.ok(n > 100);
    });
  }
} finally {
  console.log(`\n${passed} passed, ${failures.length} failed`);
  await pool.end();
  await admin.end();
  await admin0.query(`drop database ${DB} with (force)`);
  await admin0.end();
  process.exit(failures.length ? 1 : 0);
}
