-- Live design, the database half of the LV7 security hunt (16 Dec 2026; findings A1-A9, B2 and B5 in
-- /mnt/project-files/live-collab/lv7/). Run after every other live file (the last is 20261212200000_live_names.sql).
-- Nothing here changes what an app page sends or reads in normal use: every new limit sits far above an honest page.
--
-- 1. Room (A1). Live data can no longer fill the database. All live sessions together keep at most liveBytesAll
--    (256 MiB: one session of the largest project at its busiest needs 220.4 MiB, so a lower cap could leave such a
--    session stuck for good). That counts every kept step and copy, and the copy Realtime keeps of every step it
--    broadcast (realtime.messages keeps rows for days): live rows there older than echoMinutes are now deleted, and
--    the broadcasts of the last echoMinutes + 2 are counted at their largest possible size. Catching up and joining
--    answer "busy"/"full" once the project is past its ceiling (project_full), as steps already did.
-- 2. Rates (A2, B5). Each member may make penChangesPerMinute pen changes (ask, cancel, give, take, release; the
--    heartbeat "touch" is free) and statesPerMinute live_state reads a minute; past that the answer is "busy" and
--    nothing changes or is sent. Joining and leaving always work, but tell the others ("members") at most
--    noticesPerMinute times a minute per member, and leaving sends the pen only when the leaver held it or was asking.
--    These are counters on the member's row: no new rows, so the caps can't be used to fill the database.
-- 3. Reading (A1, A5). Every catch-up answer counts at least readFloorBytes (16 KiB) against the reader's caps, so
--    tiny answers can't add rows faster than the caps allow. And a reader's caps are now per session too
--    (readBytesPerHourPerSession, readBytesPerDayPerSession: half of the person's own), so a holder in one session
--    can't use up a viewer's reading for every other session.
-- 4. Emails (A3, C4). Only the session's starter gets the members' sign-in emails (to know who joined their link);
--    everyone else sees display names only. The app already reads a list without emails.
-- 5. Names (A4). A member is shown by their display name (checked, unique and moderated), else "Member #N" (N their
--    colour's number, unique among the people in). The sign-in name (user-editable account data) is never shown.
--    A display name can't contain "#", so "Member #2" can't be anyone's chosen name.
-- 6. Held accounts (A6) are not members of anything while held: every live call and the Realtime channel policy.
-- 7. Cleanup (A7): live_cleanup now runs its whole-project work at most once a minute (whoever calls it first); the
--    work itself is live_cleanup_now (and the service role may call either).
-- 8. One tab (A8): the versions without a tab id are no longer open to browsers (the app sends its tab since
--    20261212180000_live_one_tab.sql); the tab versions still use them inside.
-- 9. Steps (A9, B2): live_step takes only a step or chunk that every page would read (packages/live messages.ts
--    parseMessage: exactly its fields, each of the right type and size), and every piece of one big change must
--    carry the same hash. A design name loses control, invisible and direction-changing characters.
-- supabase/test/test_live_guards.py checks all of this (and test_live*.py the rest, as before).

-- The new limits, beside the hunt's own (same numbers for those).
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
    'echoMinutes', 10,                        -- live rows Realtime keeps (realtime.messages) older than this are deleted
    'penChangesPerMinute', 20,                -- pen changes one member may make a minute
    'statesPerMinute', 120,                   -- live_state reads one member may make a minute
    'noticesPerMinute', 10                    -- times one member's joining or leaving is told to the others a minute
  )
$$;

alter table public.live_usage drop constraint live_usage_kind_check;
alter table public.live_usage add constraint live_usage_kind_check check (kind in ('start', 'send', 'read', 'echo'));

-- Each member's counts in the current minute (rate_at: when it began).
alter table public.live_members add column rate_at timestamptz not null default now(),
  add column pen_n integer not null default 0,
  add column state_n integer not null default 0,
  add column notice_n integer not null default 0;

-- Counts one `p_kind` (penChanges, states, notices) for member `p_member` in its current minute; true while within
-- the kind's cap (`<kind>PerMinute`). A count past the cap is still counted. Server only.
create function public.live_rate(p_member uuid, p_kind text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  if p_kind not in ('penChanges', 'states', 'notices') then
    raise exception 'unknown rate %', p_kind;
  end if;
  update public.live_members set rate_at = now(), pen_n = 0, state_n = 0, notice_n = 0
  where id = p_member and rate_at <= now() - interval '1 minute';
  update public.live_members set pen_n = pen_n + (p_kind = 'penChanges')::int, state_n = state_n + (p_kind = 'states')::int,
    notice_n = notice_n + (p_kind = 'notices')::int
  where id = p_member
  returning case p_kind when 'penChanges' then pen_n when 'states' then state_n else notice_n end into n;
  return n is not null and n <= (public.live_guard_limits()->>(p_kind || 'PerMinute'))::int;
end $$;

-- 6. Held accounts are nobody's member.
create or replace function public.live_me(p_session uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.live_members where session_id = p_session and user_id = auth.uid() and left_at is null and removed_at is null
    and not public.account_held(auth.uid())
$$;

create or replace function public.live_may_join(p_topic text, p_extension text, p_write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_topic is not null and p_extension in ('broadcast', 'presence') and public.live_on()
    and not public.account_held(auth.uid())
    and exists (
      select from public.live_sessions s join public.live_members m on m.session_id = s.id
      where m.user_id = auth.uid() and m.left_at is null and m.removed_at is null
        and (p_topic = 'live:' || s.topic || ':air' or (not p_write and p_topic = 'live:' || s.topic || ':steps')))
$$;

-- 7. Cleanup at most once a minute. live_cleanup_now is the work (as before, and Realtime's old live rows too).
create table public.live_tidy (
  id boolean primary key default true check (id),
  at timestamptz not null default '-infinity'
);
insert into public.live_tidy (id) values (true);
revoke all on public.live_tidy from anon, authenticated;
alter table public.live_tidy enable row level security;

alter function public.live_cleanup() rename to live_cleanup_now;
create or replace function public.live_cleanup_now() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.live_sessions where last_active_at < now() - interval '24 hours';
  delete from public.live_usage where at < now() - interval '1 day';
  perform public.live_drop_stale(null);
  -- Realtime keeps every broadcast for days; live pages never read them back (catching up is live_since).
  delete from realtime.messages where topic like 'live:%'
    and inserted_at < now() - make_interval(mins => (public.live_guard_limits()->>'echoMinutes')::int);
end $$;

create function public.live_cleanup() returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- One caller at a time, and then only if a minute has passed: the others go on without waiting.
  if not pg_try_advisory_xact_lock(hashtext('public.live_cleanup')) then
    return;
  end if;
  update public.live_tidy set at = now() where id and at <= now() - interval '1 minute';
  if found then
    perform public.live_cleanup_now();
  end if;
end $$;

-- 1. Everything all live sessions keep: steps, copies, and Realtime's copies of the recent broadcasts. Server only.
create function public.live_all_bytes() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(octet_length(message)) from public.live_steps), 0)::bigint
       + coalesce((select sum(octet_length(message)) from public.live_sync_parts), 0)::bigint
       + coalesce((select sum(bytes) from public.live_usage where kind = 'echo'
                   and at > now() - make_interval(mins => (public.live_guard_limits()->>'echoMinutes')::int + 2)), 0)::bigint
$$;

-- The most a broadcast of a `p_bytes` message keeps in realtime.messages: JSON escaping at most doubles the message
-- (it is JSON text itself, so it holds no raw control characters: only quotes, backslashes and whitespace grow, to
-- two bytes each), plus the envelope; past envelopeBytes the message is left out ("fetch").
create function public.live_echo_bytes(p_bytes integer) returns integer
language sql immutable set search_path = '' as $$
  select least(2 * p_bytes + 512, 245760 + 512)
$$;

-- 9. Length in UTF-16 units, as JavaScript counts a string's length.
create function public.live_js_length(p_text text) returns integer
language sql immutable set search_path = '' as $$
  select char_length(p_text) + char_length(regexp_replace(p_text, '[^\U00010000-\U0010FFFF]', '', 'g'))
$$;

-- A whole JSON number from p_lo to p_hi (Number.isInteger and a range, as messages.ts's wholeIn).
create function public.live_whole(p_value jsonb, p_lo numeric, p_hi numeric) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_value) is distinct from 'number' then false
              else (p_value::text)::numeric = trunc((p_value::text)::numeric) and (p_value::text)::numeric between p_lo and p_hi end
$$;

-- messages.ts's words(): a string of 1 to p_max (UTF-16 units), no control characters, nothing JavaScript's trim()
-- would take off either end.
create function public.live_words(p_value jsonb, p_max integer) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(p_value) = 'string'
    and public.live_js_length(p_value #>> '{}') between 1 and p_max
    and (p_value #>> '{}') !~ '[\u0001-\u001f\u007f-\u009f\u2028\u2029]'
    and (p_value #>> '{}') !~ '^[ \u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\ufeff]'
    and (p_value #>> '{}') !~ '[ \u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\ufeff]$', false)
$$;

-- Why `p_message` is not a step or chunk every page would read (packages/live/src/messages.ts problem()), or null.
-- The bytes and the number (`seq`: digits only, the call's own, so a whole number) stay live_step's own checks, so
-- their answers (too-big, bad-seq) are as before. Server only.
create function public.live_piece_problem(p_message text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v jsonb;
  op jsonb;
  path jsonb;
  p jsonb;
  depth integer;
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  hash_re constant text := '^[0-9a-f]{64}$';
  safe constant numeric := 9007199254740991;
begin
  begin
    v := p_message::jsonb;
  exception when others then
    return 'not JSON';
  end;
  if jsonb_typeof(v) <> 'object' then
    return 'not an object';
  end if;
  if jsonb_typeof(v->'session') is distinct from 'string' or (v->>'session') !~ uuid_re then
    return 'bad session';
  end if;
  if v->>'type' = 'step' and jsonb_typeof(v->'type') = 'string' then
    if (select array_agg(k order by k collate "C") from jsonb_object_keys(v) k)
       is distinct from array['at', 'author', 'base', 'diff', 'fp', 'kernel', 'label', 'result', 'seq', 'session', 'turn', 'type'] then
      return 'fields';
    end if;
    if jsonb_typeof(v->'author') is distinct from 'string' or (v->>'author') !~ uuid_re then return 'bad author'; end if;
    if not public.live_whole(v->'turn', 1, safe) then return 'bad turn'; end if;
    if not public.live_words(v->'label', 200) then return 'bad label'; end if;
    if jsonb_typeof(v->'base') is distinct from 'string' or (v->>'base') !~ hash_re then return 'bad base'; end if;
    if jsonb_typeof(v->'result') is distinct from 'string' or (v->>'result') !~ hash_re then return 'bad result'; end if;
    if jsonb_typeof(v->'fp') is distinct from 'string' or (v->>'fp') !~ hash_re then return 'bad fp'; end if;
    if jsonb_typeof(v->'kernel') is distinct from 'string' or (v->>'kernel') !~ '^[0-9A-Za-z._:+-]{1,128}$' then return 'bad kernel'; end if;
    if not public.live_whole(v->'at', 0, safe) then return 'bad at'; end if;
    if jsonb_typeof(v->'diff') is distinct from 'array' then return 'bad diff'; end if;
    for op in select x from jsonb_array_elements(v->'diff') x loop
      if jsonb_typeof(op) <> 'object' or (select count(*) from jsonb_object_keys(op)) <> 2 or not (op ? 'path') then
        return 'bad op';
      end if;
      if op ? 'remove' then
        if op->'remove' <> 'true'::jsonb then return 'bad op'; end if;
      elsif not (op ? 'set') then
        return 'bad op';
      end if;
      path := op->'path';
      if jsonb_typeof(path) <> 'array' or jsonb_array_length(path) > 256 then return 'bad path'; end if;
      for p in select x from jsonb_array_elements(path) x loop
        if jsonb_typeof(p) = 'string' then
          if public.live_js_length(p #>> '{}') > 4096 then return 'bad path'; end if;
        elsif not public.live_whole(p, 0, 2147483647) then
          return 'bad path';
        end if;
      end loop;
      if op ? 'remove' and jsonb_typeof(path->-1) is distinct from 'string' then return 'bad op'; end if;
      if op ? 'set' then
        -- Nesting: a list or object at level L (the value itself is level 0) is too deep from 256 - (path length) on.
        depth := 256 - jsonb_array_length(path);
        if jsonb_path_exists(op->'set', format('strict $.**{%s to last} ? (@.type() == "object" || @.type() == "array")', depth)::jsonpath)
           -- Past the largest double, JavaScript reads Infinity, which a project can't hold.
           or jsonb_path_exists(op->'set', 'strict $.** ? (@.type() == "number" && (@ > 1.7976931348623157e308 || @ < -1.7976931348623157e308))') then
          return 'bad value';
        end if;
      end if;
    end loop;
    return null;
  elsif v->>'type' = 'chunk' and jsonb_typeof(v->'type') = 'string' then
    if (select array_agg(k order by k collate "C") from jsonb_object_keys(v) k) is distinct from array['hash', 'of', 'part', 'seq', 'session', 'text', 'type'] then
      return 'fields';
    end if;
    if not public.live_whole(v->'of', 1, 342) then return 'bad of'; end if;
    if not public.live_whole(v->'part', 0, (v->>'of')::numeric - 1) then return 'bad part'; end if;
    if jsonb_typeof(v->'hash') is distinct from 'string' or (v->>'hash') !~ hash_re then return 'bad hash'; end if;
    if jsonb_typeof(v->'text') is distinct from 'string' or octet_length(v->>'text') > 196608 then return 'bad text'; end if;
    return null;
  end if;
  return 'unknown type';
end $$;

-- The `hash` of a kept piece's message (null if it has none). Server only.
create function public.live_hash_of(p_message text) returns text
language plpgsql immutable set search_path = '' as $$
begin
  return p_message::jsonb->>'hash';
exception when others then
  return null;
end $$;

-- live_step (as in 20261211120000_security_hunt_fixes.sql), after: the minute's cleanup, the piece checked whole
-- (bad), the pieces of one change sharing one hash (bad), and the room every live session together has (busy).
-- A broadcast piece is then counted as the most Realtime may keep of it ('echo').
alter function public.live_step(uuid, bigint, text) rename to live_step_kept;
create function public.live_step(p_session uuid, p_seq bigint, p_message text) returns jsonb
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
        if (public.live_all_bytes() + bytes + (case when broadcast then public.live_echo_bytes(bytes) else 0 end))
           > (public.live_guard_limits()->>'liveBytesAll')::bigint then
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

-- 3. The read caps, per person and per person in one session. Every answer counts at least readFloorBytes.
create or replace function public.live_may_read(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.live_me(p_session) is null
      or ((select coalesce(sum(u.bytes), 0) from public.live_usage u where u.user_id = auth.uid() and u.kind = 'read' and u.at > now() - interval '1 hour')
            < (public.live_guard_limits()->>'readBytesPerHour')::bigint
          and (select coalesce(sum(u.bytes), 0) from public.live_usage u where u.user_id = auth.uid() and u.kind = 'read' and u.at > now() - interval '1 day')
            < (public.live_guard_limits()->>'readBytesPerDay')::bigint
          and (select coalesce(sum(u.bytes), 0) from public.live_usage u where u.user_id = auth.uid() and u.session_id = p_session and u.kind = 'read'
               and u.at > now() - interval '1 hour') < (public.live_guard_limits()->>'readBytesPerHourPerSession')::bigint
          and (select coalesce(sum(u.bytes), 0) from public.live_usage u where u.user_id = auth.uid() and u.session_id = p_session and u.kind = 'read'
               and u.at > now() - interval '1 day') < (public.live_guard_limits()->>'readBytesPerDayPerSession')::bigint)
$$;

create or replace function public.live_since(p_session uuid, p_seq bigint, p_part integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  answer jsonb;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if not public.live_may_read(p_session) or (public.live_me(p_session) is not null and public.project_full()) then
    return jsonb_build_object('status', 'busy');
  end if;
  answer := public.live_since_core(p_session, p_seq, p_part);
  if answer->>'status' = 'ok' then
    insert into public.live_usage (session_id, user_id, kind, bytes)
    values (p_session, auth.uid(), 'read', greatest(octet_length(answer::text), (public.live_guard_limits()->>'readFloorBytes')::int));
  end if;
  return answer;
end $$;

create or replace function public.live_sync(p_session uuid, p_part integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  answer jsonb;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if not public.live_may_read(p_session) or (public.live_me(p_session) is not null and public.project_full()) then
    return jsonb_build_object('status', 'busy');
  end if;
  answer := public.live_sync_core(p_session, p_part);
  if answer->>'status' = 'ok' then
    insert into public.live_usage (session_id, user_id, kind, bytes)
    values (p_session, auth.uid(), 'read', greatest(octet_length(answer::text), (public.live_guard_limits()->>'readFloorBytes')::int));
  end if;
  return answer;
end $$;

-- 2. The pen: changes counted per member (busy past the cap: nothing changes, nothing is sent).
alter function public.live_pen(uuid, text, uuid) rename to live_pen_core;
create function public.live_pen(p_session uuid, p_action text, p_to uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mid uuid;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if public.live_on() and p_action in ('ask', 'cancel', 'give', 'take', 'release') then
    perform from public.live_sessions where id = p_session for update;
    if found then
      mid := public.live_me(p_session);
      if mid is not null and not public.live_rate(mid, 'penChanges') then
        return jsonb_build_object('status', 'busy');
      end if;
    end if;
  end if;
  return public.live_pen_core(p_session, p_action, p_to);
end $$;

-- 4, 5, 2. live_state as in 20261212200000_live_names.sql, counted per member; emails only to the starter; names
-- from display names only, else "Member #N".
create or replace function public.live_member_name(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select d.name from public.display_names d where d.user_id = p_user
$$;

create or replace function public.live_state(p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mid uuid;
  s public.live_sessions;
  starter boolean;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if not public.live_on() then
    return jsonb_build_object('status', 'off');
  end if;
  select * into s from public.live_sessions where id = p_session for update;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  perform public.live_let_lapsed_go(s.id);
  mid := public.live_me(s.id);
  if mid is null then
    return jsonb_build_object('status', 'not-member');
  end if;
  if not public.live_rate(mid, 'states') then
    return jsonb_build_object('status', 'busy');
  end if;
  select * into s from public.live_sessions where id = p_session;
  starter := s.owner_id = me;
  return jsonb_build_object('status', 'ok', 'session', s.id, 'topic', s.topic, 'design_name', s.design_name, 'me', mid,
    'owner', (select id from public.live_members where session_id = s.id and user_id = s.owner_id),
    'last_seq', s.last_seq, 'sync_seq', s.sync_seq, 'pen', public.live_pen_message(s.id),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id,
                  'name', coalesce(public.live_member_name(m.user_id), 'Member #' || (m.colour + 1)), 'colour', m.colour,
                  'online', m.seen_at >= now() - interval '15 seconds', 'joined_at', public.live_ms(m.joined_at))
                  || case when starter then jsonb_build_object('email', (select left(u.email, 254) from auth.users u where u.id = m.user_id))
                          else '{}'::jsonb end
                  order by m.joined_at, m.id), '[]'::jsonb)
                from public.live_members m
                where m.session_id = s.id and m.left_at is null and m.removed_at is null));
end $$;

-- 2, 1. live_join as in 20261211120000_security_hunt_fixes.sql: "full" past the project's ceiling, and the others
-- told at most noticesPerMinute times a minute per member.
create or replace function public.live_join(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.live_sessions;
  m public.live_members;
  c smallint;
  h bytea;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if not public.live_on() then
    return jsonb_build_object('status', 'off');
  end if;
  if public.account_held(me) then
    return jsonb_build_object('status', 'held');
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('status', 'gone');
  end if;
  perform public.live_cleanup();
  h := sha256(convert_to(p_token, 'UTF8'));
  select * into s from public.live_sessions where token_hash = h for update;
  if not found then
    select ls.* into s from public.live_old_tokens o join public.live_sessions ls on ls.id = o.session_id where o.token_hash = h for update of ls;
    if not found or not exists (select from public.live_members where session_id = s.id and user_id = me) then
      return jsonb_build_object('status', 'gone');
    end if;
  end if;
  select * into m from public.live_members where session_id = s.id and user_id = me;
  if found and m.removed_at is not null then
    return jsonb_build_object('status', 'removed');
  end if;
  if found and m.left_at is null then
    return jsonb_build_object('status', 'already', 'session', s.id, 'topic', s.topic, 'me', m.id);
  end if;
  if public.project_full() then
    return jsonb_build_object('status', 'full');
  end if;
  if (select count(*) from public.live_members where session_id = s.id and left_at is null and removed_at is null) >= 32 then
    return jsonb_build_object('status', 'full');
  end if;
  select min(x)::smallint into c from generate_series(0, 31) x
  where x not in (select colour from public.live_members where session_id = s.id and left_at is null and removed_at is null);
  if m.id is null then
    insert into public.live_members (session_id, user_id, colour) values (s.id, me, c) returning * into m;
  else
    update public.live_members set left_at = null, colour = c, joined_at = now(), seen_at = now(), asked_no = null where id = m.id returning * into m;
  end if;
  update public.live_sessions set last_active_at = now() where id = s.id;
  if public.live_rate(m.id, 'notices') then
    perform public.live_send(s.id, 'members', jsonb_build_object('session', s.id));
  end if;
  return jsonb_build_object('status', 'joined', 'session', s.id, 'topic', s.topic, 'me', m.id);
end $$;

-- As in 20261212180000_live_one_tab.sql, the takeover's notice counted like joining's.
create or replace function public.live_join(p_token text, p_tab uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  mid uuid;
  sid uuid;
  was uuid;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if p_tab is null then
    return jsonb_build_object('status', 'gone');
  end if;
  r := public.live_join(p_token);
  if r->>'status' not in ('joined', 'already') then
    return r;
  end if;
  mid := (r->>'me')::uuid;
  sid := (r->>'session')::uuid;
  -- (live_join holds the session's row locked until the end of this call.)
  select tab into was from public.live_members where id = mid;
  update public.live_members set tab = p_tab where id = mid;
  if r->>'status' = 'already' and was is not null and was <> p_tab then
    if (select pen_holder from public.live_sessions where id = sid) = mid then
      perform public.live_move_pen(sid, null);
    end if;
    update public.live_sessions set last_active_at = now() where id = sid;
    if public.live_rate(mid, 'notices') then
      perform public.live_send(sid, 'members', jsonb_build_object('session', sid));
    end if;
  end if;
  return r;
end $$;

-- 2. live_leave as in 20261210150000_live.sql: the pen is sent only when it changed (the leaver held it or was
-- asking), and the others are told at most noticesPerMinute times a minute. Leaving itself always works.
create or replace function public.live_leave(p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mid uuid;
  s public.live_sessions;
  asked boolean;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if not public.live_on() then
    return jsonb_build_object('status', 'off');
  end if;
  select * into s from public.live_sessions where id = p_session for update;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  perform public.live_let_lapsed_go(s.id);
  mid := public.live_me(s.id);
  if mid is null then
    return jsonb_build_object('status', 'not-member');
  end if;
  if s.owner_id = me then
    return jsonb_build_object('status', 'owner');
  end if;
  select asked_no is not null into asked from public.live_members where id = mid;
  update public.live_members set left_at = now(), asked_no = null where id = mid;
  if (select pen_holder from public.live_sessions where id = s.id) = mid then
    perform public.live_move_pen(s.id, null);
  elsif asked then
    update public.live_sessions set pen_rev = pen_rev + 1 where id = s.id;
    perform public.live_send(s.id, 'pen', public.live_pen_message(s.id));
  end if;
  if public.live_rate(mid, 'notices') then
    perform public.live_send(s.id, 'members', jsonb_build_object('session', s.id));
  end if;
  return jsonb_build_object('status', 'left');
end $$;

-- 9. live_start as in 20261211120000_security_hunt_fixes.sql, the name without control, invisible or
-- direction-changing characters, and no longer than the app reads (100 UTF-16 units).
create or replace function public.live_start(p_design_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  name text := btrim(regexp_replace(p_design_name,
    '[\u0001-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb]', '', 'g'));
begin
  if auth.uid() is not null and public.project_full() then
    return jsonb_build_object('status', 'full');
  end if;
  if name is not null and public.live_js_length(name) > 100 then
    return jsonb_build_object('status', 'bad');
  end if;
  return public.live_start_core(name);
end $$;

-- 8, and every new function closed; the browser's ones opened again (a new function is open to everyone at first).
revoke all on function
  public.live_rate(uuid, text), public.live_cleanup(), public.live_cleanup_now(), public.live_all_bytes(), public.live_echo_bytes(integer),
  public.live_js_length(text), public.live_whole(jsonb, numeric, numeric), public.live_words(jsonb, integer), public.live_piece_problem(text), public.live_hash_of(text),
  public.live_step_kept(uuid, bigint, text), public.live_step(uuid, bigint, text), public.live_pen_core(uuid, text, uuid), public.live_pen(uuid, text, uuid),
  public.live_start(text), public.live_join(text), public.live_state(uuid), public.live_leave(uuid)
from public, anon, authenticated;
grant execute on function public.live_cleanup(), public.live_cleanup_now() to service_role;
