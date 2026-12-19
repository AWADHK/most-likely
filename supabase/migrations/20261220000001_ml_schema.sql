-- =============================================================
-- من الأكثر احتمالاً؟ / Who's Most Likely To?  —  tables, RLS, realtime
-- Everything is prefixed ml_ (and the private schema is ml_private) so
-- this game can live in the same Supabase project as other games.
-- =============================================================

-- private schema: never exposed through the API, so votes, rounds and
-- the question bank can't be read by the browser.
create schema if not exists ml_private;
revoke all on schema ml_private from public;
alter default privileges in schema ml_private revoke execute on functions from public;

-- -------------------------------------------------------------
-- public tables (read only, through RLS)
-- -------------------------------------------------------------
create table if not exists public.ml_profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  display_name    text not null default '',
  avatar          text not null default '',
  games_played    int  not null default 0,
  wins            int  not null default 0,
  rounds_played   int  not null default 0,
  times_top       int  not null default 0,  -- was the most voted player
  votes_received  int  not null default 0,
  votes_cast      int  not null default 0,
  correct_guesses int  not null default 0,  -- voted for the most voted player
  total_points    int  not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.ml_rooms (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  owner_id         uuid not null references auth.users(id) on delete cascade,
  phase            text not null default 'lobby'
                   check (phase in ('lobby','question','voting','results','final')),
  round_no         int  not null default 0,
  phase_started_at timestamptz,
  phase_ends_at    timestamptz,
  settings         jsonb not null default '{}'::jsonb,
  game_id          uuid,
  current_round_id uuid,
  used_questions   int[] not null default '{}',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists ml_rooms_owner_idx on public.ml_rooms(owner_id);

create table if not exists public.ml_players (
  room_id     uuid not null references public.ml_rooms(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  avatar      text not null,
  score       int  not null default 0,
  joined_at   timestamptz not null default now(),
  kicked      boolean not null default false,
  has_left    boolean not null default false,
  in_round    boolean not null default false,  -- can vote / be voted in the current round
  played_game boolean not null default false,
  voted       boolean not null default false,  -- only THAT they voted, never for whom
  primary key (room_id, user_id)
);
create index if not exists ml_players_user_idx on public.ml_players(user_id);

create table if not exists public.ml_chat (
  id         bigint generated always as identity primary key,
  room_id    uuid not null references public.ml_rooms(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null,
  avatar     text not null,
  body       text not null check (char_length(body) between 1 and 200),
  created_at timestamptz not null default now()
);
create index if not exists ml_chat_room_idx on public.ml_chat(room_id, created_at desc);
create index if not exists ml_chat_user_idx on public.ml_chat(user_id);

create table if not exists public.ml_reactions (
  id         bigint generated always as identity primary key,
  room_id    uuid not null references public.ml_rooms(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  emoji      text not null,
  created_at timestamptz not null default now()
);
create index if not exists ml_reactions_room_idx on public.ml_reactions(room_id, created_at desc);
create index if not exists ml_reactions_user_idx on public.ml_reactions(user_id);

create table if not exists public.ml_games (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid references public.ml_rooms(id) on delete set null,
  code          text not null,
  mode          text not null,
  started_at    timestamptz not null default now(),
  ended_at      timestamptz,
  rounds_played int not null default 0,
  scoreboard    jsonb not null default '[]'::jsonb,
  rounds        jsonb not null default '[]'::jsonb   -- [{q:{ar,en}, custom, top:[{name,avatar}], votes}]
);
create index if not exists ml_games_room_idx on public.ml_games(room_id);

create table if not exists public.ml_game_players (
  game_id   uuid not null references public.ml_games(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  name      text not null,
  avatar    text not null,
  score     int  not null,
  rank      int  not null,
  won       boolean not null,
  times_top int  not null default 0,
  primary key (game_id, user_id)
);
create index if not exists ml_game_players_user_idx on public.ml_game_players(user_id);

-- -------------------------------------------------------------
-- private tables
-- -------------------------------------------------------------
create table if not exists ml_private.questions (
  id       int primary key,
  category text not null check (category in ('funny','friendship','personality','daily','school',
                                              'gaming','food','travel','unexpected','hypothetical')),
  adult    boolean not null default false,
  en       text not null,
  ar       text not null
);

create table if not exists ml_private.suggestions (
  id          bigint generated always as identity primary key,
  room_id     uuid not null references public.ml_rooms(id) on delete cascade,
  user_id     uuid not null,
  author_name text not null,
  body        text not null,
  used        boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists ml_suggestions_room_idx on ml_private.suggestions(room_id);

create table if not exists ml_private.rounds (
  id           uuid primary key default gen_random_uuid(),
  room_id      uuid not null references public.ml_rooms(id) on delete cascade,
  round_no     int  not null,
  question_id  int,
  custom       boolean not null default false,
  author_name  text,
  q_ar         text not null,
  q_en         text not null,
  category     text,
  scored       boolean not null default false,
  tie          boolean not null default false,
  total_votes  int not null default 0,
  created_at   timestamptz not null default now()
);
create index if not exists ml_rounds_room_idx on ml_private.rounds(room_id);

-- one row per player taking part in a round
create table if not exists ml_private.round_players (
  round_id       uuid not null references ml_private.rounds(id) on delete cascade,
  room_id        uuid not null,
  user_id        uuid not null,
  vote_target    uuid,
  predict_tie    boolean not null default false,
  voted_at       timestamptz,
  votes_received int not null default 0,
  is_top         boolean not null default false,
  correct        boolean not null default false,
  points         int not null default 0,
  primary key (round_id, user_id)
);

create table if not exists ml_private.room_presence (
  room_id   uuid not null references public.ml_rooms(id) on delete cascade,
  user_id   uuid not null,
  last_seen timestamptz not null default now(),
  primary key (room_id, user_id)
);

-- -------------------------------------------------------------
-- RLS
-- -------------------------------------------------------------
alter table public.ml_profiles     enable row level security;
alter table public.ml_rooms        enable row level security;
alter table public.ml_players      enable row level security;
alter table public.ml_chat         enable row level security;
alter table public.ml_reactions    enable row level security;
alter table public.ml_games        enable row level security;
alter table public.ml_game_players enable row level security;
alter table ml_private.questions     enable row level security;
alter table ml_private.suggestions   enable row level security;
alter table ml_private.rounds        enable row level security;
alter table ml_private.round_players enable row level security;
alter table ml_private.room_presence enable row level security;

-- used by the policies (security definer so it can read ml_players)
create or replace function ml_private.is_member(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ml_players
    where room_id = p_room and user_id = (select auth.uid()) and not kicked
  );
$$;
grant usage on schema ml_private to authenticated;
grant execute on function ml_private.is_member(uuid) to authenticated;

drop policy if exists "ml own profile" on public.ml_profiles;
create policy "ml own profile" on public.ml_profiles for select to authenticated using (id = (select auth.uid()));

drop policy if exists "ml members read room" on public.ml_rooms;
create policy "ml members read room" on public.ml_rooms for select to authenticated using (ml_private.is_member(id));

drop policy if exists "ml members read players" on public.ml_players;
create policy "ml members read players" on public.ml_players for select to authenticated using (ml_private.is_member(room_id));

drop policy if exists "ml members read chat" on public.ml_chat;
create policy "ml members read chat" on public.ml_chat for select to authenticated using (ml_private.is_member(room_id));

drop policy if exists "ml members read reactions" on public.ml_reactions;
create policy "ml members read reactions" on public.ml_reactions for select to authenticated using (ml_private.is_member(room_id));

drop policy if exists "ml own game rows" on public.ml_game_players;
create policy "ml own game rows" on public.ml_game_players for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "ml games I played" on public.ml_games;
create policy "ml games I played" on public.ml_games for select to authenticated
  using (exists (select 1 from public.ml_game_players gp where gp.game_id = ml_games.id and gp.user_id = (select auth.uid())));

-- no insert/update/delete for anyone: every write goes through the
-- security definer functions, which check the rules first
revoke insert, update, delete, truncate on public.ml_profiles, public.ml_rooms, public.ml_players, public.ml_chat,
  public.ml_reactions, public.ml_games, public.ml_game_players from anon, authenticated;
revoke all on public.ml_profiles, public.ml_rooms, public.ml_players, public.ml_chat,
  public.ml_reactions, public.ml_games, public.ml_game_players from anon;
grant select on public.ml_profiles, public.ml_rooms, public.ml_players, public.ml_chat,
  public.ml_reactions, public.ml_games, public.ml_game_players to authenticated;
revoke all on all tables in schema ml_private from anon, authenticated;

-- -------------------------------------------------------------
-- realtime (RLS still applies to what each client receives)
-- -------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.ml_rooms;     exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.ml_players;   exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.ml_chat;      exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.ml_reactions; exception when duplicate_object then null; end;
  end if;
end $$;
