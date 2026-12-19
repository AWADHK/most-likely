-- =============================================================
-- من الأكثر احتمالاً؟ / Who's Most Likely To?  —  game logic
-- Every game action is one of the public.ml_* functions below. They
-- run as security definer, check who is calling and the room phase,
-- and are the only way to change anything.
-- All functions use an empty search_path and fully qualified names.
-- =============================================================

-- ---------- small helpers ----------

create or replace function ml_private.uid()
returns uuid language plpgsql stable set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'NOT_AUTHENTICATED'; end if;
  return u;
end $$;

create or replace function ml_private.all_categories()
returns text[] language sql immutable set search_path = '' as $$
  select array['funny','friendship','personality','daily','school','gaming','food','travel','unexpected','hypothetical'];
$$;

-- turns whatever the client sent into valid settings
create or replace function ml_private.clean_settings(p jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  s    jsonb := coalesce(p, '{}'::jsonb);
  cats text[];
  v_rounds int;
  v_time int;
  v_max int;
begin
  if jsonb_typeof(s) <> 'object' then s := '{}'::jsonb; end if;
  if jsonb_typeof(s->'categories') = 'array' then
    select coalesce(array_agg(distinct c order by c), '{}') into cats
      from jsonb_array_elements_text(s->'categories') c
     where c = any(ml_private.all_categories());
  end if;
  if cats is null or cardinality(cats) = 0 then cats := ml_private.all_categories(); end if;

  v_rounds := case when s->>'rounds' in ('0','5','10','15') then (s->>'rounds')::int else 10 end;
  v_time   := case when s->>'vote_time' in ('15','30','60') then (s->>'vote_time')::int else 30 end;
  v_max    := case when coalesce(s->>'max_players', '') ~ '^\d{1,3}$'
                   then least(greatest((s->>'max_players')::int, 3), 20) else 20 end;

  return jsonb_build_object(
    'mode',       case when s->>'mode' = 'competitive' then 'competitive' else 'casual' end,
    'rounds',     v_rounds,                                   -- 0 = unlimited
    'vote_time',  v_time,
    'anonymous',  case when s->>'anonymous' = 'false' then false else true end,
    'adult',      case when s->>'adult' = 'true' then true else false end,
    'custom',     case when s->>'custom' = 'false' then false else true end,
    'max_players', v_max,
    'categories', to_jsonb(cats)
  );
end $$;

create or replace function ml_private.clean_name(p text)
returns text language plpgsql immutable set search_path = '' as $$
declare n text := btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'));
begin
  if char_length(n) < 1 or char_length(n) > 20 then raise exception 'INVALID_NAME'; end if;
  return n;
end $$;

create or replace function ml_private.clean_avatar(p text)
returns text language plpgsql immutable set search_path = '' as $$
begin
  if p is null or char_length(p) < 3 or char_length(p) > 24 or position('|' in p) = 0 then
    raise exception 'INVALID_AVATAR';
  end if;
  return p;
end $$;

create or replace function ml_private.new_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
begin
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.ml_rooms where code = c);
  end loop;
  return c;
end $$;

create or replace function ml_private.upsert_profile(p_user uuid, p_name text, p_avatar text)
returns void language sql volatile set search_path = '' as $$
  insert into public.ml_profiles(id, display_name, avatar) values (p_user, p_name, p_avatar)
  on conflict (id) do update set display_name = excluded.display_name, avatar = excluded.avatar, updated_at = now();
$$;

create or replace function ml_private.assert_member(p_room uuid, p_user uuid)
returns public.ml_players language plpgsql stable set search_path = '' as $$
declare p public.ml_players;
begin
  select * into p from public.ml_players where room_id = p_room and user_id = p_user;
  if not found then raise exception 'NOT_IN_ROOM'; end if;
  if p.kicked then raise exception 'KICKED'; end if;
  return p;
end $$;

create or replace function ml_private.assert_owner(p_room uuid, p_user uuid)
returns public.ml_rooms language plpgsql volatile set search_path = '' as $$
declare r public.ml_rooms;
begin
  select * into r from public.ml_rooms where id = p_room for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  if r.owner_id <> p_user then raise exception 'NOT_OWNER'; end if;
  return r;
end $$;

create or replace function ml_private.active_count(p_room uuid)
returns int language sql stable set search_path = '' as $$
  select count(*)::int from public.ml_players where room_id = p_room and not kicked and not has_left;
$$;

create or replace function ml_private.set_phase(p_room uuid, p_phase text, p_seconds int)
returns void language sql volatile set search_path = '' as $$
  update public.ml_rooms
     set phase = p_phase,
         phase_started_at = now(),
         phase_ends_at = case when p_seconds is null then null else now() + make_interval(secs => p_seconds) end,
         updated_at = now()
   where id = p_room;
$$;

-- ---------- rounds ----------

-- picks the next question: sometimes a player's own suggestion (when the
-- host allows them), otherwise an unused one from the chosen categories.
create or replace function ml_private.start_round(p_room uuid)
returns void language plpgsql volatile set search_path = '' as $$
declare
  r      public.ml_rooms;
  s      jsonb;
  cats   text[];
  v_adult boolean;
  q      ml_private.questions;
  sg     ml_private.suggestions;
  v_round uuid;
  v_custom boolean := false;
begin
  select * into r from public.ml_rooms where id = p_room for update;
  s := r.settings;
  if ml_private.active_count(p_room) < 3 then
    perform ml_private.end_game(p_room);
    return;
  end if;
  select array_agg(c) into cats from jsonb_array_elements_text(s->'categories') c;
  v_adult := coalesce((s->>'adult')::boolean, false);

  if coalesce((s->>'custom')::boolean, true) then
    select * into sg from ml_private.suggestions
     where room_id = p_room and not used order by random() limit 1;
    if found and random() < 0.5 then
      v_custom := true;
      update ml_private.suggestions set used = true where id = sg.id;
    end if;
  end if;

  if not v_custom then
    select * into q from ml_private.questions
     where category = any(cats) and (v_adult or not adult) and not (id = any(r.used_questions))
     order by random() limit 1;
    if not found then
      -- every question in these categories was played: start the pool again
      update public.ml_rooms set used_questions = '{}' where id = p_room;
      select * into q from ml_private.questions
       where category = any(cats) and (v_adult or not adult) order by random() limit 1;
    end if;
    if not found then
      select * into q from ml_private.questions where not adult order by random() limit 1;
    end if;
    if not found then raise exception 'NO_QUESTIONS'; end if;
    update public.ml_rooms set used_questions = array_append(used_questions, q.id) where id = p_room;
    insert into ml_private.rounds(room_id, round_no, question_id, q_ar, q_en, category)
    values (p_room, r.round_no + 1, q.id, q.ar, q.en, q.category)
    returning id into v_round;
  else
    insert into ml_private.rounds(room_id, round_no, custom, author_name, q_ar, q_en)
    values (p_room, r.round_no + 1, true, sg.author_name, sg.body, sg.body)
    returning id into v_round;
  end if;

  insert into ml_private.round_players(round_id, room_id, user_id)
  select v_round, p_room, user_id from public.ml_players
   where room_id = p_room and not kicked and not has_left;

  update public.ml_players
     set in_round = (not kicked and not has_left),
         played_game = played_game or (not kicked and not has_left),
         voted = false
   where room_id = p_room;

  update public.ml_rooms set round_no = r.round_no + 1, current_round_id = v_round where id = p_room;
  perform ml_private.set_phase(p_room, 'question', 10);
end $$;

-- counts the votes, finds the most voted player(s), gives points
create or replace function ml_private.score_round(p_room uuid)
returns void language plpgsql volatile set search_path = '' as $$
declare
  rd     ml_private.rounds;
  r      public.ml_rooms;
  v_max  int;
  v_tie  boolean;
  v_total int;
  v_comp boolean;
begin
  select * into r from public.ml_rooms where id = p_room;
  select * into rd from ml_private.rounds where id = r.current_round_id for update;
  if not found or rd.scored then return; end if;
  v_comp := r.settings->>'mode' = 'competitive';

  update ml_private.round_players rp
     set votes_received = (select count(*) from ml_private.round_players v
                            where v.round_id = rd.id and v.vote_target = rp.user_id)::int
   where rp.round_id = rd.id;

  select coalesce(max(votes_received), 0), coalesce(sum(votes_received), 0)
    into v_max, v_total from ml_private.round_players where round_id = rd.id;
  update ml_private.round_players set is_top = (v_max > 0 and votes_received = v_max) where round_id = rd.id;
  v_tie := (select count(*) from ml_private.round_players where round_id = rd.id and is_top) > 1;

  -- competitive: +1 for voting for the most voted player.
  -- "it'll be a tie" prediction: +2 bonus when right, but you get nothing
  -- this round when there was no tie.
  update ml_private.round_players rp
     set correct = coalesce((select t.is_top from ml_private.round_players t
                              where t.round_id = rd.id and t.user_id = rp.vote_target), false)
   where rp.round_id = rd.id;
  if v_comp then
    update ml_private.round_players rp
       set points = case
             when v_tie then (case when rp.correct then 1 else 0 end) + (case when rp.predict_tie then 2 else 0 end)
             when rp.predict_tie then 0
             else (case when rp.correct then 1 else 0 end)
           end
     where rp.round_id = rd.id;
  end if;

  update public.ml_players p
     set score = p.score + rp.points
    from ml_private.round_players rp
   where rp.round_id = rd.id and p.room_id = p_room and p.user_id = rp.user_id;

  update public.ml_profiles pr
     set rounds_played   = rounds_played + 1,
         times_top       = times_top + case when rp.is_top then 1 else 0 end,
         votes_received  = pr.votes_received + rp.votes_received,
         votes_cast      = votes_cast + case when rp.vote_target is not null then 1 else 0 end,
         correct_guesses = correct_guesses + case when rp.correct then 1 else 0 end,
         total_points    = total_points + rp.points,
         updated_at      = now()
    from ml_private.round_players rp
   where rp.round_id = rd.id and pr.id = rp.user_id;

  update ml_private.rounds set scored = true, tie = v_tie, total_votes = v_total where id = rd.id;

  -- add the round to the game's history
  update public.ml_games g
     set rounds = g.rounds || jsonb_build_array(jsonb_build_object(
           'n', rd.round_no,
           'q', jsonb_build_object('ar', rd.q_ar, 'en', rd.q_en),
           'custom', rd.custom,
           'votes', v_total,
           'top', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'avatar', p.avatar, 'votes', rp.votes_received))
                              from ml_private.round_players rp
                              join public.ml_players p on p.room_id = p_room and p.user_id = rp.user_id
                             where rp.round_id = rd.id and rp.is_top), '[]'::jsonb))),
         rounds_played = rd.round_no
   where g.id = r.game_id;
end $$;

create or replace function ml_private.end_game(p_room uuid)
returns void language plpgsql volatile set search_path = '' as $$
declare r public.ml_rooms; v_comp boolean;
begin
  select * into r from public.ml_rooms where id = p_room for update;
  v_comp := r.settings->>'mode' = 'competitive';
  if r.game_id is not null and exists (select 1 from public.ml_games where id = r.game_id and ended_at is null) then
    with tops as (
      select rp.user_id, count(*) filter (where rp.is_top)::int as n
        from ml_private.round_players rp join ml_private.rounds rd on rd.id = rp.round_id
       join public.ml_games g on g.id = r.game_id
       where rd.room_id = p_room and rd.created_at >= g.started_at and rd.scored
       group by rp.user_id
    ), ranked as (
      select p.user_id, p.name, p.avatar, p.score, coalesce(t.n, 0) as times_top,
             rank() over (order by p.score desc, coalesce(t.n, 0) desc)::int as rnk,
             (v_comp and p.score > 0 and p.score = max(p.score) over ()) as won
        from public.ml_players p left join tops t on t.user_id = p.user_id
       where p.room_id = p_room and p.played_game and not p.kicked
    ), ins as (
      insert into public.ml_game_players(game_id, user_id, name, avatar, score, rank, won, times_top)
      select r.game_id, user_id, name, avatar, score, rnk, won, times_top from ranked
      on conflict do nothing
      returning user_id, won
    )
    update public.ml_profiles pr
       set games_played = games_played + 1,
           wins = wins + case when ins.won then 1 else 0 end,
           updated_at = now()
      from ins where pr.id = ins.user_id;

    update public.ml_games g
       set ended_at = now(),
           scoreboard = coalesce((
             select jsonb_agg(jsonb_build_object('user_id', user_id, 'name', name, 'avatar', avatar,
                                                 'score', score, 'rank', rank, 'won', won, 'times_top', times_top)
                              order by rank, name)
               from public.ml_game_players where game_id = r.game_id), '[]'::jsonb)
     where g.id = r.game_id;
  end if;
  update public.ml_players set in_round = false, voted = false where room_id = p_room;
  perform ml_private.set_phase(p_room, 'final', null);
end $$;

-- has everyone still playing voted?
create or replace function ml_private.voting_complete(p_room uuid)
returns boolean language sql stable set search_path = '' as $$
  select not exists (select 1 from public.ml_players
                      where room_id = p_room and in_round and not kicked and not has_left and not voted);
$$;

create or replace function ml_private.go_next(p_room uuid)
returns void language plpgsql volatile set search_path = '' as $$
declare r public.ml_rooms; s jsonb; v_rounds int;
begin
  select * into r from public.ml_rooms where id = p_room for update;
  s := r.settings;
  v_rounds := coalesce((s->>'rounds')::int, 10);
  case r.phase
    when 'question' then perform ml_private.set_phase(p_room, 'voting', (s->>'vote_time')::int);
    when 'voting'   then
      perform ml_private.score_round(p_room);
      perform ml_private.set_phase(p_room, 'results', case when s->>'mode' = 'competitive' then 18 else 14 end);
    when 'results'  then
      if v_rounds > 0 and r.round_no >= v_rounds then
        perform ml_private.end_game(p_room);
      else
        perform ml_private.start_round(p_room);
      end if;
    else null;
  end case;
end $$;

-- after someone leaves or is removed
create or replace function ml_private.after_player_removed(p_room uuid)
returns void language plpgsql volatile set search_path = '' as $$
declare r public.ml_rooms;
begin
  select * into r from public.ml_rooms where id = p_room for update;
  if not exists (select 1 from public.ml_players
                  where room_id = p_room and user_id = r.owner_id and not kicked and not has_left) then
    update public.ml_rooms set owner_id = coalesce((
      select user_id from public.ml_players
       where room_id = p_room and not kicked and not has_left order by joined_at limit 1), owner_id)
     where id = p_room;
  end if;
  if r.phase in ('lobby', 'final') then return; end if;
  if ml_private.active_count(p_room) < 3 then
    perform ml_private.end_game(p_room);
  elsif r.phase = 'voting' and ml_private.voting_complete(p_room) then
    perform ml_private.go_next(p_room);
  end if;
end $$;

-- =============================================================
-- PUBLIC API (supabase.rpc)
-- =============================================================

create or replace function public.ml_update_profile(p_name text, p_avatar text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid(); n text := ml_private.clean_name(p_name); a text := ml_private.clean_avatar(p_avatar);
begin
  perform ml_private.upsert_profile(me, n, a);
  update public.ml_players set name = n, avatar = a where user_id = me and not kicked;
end $$;

create or replace function public.ml_create_room(p_name text, p_avatar text, p_settings jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := ml_private.uid();
  n  text := ml_private.clean_name(p_name);
  a  text := ml_private.clean_avatar(p_avatar);
  r  public.ml_rooms;
begin
  perform ml_private.upsert_profile(me, n, a);
  if (select count(*) from public.ml_rooms where owner_id = me and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'RATE_LIMIT';
  end if;
  -- tidy up: rooms nobody touched for a week (history stays)
  delete from public.ml_rooms where id in (
    select id from public.ml_rooms where updated_at < now() - interval '7 days' limit 50);
  insert into public.ml_rooms(code, owner_id, settings)
  values (ml_private.new_code(), me, ml_private.clean_settings(p_settings))
  returning * into r;
  insert into public.ml_players(room_id, user_id, name, avatar) values (r.id, me, n, a);
  insert into ml_private.room_presence(room_id, user_id) values (r.id, me);
  return jsonb_build_object('room_id', r.id, 'code', r.code);
end $$;

create or replace function public.ml_join_room(p_code text, p_name text, p_avatar text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := ml_private.uid();
  n  text := ml_private.clean_name(p_name);
  a  text := ml_private.clean_avatar(p_avatar);
  r  public.ml_rooms;
  p  public.ml_players;
begin
  select * into r from public.ml_rooms where code = upper(btrim(coalesce(p_code, ''))) for update;
  if not found then raise exception 'ROOM_NOT_FOUND'; end if;
  perform ml_private.upsert_profile(me, n, a);

  select * into p from public.ml_players where room_id = r.id and user_id = me;
  if found then
    if p.kicked then raise exception 'KICKED'; end if;
    -- reconnect: same seat, same score
    update public.ml_players set has_left = false, name = n, avatar = a where room_id = r.id and user_id = me;
  else
    if ml_private.active_count(r.id) >= (r.settings->>'max_players')::int then
      raise exception 'ROOM_FULL';
    end if;
    -- joining mid-game: watch this round, play from the next one
    insert into public.ml_players(room_id, user_id, name, avatar) values (r.id, me, n, a);
  end if;

  insert into ml_private.room_presence(room_id, user_id) values (r.id, me)
  on conflict (room_id, user_id) do update set last_seen = now();

  if not exists (select 1 from public.ml_players
                  where room_id = r.id and user_id = r.owner_id and not kicked and not has_left) then
    update public.ml_rooms set owner_id = me where id = r.id;
  end if;
  return jsonb_build_object('room_id', r.id, 'code', r.code);
end $$;

create or replace function public.ml_leave_room(p_room uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid();
begin
  perform ml_private.assert_member(p_room, me);
  perform 1 from public.ml_rooms where id = p_room for update;
  update public.ml_players set has_left = true where room_id = p_room and user_id = me;
  perform ml_private.after_player_removed(p_room);
end $$;

create or replace function public.ml_kick_player(p_room uuid, p_target uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid();
begin
  perform ml_private.assert_owner(p_room, me);
  if p_target = me then raise exception 'CANNOT_KICK_SELF'; end if;
  update public.ml_players set kicked = true where room_id = p_room and user_id = p_target and not kicked;
  if not found then raise exception 'NOT_IN_ROOM'; end if;
  perform ml_private.after_player_removed(p_room);
end $$;

-- host hands the crown to someone else
create or replace function public.ml_transfer_host(p_room uuid, p_target uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid();
begin
  perform ml_private.assert_owner(p_room, me);
  if not exists (select 1 from public.ml_players where room_id = p_room and user_id = p_target and not kicked and not has_left) then
    raise exception 'NOT_IN_ROOM';
  end if;
  update public.ml_rooms set owner_id = p_target, updated_at = now() where id = p_room;
end $$;

create or replace function public.ml_update_settings(p_room uuid, p_settings jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid(); r public.ml_rooms; s jsonb; n int;
begin
  r := ml_private.assert_owner(p_room, me);
  if r.phase not in ('lobby', 'final') then raise exception 'GAME_IN_PROGRESS'; end if;
  s := ml_private.clean_settings(p_settings);
  n := ml_private.active_count(p_room);
  if (s->>'max_players')::int < n then
    s := jsonb_set(s, '{max_players}', to_jsonb(least(20, n)));
  end if;
  update public.ml_rooms set settings = s, updated_at = now() where id = p_room;
  return s;
end $$;

create or replace function public.ml_start_game(p_room uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid(); r public.ml_rooms; g uuid;
begin
  r := ml_private.assert_owner(p_room, me);
  if r.phase not in ('lobby', 'final') then raise exception 'GAME_IN_PROGRESS'; end if;
  if ml_private.active_count(p_room) < 3 then raise exception 'NOT_ENOUGH_PLAYERS'; end if;
  insert into public.ml_games(room_id, code, mode) values (p_room, r.code, r.settings->>'mode') returning id into g;
  update public.ml_players set score = 0, played_game = false, in_round = false, voted = false where room_id = p_room;
  update public.ml_rooms set round_no = 0, game_id = g, current_round_id = null where id = p_room;
  perform ml_private.start_round(p_room);
end $$;

-- host ends the game now (the history is still saved)
create or replace function public.ml_end_game(p_room uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid(); r public.ml_rooms;
begin
  r := ml_private.assert_owner(p_room, me);
  if r.phase in ('lobby', 'final') then return; end if;
  perform ml_private.end_game(p_room);
end $$;

create or replace function public.ml_back_to_lobby(p_room uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid(); r public.ml_rooms;
begin
  r := ml_private.assert_owner(p_room, me);
  if r.phase <> 'final' then raise exception 'GAME_IN_PROGRESS'; end if;
  update public.ml_players set score = 0, in_round = false, voted = false where room_id = p_room;
  update public.ml_rooms set round_no = 0, current_round_id = null where id = p_room;
  perform ml_private.set_phase(p_room, 'lobby', null);
end $$;

-- one vote per player per round, never for yourself, checked here
create or replace function public.ml_cast_vote(p_room uuid, p_target uuid, p_predict_tie boolean default false)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := ml_private.uid();
  p  public.ml_players := ml_private.assert_member(p_room, me);
  r  public.ml_rooms;
begin
  select * into r from public.ml_rooms where id = p_room for update;
  if r.phase <> 'voting' then raise exception 'WRONG_PHASE'; end if;
  if not p.in_round or p.has_left then raise exception 'NOT_IN_ROUND'; end if;
  if p_target is null or p_target = me then raise exception 'INVALID_VOTE'; end if;
  if not exists (select 1 from ml_private.round_players rp
                   join public.ml_players t on t.room_id = rp.room_id and t.user_id = rp.user_id
                  where rp.round_id = r.current_round_id and rp.user_id = p_target and not t.kicked) then
    raise exception 'INVALID_VOTE';
  end if;
  update ml_private.round_players
     set vote_target = p_target,
         predict_tie = (r.settings->>'mode' = 'competitive' and coalesce(p_predict_tie, false)),
         voted_at = now()
   where round_id = r.current_round_id and user_id = me and vote_target is null;
  if not found then raise exception 'ALREADY_VOTED'; end if;
  update public.ml_players set voted = true where room_id = p_room and user_id = me;
  if ml_private.voting_complete(p_room) then perform ml_private.go_next(p_room); end if;
end $$;

-- any client calls this when its timer runs out. The server checks the
-- time itself under a row lock, so 20 clients calling at once is safe.
create or replace function public.ml_advance_phase(p_room uuid, p_phase text, p_round int)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid(); r public.ml_rooms;
begin
  perform ml_private.assert_member(p_room, me);
  select * into r from public.ml_rooms where id = p_room for update;
  if r.phase <> p_phase or r.round_no <> p_round or r.phase in ('lobby', 'final') then return false; end if;
  if now() >= r.phase_ends_at - interval '1 second'
     or (r.phase = 'voting' and ml_private.voting_complete(p_room)) then
    perform ml_private.go_next(p_room);
    return true;
  end if;
  return false;
end $$;

-- host can skip the thinking time and the results screen
create or replace function public.ml_skip_phase(p_room uuid, p_phase text, p_round int)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid(); r public.ml_rooms;
begin
  r := ml_private.assert_owner(p_room, me);
  if r.phase <> p_phase or r.round_no <> p_round then return false; end if;
  if r.phase not in ('question', 'results') then raise exception 'CANNOT_SKIP'; end if;
  perform ml_private.go_next(p_room);
  return true;
end $$;

create or replace function public.ml_send_chat(p_room uuid, p_body text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := ml_private.uid();
  p  public.ml_players := ml_private.assert_member(p_room, me);
  b  text := btrim(coalesce(p_body, ''));
begin
  if p.has_left then raise exception 'NOT_IN_ROOM'; end if;
  if char_length(b) < 1 or char_length(b) > 200 then raise exception 'INVALID_MESSAGE'; end if;
  if exists (select 1 from public.ml_chat
              where room_id = p_room and user_id = me and created_at > now() - interval '700 milliseconds') then
    raise exception 'RATE_LIMIT';
  end if;
  insert into public.ml_chat(room_id, user_id, name, avatar, body) values (p_room, me, p.name, p.avatar, b);
end $$;

create or replace function public.ml_react(p_room uuid, p_emoji text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid(); p public.ml_players := ml_private.assert_member(p_room, me);
begin
  if p.has_left then raise exception 'NOT_IN_ROOM'; end if;
  if p_emoji is null or not (p_emoji = any(array['😂','🔥','😱','👏','💀','❤️','🤣','😏','🙈','👀'])) then
    raise exception 'INVALID_MESSAGE';
  end if;
  if exists (select 1 from public.ml_reactions
              where room_id = p_room and user_id = me and created_at > now() - interval '250 milliseconds') then
    raise exception 'RATE_LIMIT';
  end if;
  insert into public.ml_reactions(room_id, user_id, emoji) values (p_room, me, p_emoji);
  -- reactions are only for the moment, keep the table small
  delete from public.ml_reactions where room_id = p_room and created_at < now() - interval '2 minutes';
end $$;

-- ---------- custom questions ----------

create or replace function public.ml_suggest_question(p_room uuid, p_body text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := ml_private.uid();
  p  public.ml_players := ml_private.assert_member(p_room, me);
  r  public.ml_rooms;
  b  text := btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'));
begin
  select * into r from public.ml_rooms where id = p_room;
  if not coalesce((r.settings->>'custom')::boolean, true) then raise exception 'CUSTOM_OFF'; end if;
  b := btrim(b, '?؟ .');
  if char_length(b) < 3 or char_length(b) > 120 then raise exception 'INVALID_QUESTION'; end if;
  if (select count(*) from ml_private.suggestions where room_id = p_room and user_id = me and not used) >= 10 then
    raise exception 'TOO_MANY_QUESTIONS';
  end if;
  if exists (select 1 from ml_private.suggestions
              where room_id = p_room and user_id = me and created_at > now() - interval '2 seconds') then
    raise exception 'RATE_LIMIT';
  end if;
  insert into ml_private.suggestions(room_id, user_id, author_name, body) values (p_room, me, p.name, b);
end $$;

-- everyone sees their own suggestions and the count; the host sees all (to remove bad ones)
create or replace function public.ml_list_suggestions(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := ml_private.uid(); r public.ml_rooms;
begin
  perform ml_private.assert_member(p_room, me);
  select * into r from public.ml_rooms where id = p_room;
  return jsonb_build_object(
    'waiting', (select count(*) from ml_private.suggestions where room_id = p_room and not used),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'body', body, 'author', author_name,
                                          'mine', user_id = me, 'used', used) order by id)
        from ml_private.suggestions
       where room_id = p_room and (user_id = me or r.owner_id = me)), '[]'::jsonb));
end $$;

create or replace function public.ml_delete_suggestion(p_room uuid, p_id bigint)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid(); r public.ml_rooms;
begin
  perform ml_private.assert_member(p_room, me);
  select * into r from public.ml_rooms where id = p_room;
  delete from ml_private.suggestions
   where id = p_id and room_id = p_room and not used and (user_id = me or r.owner_id = me);
  if not found then raise exception 'NOT_FOUND'; end if;
end $$;

create or replace function public.ml_heartbeat(p_room uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := ml_private.uid(); r public.ml_rooms;
begin
  perform ml_private.assert_member(p_room, me);
  insert into ml_private.room_presence(room_id, user_id) values (p_room, me)
  on conflict (room_id, user_id) do update set last_seen = now();
  -- host gone for 60s+: the room moves to someone who is still here
  select * into r from public.ml_rooms where id = p_room;
  if r.owner_id <> me and not exists (
       select 1 from ml_private.room_presence
        where room_id = p_room and user_id = r.owner_id and last_seen > now() - interval '60 seconds') then
    update public.ml_rooms set owner_id = me where id = p_room and owner_id = r.owner_id;
  end if;
end $$;

-- ---------- reads ----------

create or replace function public.ml_get_room_state(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := ml_private.uid(); r public.ml_rooms;
begin
  perform ml_private.assert_member(p_room, me);
  select * into r from public.ml_rooms where id = p_room;
  return jsonb_build_object(
    'server_now', now(),
    'me', me,
    'room', jsonb_build_object(
      'id', r.id, 'code', r.code, 'owner_id', r.owner_id, 'phase', r.phase, 'round_no', r.round_no,
      'phase_started_at', r.phase_started_at, 'phase_ends_at', r.phase_ends_at, 'settings', r.settings),
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', p.user_id, 'name', p.name, 'avatar', p.avatar, 'score', p.score,
               'in_round', p.in_round, 'voted', p.voted,
               'connected', coalesce(pr.last_seen > now() - interval '35 seconds', false))
             order by p.joined_at)
        from public.ml_players p
        left join ml_private.room_presence pr on pr.room_id = p.room_id and pr.user_id = p.user_id
       where p.room_id = p_room and not p.kicked and not p.has_left), '[]'::jsonb)
  );
end $$;

-- the current question plus what I did this round
create or replace function public.ml_get_round(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := ml_private.uid();
  r  public.ml_rooms;
  rd ml_private.rounds;
  rp ml_private.round_players;
begin
  perform ml_private.assert_member(p_room, me);
  select * into r from public.ml_rooms where id = p_room;
  if r.current_round_id is null or r.phase = 'lobby' then return null; end if;
  select * into rd from ml_private.rounds where id = r.current_round_id;
  select * into rp from ml_private.round_players where round_id = rd.id and user_id = me;
  return jsonb_build_object(
    'round_no', rd.round_no,
    'question', jsonb_build_object('ar', rd.q_ar, 'en', rd.q_en),
    'custom', rd.custom,
    'author', rd.author_name,
    'category', rd.category,
    'participating', rp.user_id is not null,
    'candidates', (select coalesce(jsonb_agg(x.user_id), '[]'::jsonb) from ml_private.round_players x where x.round_id = rd.id),
    'my_vote', rp.vote_target,
    'my_predict_tie', coalesce(rp.predict_tie, false)
  );
end $$;

-- results of the current round: only once voting is over
create or replace function public.ml_get_results(p_room uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := ml_private.uid();
  r  public.ml_rooms;
  rd ml_private.rounds;
  pub boolean;
begin
  perform ml_private.assert_member(p_room, me);
  select * into r from public.ml_rooms where id = p_room;
  if r.phase not in ('results', 'final') or r.current_round_id is null then return null; end if;
  select * into rd from ml_private.rounds where id = r.current_round_id;
  if not rd.scored then return null; end if;
  pub := coalesce((r.settings->>'anonymous')::boolean, true) = false;
  return jsonb_build_object(
    'round_no', rd.round_no,
    'question', jsonb_build_object('ar', rd.q_ar, 'en', rd.q_en),
    'custom', rd.custom,
    'author', rd.author_name,
    'tie', rd.tie,
    'total_votes', rd.total_votes,
    'voters', (select count(*) from ml_private.round_players where round_id = rd.id and vote_target is not null),
    'public', pub,
    'tally', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', rp.user_id, 'votes', rp.votes_received, 'is_top', rp.is_top,
               'points', rp.points, 'correct', rp.correct, 'predict_tie', rp.predict_tie,
               'voted', rp.vote_target is not null,
               'voters', case when pub then (select coalesce(jsonb_agg(v.user_id), '[]'::jsonb)
                                               from ml_private.round_players v
                                              where v.round_id = rd.id and v.vote_target = rp.user_id) end)
             order by rp.votes_received desc)
        from ml_private.round_players rp where rp.round_id = rd.id), '[]'::jsonb),
    'my_vote', (select vote_target from ml_private.round_players where round_id = rd.id and user_id = me)
  );
end $$;

create or replace function public.ml_get_my_stats()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select to_jsonb(p) - 'id' from public.ml_profiles p where p.id = (select auth.uid())), '{}'::jsonb);
$$;

create or replace function public.ml_get_my_history(p_limit int default 20)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x order by x->>'ended_at' desc), '[]'::jsonb) from (
    select jsonb_build_object(
             'game_id', g.id, 'code', g.code, 'mode', g.mode, 'started_at', g.started_at,
             'ended_at', g.ended_at, 'rounds_played', g.rounds_played, 'my_score', gp.score,
             'my_rank', gp.rank, 'won', gp.won, 'my_times_top', gp.times_top,
             'players', jsonb_array_length(g.scoreboard),
             'scoreboard', g.scoreboard, 'rounds', g.rounds) as x
      from public.ml_game_players gp join public.ml_games g on g.id = gp.game_id
     where gp.user_id = (select auth.uid()) and g.ended_at is not null
     order by g.ended_at desc
     limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ) s;
$$;

-- -------------------------------------------------------------
-- permissions: only signed-in users (anonymous sign-in counts) can call
-- the public API; the private helpers can't be called by anyone.
-- -------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'ml\_%'
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'ml_private' and p.proname <> 'is_member'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
