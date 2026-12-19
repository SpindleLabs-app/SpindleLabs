-- Live design: a share of the room for every starter (merge review C3, 19 Dec 2026). Run after
-- 20261217020000_live_own_air.sql. Live design stays behind its switch (live_on()); nothing here turns it on.
--
-- The room (20261216200000_live_guards.sql, A1) is one pool: everything every live session keeps, Realtime's copies
-- included, stays within liveBytesAll (256 MiB). One account may keep up to keptBytesPerPerson (224 MiB) in the
-- sessions it starts, so two accounts could fill the pool, and then every live session in the project answered "busy".
-- Now the pool is shared out by who started each session (the account whose sessions keep the bytes, as
-- keptBytesPerPerson already counts it; the echo of each session's broadcasts counted with it):
--   - every starter may keep liveFloorBytes (8 MiB) whatever the others keep, while the pool has room;
--   - past that, a starter grows only while no other starter is past it ("one big session at a time"), and then at
--     most to liveBytesAll - liveFloorsKept x liveFloorBytes (232 MiB), so liveFloorsKept (3) others' floors stay free.
-- So one account can take at most 232 MiB and leave three floors; a second account takes one floor of 8 MiB; it takes
-- four accounts to leave a fifth nothing, where two did before. The big session's 232 MiB counts the echo of its
-- broadcasts too, so a starter keeping its whole keptBytesPerPerson (224 MiB of steps and copies, the largest
-- project's busiest session being 220.4 MiB: 20261211120000_security_hunt_fixes.sql) still has 8 MiB for that echo. The pool's ceiling is unchanged, so the
-- database is never asked to hold more than before. The room is checked one step at a time (an advisory lock), so two
-- starters can't both become the big one at once.
-- supabase/test/test_live_room_shares.py checks this.

create or replace function public.live_guard_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'keptBytesPerPerson', 234881024,          -- steps and copies kept by all the sessions one person started (224 MiB)
    'staleMinutes', 70,                       -- a half-sent copy or change nobody added to for this long is deleted
    'readBytesPerHour', 209715200,            -- catch-up answers one person may read an hour (200 MiB)
    'readBytesPerDay', 524288000,             -- and a day (500 MiB)
    'readBytesPerHourPerSession', 104857600,  -- of which from one session an hour (100 MiB)
    'readBytesPerDayPerSession', 262144000,   -- and a day (250 MiB)
    'readFloorBytes', 16384,                  -- the least one catch-up answer counts as
    'liveBytesAll', 268435456,                -- everything every live session keeps, Realtime's copies included (256 MiB)
    'liveFloorBytes', 8388608,                -- what every starter's sessions may keep whatever the others keep (8 MiB)
    'liveFloorsKept', 3,                      -- starters' floors kept free while one starter is past its floor
    'echoMinutes', 10,                        -- live rows Realtime keeps (realtime.messages) older than this are deleted
    'penChangesPerMinute', 20,                -- pen changes one member may make a minute
    'statesPerMinute', 120,                   -- live_state reads one member may make a minute
    'noticesPerMinute', 10                    -- times one member's joining or leaving is told to the others a minute
  )
$$;

-- What each starter's sessions keep in the room: their steps and copies, and the echo of their recent broadcasts
-- (as live_all_bytes counts it). Server only.
create function public.live_room_by_starter() returns table (starter uuid, bytes bigint)
language sql stable security definer set search_path = '' as $$
  select o, sum(n)::bigint from (
    select s.owner_id as o, octet_length(st.message)::bigint as n from public.live_steps st join public.live_sessions s on s.id = st.session_id
    union all
    select s.owner_id, octet_length(sp.message)::bigint from public.live_sync_parts sp join public.live_sessions s on s.id = sp.session_id
    union all
    select s.owner_id, u.bytes::bigint from public.live_usage u join public.live_sessions s on s.id = u.session_id
    where u.kind = 'echo' and u.at > now() - make_interval(mins => (public.live_guard_limits()->>'echoMinutes')::int + 2)
  ) b group by o
$$;

-- Whether the sessions `p_starter` started may keep `p_add` more bytes (the rules at the top). Server only.
create function public.live_room_ok(p_starter uuid, p_add bigint) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  g jsonb := public.live_guard_limits();
  pool bigint := (g->>'liveBytesAll')::bigint;
  floor_bytes bigint := (g->>'liveFloorBytes')::bigint;
  mine bigint;
begin
  if public.live_all_bytes() + p_add > pool then
    return false;
  end if;
  select coalesce((select r.bytes from public.live_room_by_starter() r where r.starter = p_starter), 0) into mine;
  if mine + p_add <= floor_bytes then
    return true;
  end if;
  if exists (select from public.live_room_by_starter() r where r.starter <> p_starter and r.bytes > floor_bytes) then
    return false;
  end if;
  return mine + p_add <= pool - (g->>'liveFloorsKept')::bigint * floor_bytes;
end $$;

-- live_step as in 20261216200000_live_guards.sql, the room checked by starter (live_room_ok) one step at a time.
create or replace function public.live_step(p_session uuid, p_seq bigint, p_message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.live_sessions;
  mid uuid;
  v jsonb;
  bytes integer := coalesce(octet_length(p_message), 0);
  broadcast boolean := false;
  r jsonb;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if public.live_on() then
    perform public.live_cleanup();
    select * into s from public.live_sessions where id = p_session for update;
    if found then
      perform public.live_let_lapsed_go(s.id);
      select * into s from public.live_sessions where id = p_session;
      mid := public.live_me(s.id);
      if mid is not null and s.pen_holder = mid and p_message is not null and bytes <= 204800 then
        if public.live_piece_problem(p_message) is not null then
          return jsonb_build_object('status', 'bad');
        end if;
        v := p_message::jsonb;
        if v->>'type' = 'chunk' and p_seq = s.last_seq + 1
           and exists (select from public.live_steps st where st.session_id = s.id and st.seq = p_seq and st.part = 0
                       and public.live_hash_of(st.message) <> v->>'hash') then
          return jsonb_build_object('status', 'bad');
        end if;
        broadcast := not (v->>'type' = 'chunk' and p_seq = s.last_seq);
        perform pg_advisory_xact_lock(hashtext('public.live_room'));
        if not public.live_room_ok(s.owner_id, bytes + (case when broadcast then public.live_echo_bytes(bytes) else 0 end)) then
          return jsonb_build_object('status', 'busy');
        end if;
      end if;
    end if;
  end if;
  r := public.live_step_kept(p_session, p_seq, p_message);
  if r->>'status' = 'sent' and broadcast then
    insert into public.live_usage (session_id, user_id, kind, bytes) values (p_session, me, 'echo', public.live_echo_bytes(bytes));
  end if;
  return r;
end $$;

revoke all on function public.live_room_by_starter(), public.live_room_ok(uuid, bigint), public.live_step(uuid, bigint, text)
from public, anon, authenticated;
