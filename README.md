# من الأكثر احتمالاً؟ — Who's Most Likely To?

لعبة جماعية للأصدقاء في الوقت الحقيقي، من 3 إلى 20 لاعباً، بالعربية (من اليمين لليسار) والإنجليزية.
A real-time multiplayer party game for 3–20 friends, in Arabic (RTL) and English.

Everyone sees the same funny question ("Who's most likely to get lost in their own city?"), votes for one friend, and the results show who got the most votes, with animated counts, percentages and ties.

**Play:** https://awadhk.github.io/most-likely/

---

## التشغيل بسرعة (بالعربي)

1. **مشروع Supabase مجاني** من [supabase.com](https://supabase.com) (أو استخدم مشروعك الحالي: كل جداول اللعبة تبدأ بـ `ml_` فلا تتعارض مع ألعاب أخرى).
2. من **Authentication → Sign In / Providers** فعّل **Allow anonymous sign-ins** واضغط **Save** (اللاعبون يدخلون كضيوف بدون إيميل).
3. من **SQL Editor** شغّل ملفات مجلد `supabase/migrations` **بالترتيب**: `…001_ml_schema.sql` ثم `…002_ml_game_functions.sql` ثم `…003_ml_seed_questions.sql`.
4. انسخ `.env.example` إلى `.env` وضع فيه **Project URL** و **publishable / anon key**.
5. شغّل:
   ```bash
   npm install
   npm run dev
   ```
   أنشئ غرفة وشارك الرمز المكوّن من 6 أحرف أو رابط الدعوة.

للنشر: `npm run build` ثم ارفع مجلد `dist` على أي استضافة ملفات ثابتة (GitHub Pages أو Netlify أو Vercel أو Cloudflare Pages).

---

## Setup (English)

### 1. Supabase (free tier is enough)

1. Create a project at [supabase.com](https://supabase.com), or reuse one: every table and function of this game is prefixed `ml_` (private data lives in the `ml_private` schema), so it can share a project with other games.
2. **Authentication → Sign In / Providers → Allow anonymous sign-ins: ON → Save.** Players join as guests; the session stays in the browser, which is also how reconnecting works.
3. Run the migrations **in order**:
   - **SQL Editor:** paste and run each file in `supabase/migrations/` (`001_ml_schema`, `002_ml_game_functions`, `003_ml_seed_questions`), or
   - **CLI:** `npx supabase login`, `npx supabase link --project-ref <your-ref>`, `npx supabase db push`.
4. Realtime: migration 001 adds `ml_rooms`, `ml_players`, `ml_chat` and `ml_reactions` to the `supabase_realtime` publication (check under **Database → Publications**).
5. Optional: **Authentication → Rate Limits →** raise "anonymous sign-ins per hour per IP" (default 30) if big groups often play from one Wi-Fi.

### 2. App

```bash
cp .env.example .env      # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm install
npm run dev               # http://localhost:5173
```

### 3. Deploy

`npm run build` gives static files in `dist/`. The build uses relative paths and hash links (`#/r/ABC234`), so it works on any static host and in any sub-folder with no rewrite rules.

**GitHub Pages** (how the link above is hosted): build, then push the contents of `dist/` plus an empty `.nojekyll` file to a `gh-pages` branch, and pick that branch under **Settings → Pages**. Put the two `VITE_` values in `.env.production` before building (they are public: the URL and the publishable key; never put a secret or service-role key there).

**Netlify / Vercel / Cloudflare Pages:** build command `npm run build`, output folder `dist`, and add the two `VITE_` variables in the host's settings.

### Local Supabase (Docker)

```bash
npx supabase start        # uses supabase/config.jsonc (anonymous sign-ins on) and applies the migrations
```
Put the printed API URL and publishable key in `.env.local`.

---

## How the game works

| Phase | What happens | Time |
|---|---|---|
| Lobby | Room code, invite link, share button, players, settings, chat, player questions. Host can remove players, hand over the crown and start. | – |
| Question | Everyone sees the same random question. | 10 s (host can skip) |
| Voting | Tap the friend who fits best. No voting for yourself, one vote each, nobody sees votes until voting ends. Everyone sees *who has voted* (never for whom). Ends early when everyone voted. | 15 / 30 / 60 s |
| Results | Drumroll, the most voted player (all tied players on a tie), animated vote counters, percentages, total votes. Public voting also shows who voted for whom. Competitive: points + leaderboard. Emoji reactions. | 14–18 s (host can skip) |
| Next round / Final | Next random question until the chosen number of rounds (or forever in unlimited mode, until the host ends it). Final screen: podium (competitive), "crowned the most", every round's verdict. Rematch or back to lobby. | – |

**Settings (host only):** casual or competitive · rounds 5 / 10 / 15 / unlimited · voting time 15 / 30 / 60 s · anonymous or public voting · random (all) or chosen categories · adult humor on/off (cheekier, never explicit) · player questions on/off · max players 3–20.

**Competitive scoring:** +1 if you voted for the most voted player (any of them on a tie). You can also predict "it'll be a tie": +2 more if there is a tie, but 0 points that round if there isn't.

**Questions:** 370 in Arabic and English (340 for everyone + 30 adult-humor), in 10 categories: funny situations, friendship, personality, daily life, school & university, gaming, food, travel, unexpected situations, hypothetical scenarios. Players can add their own when the host allows it; those get mixed into the game.

**Extras:** room chat, floating emoji reactions, Web Audio sound effects with a mute button, full-screen button and installable web app, player stats (games, rounds, times most voted, votes received/cast, correct guesses, wins, points), game history with every round's winner, rematch, share code/link, host controls (skip, end game, remove, make host).

## Architecture

```
React + TypeScript + Tailwind (Vite)
        │  supabase.rpc('ml_…')        ← every action goes through a server function
        │  Realtime postgres_changes   ← ml_rooms / ml_players / ml_chat / ml_reactions (RLS applies)
        │  Realtime presence           ← who is online
        ▼
Supabase (Postgres + anonymous Auth + Realtime)
  public.ml_*      rooms, players, chat, reactions, games, game players, profiles   (read-only via RLS, members only)
  ml_private.*     questions, rounds, votes, player questions, presence             (not exposed at all)
```

- **Server-validated votes.** Tables give users no insert/update/delete rights. All writes are `security definer` functions with an empty `search_path` (`ml_create_room`, `ml_join_room`, `ml_start_game`, `ml_cast_vote`, `ml_advance_phase`, `ml_kick_player`, …) that check the caller, the room phase and the rules.
- **Secret votes.** Votes live in `ml_private.round_players`. During voting the only public fact is the `voted` flag. `ml_get_results` returns nothing until the round is scored; with anonymous voting it never returns who voted for whom.
- **No duplicate or self votes:** checked in the database (`… where vote_target is null`, target must be another player in the round), so even parallel requests count once.
- **Members only:** RLS lets only room members read a room, its players, chat and reactions (also over Realtime). Kicked players lose access at once.
- **Host only:** settings, start, skip, end, remove, hand over. If the host leaves or is offline 60 s+, the room passes to another player.
- **Timers without a server process:** the phase end time is stored in the room; when a client's timer hits zero it calls `ml_advance_phase(room, phase, round)`. The server checks its own clock and the expected phase under a row lock, so 20 clients calling at once move the game exactly once.
- **Reconnects:** the anonymous session is kept in localStorage; reopening the page or the invite link rejoins the same seat with the same score. A slow poll backs up Realtime in case an event is missed.
- **Joining or leaving mid-game:** newcomers watch the current round and play from the next one; a game ends by itself if fewer than 3 players remain; a player who leaves no longer holds up the vote.

### Project layout

```
src/
  lib/          supabase client, typed API, i18n (ar/en), sounds, avatars, game helpers
  hooks/        useRoom (realtime sync, polling, heartbeat, auto-advance, reactions)
  screens/      Home, Room
  phases/       Lobby, Question, Voting, Results, Final
  components/   UI kit, Avatar, PlayerCard, QuestionCard, Timer, Chat, Reactions, SettingsPanel, SuggestBox, StatsModal, Confetti
supabase/
  migrations/   001 schema + RLS, 002 game functions, 003 questions (generated)
  questions/    questions.json — [category, adult, english ending, arabic ending]
scripts/        gen-seed.mjs, db-test.mjs, sync-test.mjs
e2e/            play.mjs (4 browsers play through the UI)
tests/          unit tests (vitest)
```

### Editing questions

Edit `supabase/questions/questions.json`. Each row is `[category, adult 0|1, "english ending", "arabic ending"]`; the app adds "Who's most likely to …?" / "من الأكثر احتمالاً أن …؟". Then run `npm run gen:seed` and run the regenerated `…003_ml_seed_questions.sql` again.

## Tests

| Command | What it checks |
|---|---|
| `npm test` | Unit tests: room codes, timers with server clock offset, ranking, percentages that add up to 100, question text in both languages, translations complete, question bank (300+, 10 categories, no repeats). |
| `npm run test:db` | Loads the real migrations into a throwaway local Postgres (`DATABASE_URL` to a superuser) and plays games as different users: RLS, private tables, host-only actions, self/duplicate/parallel votes, secret votes, tie scoring and tie predictions, public vs anonymous results, mid-game joiners, leaving, kicking, reconnecting, host handover, unlimited rounds without repeats, adult filter, player questions, a 20-player room, history and stats. With `WD_MIGRATIONS=<other game>/supabase/migrations` it loads another game first to prove both live in one database. |
| `npm run test:sync` | Against a running Supabase (`SUPABASE_URL`, `SUPABASE_ANON_KEY`): 6 anonymous players with their own Realtime connections play through; checks event delivery, presence, chat and reactions, the real 10 s timer with 6 parallel advance calls, parallel double votes, reconnect, kick, and that an outsider receives nothing. |
| `npm run test:e2e` | Needs Playwright and the dev server: 4 browsers (Arabic + English, phones + desktop) play through the UI. |

## Free tier notes

- Supabase free projects pause after a week with no activity; open the dashboard to resume.
- Realtime's free quota (200 concurrent connections) fits several full rooms at once.
- Rooms untouched for 7 days are cleaned up automatically when a new room is created; game history stays.
