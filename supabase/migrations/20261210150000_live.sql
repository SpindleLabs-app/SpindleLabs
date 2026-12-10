-- Live design, the server's half (LV1b, plan /mnt/project-files/live-collab/plan-lv.txt v2): one pen per design, and
-- everyone else in the session sees each change live and rebuilds it with their own kernel.
--
-- Supabase Realtime checks who may use a channel only when they join it, and a message sent between browsers carries no
-- proof of who sent it. So nothing that changes the design travels browser to browser: every step and every pen change
-- goes through the functions here, which check the pen and the step number in one transaction with the session's row
-- locked, keep the step in live_steps (for catching up after a dropped connection), then send it with realtime.send()
-- on the session's private steps topic `live:<topic>:steps`, which members may read and nobody may write. Pointers,
-- "look here" and presence (who is here) go browser to browser on `live:<topic>:air`, which members may read and write:
-- those are only ever drawn, never trusted for the design.
--
-- The rules of the pen are packages/live/src/rules.ts (PEN_CASES), shared with the browser's model; test_live.py runs
-- every one of those cases against live_pen and live_step. In short: a holder not heard from for more than 15 s loses
-- the pen first, inside every call, even a refused one; asking for a free pen gets it at once; the owner may always take
-- it back; someone who asked may take it once the holder has made no step for 60 s; steps are numbered 1, 2, 3... with
-- no gaps, and only the holder may send one.
--
-- A message's text is kept and sent exactly as the browser wrote it (never turned into jsonb and back, which would
-- reorder its keys and change the project text's hash). The sender and the time are the server's, sent beside it.
--
-- Nobody in a browser reads these tables: everything goes through the functions. People in a session see each other
-- only by a member id made for that session (live_members.id), never an account id or an email.
--
-- Gate: until the owner turns live design on for everyone (live_switch, off), only accounts on the testers list
-- (community_testers, the `?all` preview) get anything but "off". Anyone can type ?live; this is what actually opens it.
--
-- After pasting this in the SQL editor, Realtime's "Allow public access" must be turned OFF (Dashboard > Realtime >
-- Settings), or private channels aren't enforced. Nothing else in the app uses Realtime.
-- supabase/test/test_live.py checks every rule here on a real PostgreSQL (with a stand-in for the realtime schema).

create table public.live_switch (
  id boolean primary key default true check (id),
  live_on boolean not null default false
);
insert into public.live_switch (id) values (true);
revoke all on public.live_switch from anon, authenticated;
alter table public.live_switch enable row level security;

create table public.live_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  design_name text not null check (char_length(design_name) between 1 and 100),
  -- The channel name's random part (122 random bits). Changed when someone is removed, so their open connection, whose
  -- permission Realtime keeps until their sign-in token runs out, hears nothing more.
  topic text not null unique check (topic ~ '^[0-9a-f]{32}$'),
  -- SHA-256 of the join link's token (the token itself is never kept).
  token_hash bytea not null unique,
  -- The pen: a member id (live_members.id), or null when nobody holds it.
  pen_holder uuid,
  pen_since timestamptz not null default now(),
  holder_seen_at timestamptz not null default now(),
  pen_rev bigint not null default 1,
  ask_counter bigint not null default 0,
  last_seq bigint not null default 0,
  last_step_at timestamptz,
  -- The last complete copy of the whole project (sent as chunks at the current step number): where a person joining,
  -- or one too far behind, starts from. Null until the owner's first copy has arrived.
  sync_seq bigint,
  sync_hash text,
  started_at timestamptz not null default now(),
  last_active_at timestamptz not null default now()
);
create index live_sessions_owner on public.live_sessions (owner_id);
create index live_sessions_active on public.live_sessions (last_active_at);

create table public.live_members (
  -- The person's id inside this session: what the others see (pen holder, asks, step authors, presence).
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.live_sessions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  colour smallint not null check (colour between 0 and 31),
  joined_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  -- Place in the queue of people asking for the pen (the session's ask_counter when they asked), or null.
  asked_no bigint,
  left_at timestamptz,
  removed_at timestamptz,
  unique (session_id, user_id)
);
create index live_members_user on public.live_members (user_id);
alter table public.live_sessions add constraint live_sessions_pen_holder_fkey foreign key (pen_holder) references public.live_members (id) on delete set null;

-- Accepted steps, and the pieces (chunks) of a change too big for one step; a step is part 0 of 1.
create table public.live_steps (
  session_id uuid not null references public.live_sessions (id) on delete cascade,
  seq bigint not null check (seq >= 1),
  part integer not null check (part >= 0),
  "of" integer not null check ("of" between 1 and 342 and part < "of"),
  kind text not null check (kind in ('step', 'chunk')),
  author uuid not null,
  message text not null,
  at timestamptz not null default now(),
  primary key (session_id, seq, part)
);

-- Copies of the whole project, in chunks: the complete one (live_sessions.sync_seq/sync_hash) and one on its way.
create table public.live_sync_parts (
  session_id uuid not null references public.live_sessions (id) on delete cascade,
  seq bigint not null check (seq >= 0),
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  part integer not null check (part >= 0),
  "of" integer not null check ("of" between 1 and 342 and part < "of"),
  message text not null,
  at timestamptz not null default now(),
  primary key (session_id, seq, hash, part)
);

-- What each session sent and each person started, for the rate and size caps; rows a day old are forgotten.
create table public.live_usage (
  id uuid primary key default gen_random_uuid(),
  session_id uuid,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('start', 'send')),
  bytes integer not null default 0,
  at timestamptz not null default now()
);
create index live_usage_session on public.live_usage (session_id, at);
create index live_usage_user on public.live_usage (user_id, kind, at);
create index live_usage_at on public.live_usage (at);

revoke all on public.live_sessions, public.live_members, public.live_steps, public.live_sync_parts, public.live_usage from anon, authenticated;
alter table public.live_sessions enable row level security;
alter table public.live_members enable row level security;
alter table public.live_steps enable row level security;
alter table public.live_sync_parts enable row level security;
alter table public.live_usage enable row level security;
-- No policies: only the functions below and the owner touch them.

-- The limits (times in milliseconds, sizes in UTF-8 bytes). releaseMs, idleOfferMs, stepBytes, chunksMax, membersMax,
-- stepsPerSecond and stepsPerHour are packages/live/src/rules.ts's LIVE_LIMITS (test_live.py keeps them equal).
create function public.live_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'releaseMs', 15000,             -- a holder not heard from for longer than this loses the pen
    'idleOfferMs', 60000,           -- an asker may take the pen from a holder who made no step for this long
    'stepBytes', 204800,            -- largest step or chunk message (200 KB)
    'chunksMax', 342,               -- most chunks in one copy of the project
    'membersMax', 32,               -- most people in a session at once, the owner included
    'stepsPerSecond', 10,           -- messages (steps and chunks) a session may send per second
    'stepsPerHour', 2000,           -- and per hour
    'bytesPerHour', 104857600,      -- and bytes per hour (100 MB)
    'stepBytesBeforeSync', 20971520,-- steps kept since the last full copy before a new copy is needed (20 MB)
    'answerBytes', 2097152,         -- most message bytes in one catch-up answer (2 MB)
    'envelopeBytes', 245760,        -- a broadcast bigger than this says "fetch it" instead (Realtime's Free cap is 256 KB)
    'openSessions', 3,              -- sessions one person may have going at once
    'startsPerDay', 30,             -- sessions one person may start a day
    'idleHours', 24,                -- a session nobody has touched for this long is deleted
    'nameChars', 100                -- longest design name
  )
$$;

-- On for everyone once the owner turns the switch on; until then only for a tester asking.
create function public.live_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select live_on from public.live_switch where id), false)
    or exists (select from public.community_testers where user_id = auth.uid())
$$;

create function public.live_ms(t timestamptz) returns bigint
language sql immutable set search_path = '' as $$
  select floor(extract(epoch from t) * 1000)::bigint
$$;

-- Who may join a session's channel (Realtime asks this through the policies below when someone subscribes): a member of
-- a live session, on its steps topic only to listen, on its air topic to listen and send.
create function public.live_may_join(p_topic text, p_extension text, p_write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_topic is not null and p_extension in ('broadcast', 'presence') and public.live_on()
    and exists (
      select from public.live_sessions s join public.live_members m on m.session_id = s.id
      where m.user_id = auth.uid() and m.left_at is null and m.removed_at is null
        and (p_topic = 'live:' || s.topic || ':air' or (not p_write and p_topic = 'live:' || s.topic || ':steps')))
$$;

create policy "live members listen" on realtime.messages for select to authenticated
  using (public.live_may_join((select realtime.topic()), realtime.messages.extension, false));
create policy "live members send on air" on realtime.messages for insert to authenticated
  with check (public.live_may_join((select realtime.topic()), realtime.messages.extension, true));

-- Sends `payload` as `event` on the session's steps topic (private: only members can hear it).
create function public.live_send(p_session uuid, p_event text, p_payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(p_payload, p_event, 'live:' || (select topic from public.live_sessions where id = p_session) || ':steps', true);
end $$;

-- The pen as the browsers see it (packages/live PenMessage).
create function public.live_pen_message(p_session uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('type', 'pen', 'session', s.id, 'rev', s.pen_rev, 'holder', s.pen_holder, 'since', public.live_ms(s.pen_since),
    'asks', coalesce((select jsonb_agg(m.id order by m.asked_no) from public.live_members m
                      where m.session_id = s.id and m.asked_no is not null and m.left_at is null and m.removed_at is null), '[]'::jsonb))
  from public.live_sessions s where s.id = p_session
$$;

-- The pen moves to `p_holder` (a member id, or null to let it go): a new rev, the new holder's ask gone, a half-sent
-- big change thrown away (only its sender could finish it), and everyone told.
create function public.live_move_pen(p_session uuid, p_holder uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.live_sessions set pen_holder = p_holder, pen_since = now(), pen_rev = pen_rev + 1,
    holder_seen_at = case when p_holder is null then holder_seen_at else now() end
  where id = p_session;
  if p_holder is not null then
    update public.live_members set asked_no = null where id = p_holder;
  end if;
  delete from public.live_steps st using public.live_sessions s where st.session_id = p_session and s.id = p_session and st.seq > s.last_seq;
  perform public.live_send(p_session, 'pen', public.live_pen_message(p_session));
end $$;

-- A holder not heard from for more than releaseMs loses the pen. Every call runs this first, with the row locked.
create function public.live_let_lapsed_go(p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select from public.live_sessions where id = p_session and pen_holder is not null and holder_seen_at < now() - interval '15 seconds') then
    perform public.live_move_pen(p_session, null);
  end if;
end $$;

-- The caller's membership row in a session (active only), or null.
create function public.live_me(p_session uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.live_members where session_id = p_session and user_id = auth.uid() and left_at is null and removed_at is null
$$;

-- Deletes sessions nobody has touched for idleHours, and usage a day old. Run by starting and joining.
create function public.live_cleanup() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.live_sessions where last_active_at < now() - interval '24 hours';
  delete from public.live_usage where at < now() - interval '1 day';
end $$;

-- Starts a session for one design. The starter owns it, is its first member and holds the pen; their browser then sends
-- the whole project as chunks at step 0 (live_step), which is where everyone joining starts from.
create function public.live_start(p_design_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  sid uuid;
  mid uuid;
  t text := replace(gen_random_uuid()::text, '-', '');
  tok text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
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
  if p_design_name is null or char_length(btrim(p_design_name)) = 0 or char_length(p_design_name) > 100 then
    return jsonb_build_object('status', 'bad');
  end if;
  perform public.live_cleanup();
  -- One at a time per person, so two starts at once can't pass the caps.
  perform from public.profiles where id = me for update;
  if (select count(*) from public.live_sessions where owner_id = me) >= 3 then
    return jsonb_build_object('status', 'full');
  end if;
  if (select count(*) from public.live_usage where user_id = me and kind = 'start' and at > now() - interval '1 day') >= 30 then
    return jsonb_build_object('status', 'daily');
  end if;
  insert into public.live_sessions (owner_id, design_name, topic, token_hash) values (me, p_design_name, t, sha256(convert_to(tok, 'UTF8'))) returning id into sid;
  insert into public.live_members (session_id, user_id, colour) values (sid, me, 0) returning id into mid;
  update public.live_sessions set pen_holder = mid where id = sid;
  insert into public.live_usage (session_id, user_id, kind) values (sid, me, 'start');
  return jsonb_build_object('status', 'started', 'session', sid, 'topic', t, 'token', tok, 'me', mid);
end $$;

-- Joins the session a link's token belongs to (or comes back to it after leaving).
create function public.live_join(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.live_sessions;
  m public.live_members;
  c smallint;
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
  select * into s from public.live_sessions where token_hash = sha256(convert_to(p_token, 'UTF8')) for update;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  select * into m from public.live_members where session_id = s.id and user_id = me;
  if found and m.removed_at is not null then
    return jsonb_build_object('status', 'removed');
  end if;
  if found and m.left_at is null then
    return jsonb_build_object('status', 'already', 'session', s.id, 'topic', s.topic, 'me', m.id);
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
  perform public.live_send(s.id, 'members', jsonb_build_object('session', s.id));
  return jsonb_build_object('status', 'joined', 'session', s.id, 'topic', s.topic, 'me', m.id);
end $$;

-- Everything a member's browser needs to draw the session: the topic, the pen, the people (by member id, display name
-- and colour; never an account id), where the step numbers stand and the last full copy.
create function public.live_state(p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mid uuid;
  s public.live_sessions;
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
  select * into s from public.live_sessions where id = p_session;
  return jsonb_build_object('status', 'ok', 'session', s.id, 'topic', s.topic, 'design_name', s.design_name, 'me', mid,
    'owner', (select id from public.live_members where session_id = s.id and user_id = s.owner_id),
    'last_seq', s.last_seq, 'sync_seq', s.sync_seq, 'pen', public.live_pen_message(s.id),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', d.name, 'colour', m.colour,
                  'online', m.seen_at >= now() - interval '15 seconds', 'joined_at', public.live_ms(m.joined_at)) order by m.joined_at, m.id), '[]'::jsonb)
                from public.live_members m left join public.display_names d on d.user_id = m.user_id
                where m.session_id = s.id and m.left_at is null and m.removed_at is null));
end $$;

-- The pen: ask, cancel (stop asking), give (to a member id), take, release, touch (the holder's heartbeat, sent every
-- 5 s by every member's browser: it also says the member is online). Answers {status, pen}: status is ok, or the
-- refusal (not-member, not-holder, already-holder, bad-receiver, holder-busy), or bad, gone, off.
create function public.live_pen(p_session uuid, p_action text, p_to uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mid uuid;
  s public.live_sessions;
  why text;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if not public.live_on() then
    return jsonb_build_object('status', 'off');
  end if;
  if p_action is null or p_action not in ('ask', 'cancel', 'give', 'take', 'release', 'touch') then
    return jsonb_build_object('status', 'bad');
  end if;
  select * into s from public.live_sessions where id = p_session for update;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  perform public.live_let_lapsed_go(s.id);
  select * into s from public.live_sessions where id = p_session;
  mid := public.live_me(s.id);
  if mid is null then
    why := 'not-member';
  elsif p_action = 'touch' then
    update public.live_members set seen_at = now() where id = mid and seen_at < now() - interval '1 second';
    if s.pen_holder = mid then
      update public.live_sessions set holder_seen_at = now() where id = s.id;
    end if;
  elsif p_action = 'ask' then
    if s.pen_holder = mid then
      why := 'already-holder';
    elsif s.pen_holder is null then
      perform public.live_move_pen(s.id, mid);
    else
      update public.live_sessions set ask_counter = ask_counter + 1 where id = s.id returning ask_counter into s.ask_counter;
      update public.live_members set asked_no = s.ask_counter where id = mid and asked_no is null;
      if found then
        update public.live_sessions set pen_rev = pen_rev + 1 where id = s.id;
        perform public.live_send(s.id, 'pen', public.live_pen_message(s.id));
      end if;
    end if;
  elsif p_action = 'cancel' then
    update public.live_members set asked_no = null where id = mid and asked_no is not null;
    if found then
      update public.live_sessions set pen_rev = pen_rev + 1 where id = s.id;
      perform public.live_send(s.id, 'pen', public.live_pen_message(s.id));
    end if;
  elsif p_action = 'give' then
    if s.pen_holder is distinct from mid then
      why := 'not-holder';
    elsif p_to is null or p_to = mid or not exists (select from public.live_members where id = p_to and session_id = s.id and left_at is null and removed_at is null) then
      why := 'bad-receiver';
    else
      perform public.live_move_pen(s.id, p_to);
    end if;
  elsif p_action = 'take' then
    if s.pen_holder = mid then
      why := 'already-holder';
    elsif s.pen_holder is null or s.owner_id = me
       or ((select asked_no from public.live_members where id = mid) is not null
           and greatest(s.pen_since, coalesce(s.last_step_at, s.pen_since)) <= now() - interval '60 seconds') then
      perform public.live_move_pen(s.id, mid);
    else
      why := 'holder-busy';
    end if;
  elsif p_action = 'release' then
    if s.pen_holder is distinct from mid then
      why := 'not-holder';
    else
      perform public.live_move_pen(s.id, null);
    end if;
  end if;
  if mid is not null then
    update public.live_sessions set last_active_at = now() where id = s.id;
  end if;
  return jsonb_build_object('status', coalesce(why, 'ok'), 'pen', public.live_pen_message(s.id));
end $$;

-- Takes one message (a step, or a chunk) from the pen holder. `p_message` is the message's JSON text as the browser
-- wrote it (packages/live messages.ts); its `session` and `seq` must match. A step must be number last_seq + 1. A chunk
-- numbered last_seq + 1 is a piece of a change too big for one step (pieces in order; the change counts once the last
-- arrives); a chunk numbered last_seq is a piece of a full copy of the project as it stands, which, once complete,
-- becomes where people joining start from (steps before it are then let go).
-- Answers {status}: sent (with seq, part, at), or not-member, not-holder, bad-seq, bad-part, too-big, bad, busy
-- (a rate cap: try again shortly), sync-needed (send a full copy first), gone, off.
create function public.live_step(p_session uuid, p_seq bigint, p_message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mid uuid;
  s public.live_sessions;
  v jsonb;
  msg_kind text;
  n_part int := 0;
  n_of int := 1;
  h text;
  bytes int;
  have int;
  envelope jsonb;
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
  select * into s from public.live_sessions where id = p_session;
  mid := public.live_me(s.id);
  if mid is null then
    return jsonb_build_object('status', 'not-member');
  end if;
  if s.pen_holder is distinct from mid then
    return jsonb_build_object('status', 'not-holder');
  end if;
  bytes := octet_length(p_message);
  if bytes is null then
    return jsonb_build_object('status', 'bad');
  end if;
  if bytes > 204800 then
    return jsonb_build_object('status', 'too-big');
  end if;
  begin
    v := p_message::jsonb;
  exception when others then
    return jsonb_build_object('status', 'bad');
  end;
  if jsonb_typeof(v) <> 'object' or v->>'session' is distinct from s.id::text or jsonb_typeof(v->'seq') <> 'number'
     or (v->>'seq') !~ '^[0-9]{1,15}$' or (v->>'seq')::bigint <> p_seq then
    return jsonb_build_object('status', 'bad');
  end if;
  msg_kind := v->>'type';
  if msg_kind = 'chunk' then
    if jsonb_typeof(v->'part') <> 'number' or jsonb_typeof(v->'of') <> 'number' or (v->>'part') !~ '^[0-9]{1,3}$' or (v->>'of') !~ '^[0-9]{1,3}$'
       or (v->>'hash') is null or (v->>'hash') !~ '^[0-9a-f]{64}$' then
      return jsonb_build_object('status', 'bad');
    end if;
    n_part := (v->>'part')::int;
    n_of := (v->>'of')::int;
    h := v->>'hash';
    if n_of < 1 or n_of > 342 or n_part >= n_of then
      return jsonb_build_object('status', 'bad');
    end if;
  elsif msg_kind is distinct from 'step' then
    return jsonb_build_object('status', 'bad');
  end if;
  -- The number. A step or a big change's chunk: the next one. A copy's chunk: the current one.
  if msg_kind = 'step' or p_seq <> s.last_seq then
    if p_seq <> s.last_seq + 1 then
      return jsonb_build_object('status', 'bad-seq');
    end if;
    select count(*)::int into have from public.live_steps where session_id = s.id and seq = p_seq;
    if msg_kind = 'step' and have > 0 then
      return jsonb_build_object('status', 'bad-seq');
    end if;
    if msg_kind = 'chunk' and (n_part <> have or exists (select from public.live_steps where session_id = s.id and seq = p_seq and "of" <> n_of)) then
      return jsonb_build_object('status', 'bad-part');
    end if;
    if s.sync_seq is null then
      return jsonb_build_object('status', 'sync-needed');
    end if;
    if (select coalesce(sum(octet_length(message)), 0) from public.live_steps where session_id = s.id) + bytes > 20971520 then
      return jsonb_build_object('status', 'sync-needed');
    end if;
  else
    -- A copy's chunk: part 0 starts a new copy (replacing one half-sent); later parts follow the one on its way.
    if n_part = 0 then
      delete from public.live_sync_parts where session_id = s.id and (seq, hash) is distinct from (s.sync_seq, s.sync_hash);
    else
      select count(*)::int into have from public.live_sync_parts where session_id = s.id and seq = p_seq and hash = h and "of" = n_of
        and (seq, hash) is distinct from (s.sync_seq, s.sync_hash);
      if n_part <> have or have = 0 then
        return jsonb_build_object('status', 'bad-part');
      end if;
    end if;
  end if;
  -- The caps, per session: messages per second and per hour, and bytes per hour.
  if (select count(*) from public.live_usage where session_id = s.id and kind = 'send' and at > now() - interval '1 second') >= 10
     or (select count(*) from public.live_usage where session_id = s.id and kind = 'send' and at > now() - interval '1 hour') >= 2000
     or (select coalesce(sum(u.bytes), 0) from public.live_usage u where u.session_id = s.id and u.kind = 'send' and u.at > now() - interval '1 hour') + bytes > 104857600 then
    return jsonb_build_object('status', 'busy');
  end if;
  insert into public.live_usage (session_id, user_id, kind, bytes) values (s.id, me, 'send', bytes);
  update public.live_sessions set holder_seen_at = now(), last_active_at = now() where id = s.id;
  if msg_kind = 'chunk' and p_seq = s.last_seq then
    insert into public.live_sync_parts (session_id, seq, hash, part, "of", message) values (s.id, p_seq, h, n_part, n_of, p_message)
      on conflict (session_id, seq, hash, part) do nothing;
    if n_part = n_of - 1 then
      -- The copy is complete: it is where people start from now; the old copy and the steps it covers go.
      update public.live_sessions set sync_seq = p_seq, sync_hash = h where id = s.id;
      delete from public.live_sync_parts where session_id = s.id and (seq, hash) is distinct from (p_seq, h);
      delete from public.live_steps where session_id = s.id and seq <= p_seq;
      perform public.live_send(s.id, 'synced', jsonb_build_object('session', s.id, 'seq', p_seq));
    end if;
    return jsonb_build_object('status', 'sent', 'seq', p_seq, 'part', n_part, 'at', public.live_ms(now()));
  end if;
  insert into public.live_steps (session_id, seq, part, "of", kind, author, message) values (s.id, p_seq, n_part, n_of, msg_kind, mid, p_message);
  if n_part = n_of - 1 then
    update public.live_sessions set last_seq = p_seq, last_step_at = now() where id = s.id;
  end if;
  envelope := jsonb_build_object('session', s.id, 'seq', p_seq, 'part', n_part, 'of', n_of, 'author', mid, 'at', public.live_ms(now()), 'message', p_message);
  if octet_length(envelope::text) > 245760 then
    envelope := (envelope - 'message') || jsonb_build_object('fetch', true);
  end if;
  perform public.live_send(s.id, 'step', envelope);
  return jsonb_build_object('status', 'sent', 'seq', p_seq, 'part', n_part, 'at', public.live_ms(now()));
end $$;

-- Catching up: the accepted steps and chunks from (p_seq, p_part) on, in order, at most answerBytes of messages in one
-- answer (always at least one), with `next` saying where to carry on. `sync` when the steps from there have been let
-- go (a full copy covers them): fetch the copy with live_sync instead.
create function public.live_since(p_session uuid, p_seq bigint, p_part integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.live_sessions;
  r record;
  rows jsonb := '[]'::jsonb;
  total bigint := 0;
  nxt jsonb := null;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if not public.live_on() then
    return jsonb_build_object('status', 'off');
  end if;
  select * into s from public.live_sessions where id = p_session;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  if public.live_me(s.id) is null then
    return jsonb_build_object('status', 'not-member');
  end if;
  if p_seq is null or p_seq < 1 or p_part is null or p_part < 0 then
    return jsonb_build_object('status', 'bad');
  end if;
  if p_seq <= s.last_seq and not exists (select from public.live_steps where session_id = s.id and seq = p_seq and part = 0) then
    return jsonb_build_object('status', 'sync', 'last_seq', s.last_seq, 'sync_seq', s.sync_seq);
  end if;
  for r in select st.seq, st.part, st."of", st.author, st.at, st.message from public.live_steps st
           where st.session_id = s.id and st.seq <= s.last_seq and (st.seq, st.part) >= (p_seq, p_part) order by st.seq, st.part loop
    if total > 0 and total + octet_length(r.message) > 2097152 then
      nxt := jsonb_build_object('seq', r.seq, 'part', r.part);
      exit;
    end if;
    total := total + octet_length(r.message);
    rows := rows || jsonb_build_object('seq', r.seq, 'part', r.part, 'of', r."of", 'author', r.author, 'at', public.live_ms(r.at), 'message', r.message);
  end loop;
  return jsonb_build_object('status', 'ok', 'last_seq', s.last_seq, 'steps', rows, 'next', nxt);
end $$;

-- The last complete copy of the project, from piece p_part on (at most answerBytes, at least one piece). `none` until
-- the owner's first copy has arrived (a `synced` message says when). Its seq says which step it is the project after;
-- carry on with live_since(seq + 1). If `hash` changes between pages, a newer copy replaced it: start again.
create function public.live_sync(p_session uuid, p_part integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.live_sessions;
  r record;
  rows jsonb := '[]'::jsonb;
  total bigint := 0;
  nxt integer := null;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if not public.live_on() then
    return jsonb_build_object('status', 'off');
  end if;
  select * into s from public.live_sessions where id = p_session;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  if public.live_me(s.id) is null then
    return jsonb_build_object('status', 'not-member');
  end if;
  if s.sync_seq is null then
    return jsonb_build_object('status', 'none');
  end if;
  if p_part is null or p_part < 0 then
    return jsonb_build_object('status', 'bad');
  end if;
  for r in select part, message from public.live_sync_parts where session_id = s.id and seq = s.sync_seq and hash = s.sync_hash and part >= p_part order by part loop
    if total > 0 and total + octet_length(r.message) > 2097152 then
      nxt := r.part;
      exit;
    end if;
    total := total + octet_length(r.message);
    rows := rows || jsonb_build_object('part', r.part, 'message', r.message);
  end loop;
  return jsonb_build_object('status', 'ok', 'seq', s.sync_seq, 'hash', s.sync_hash,
    'of', (select "of" from public.live_sync_parts where session_id = s.id and seq = s.sync_seq and hash = s.sync_hash limit 1),
    'parts', rows, 'next', nxt);
end $$;

-- Leaves a session (not the owner: they stop it). Their pen and ask go; the link brings them back.
create function public.live_leave(p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mid uuid;
  s public.live_sessions;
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
  update public.live_members set left_at = now(), asked_no = null where id = mid;
  if (select pen_holder from public.live_sessions where id = s.id) = mid then
    perform public.live_move_pen(s.id, null);
  else
    update public.live_sessions set pen_rev = pen_rev + 1 where id = s.id;
    perform public.live_send(s.id, 'pen', public.live_pen_message(s.id));
  end if;
  perform public.live_send(s.id, 'members', jsonb_build_object('session', s.id));
  return jsonb_build_object('status', 'left');
end $$;

-- The owner removes a member (by member id). They can't come back by the link; the session moves to a new topic so
-- their open connection hears nothing more, and everyone else is told to fetch the new one (live_state).
create function public.live_remove(p_session uuid, p_member uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.live_sessions;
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
  if s.owner_id is distinct from me or public.live_me(s.id) is null then
    return jsonb_build_object('status', 'not-owner');
  end if;
  if p_member is null or p_member = public.live_me(s.id)
     or not exists (select from public.live_members where id = p_member and session_id = s.id and removed_at is null) then
    return jsonb_build_object('status', 'bad');
  end if;
  update public.live_members set removed_at = now(), asked_no = null where id = p_member;
  perform public.live_send(s.id, 'moved', jsonb_build_object('session', s.id));
  update public.live_sessions set topic = replace(gen_random_uuid()::text, '-', ''), last_active_at = now() where id = s.id;
  if (select pen_holder from public.live_sessions where id = s.id) = p_member then
    perform public.live_move_pen(s.id, null);
  end if;
  return jsonb_build_object('status', 'removed');
end $$;

-- The owner ends the session: everyone is told, and every step, copy and membership is deleted at once.
create function public.live_stop(p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.live_sessions;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  select * into s from public.live_sessions where id = p_session for update;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  if s.owner_id is distinct from me then
    return jsonb_build_object('status', 'not-owner');
  end if;
  perform public.live_send(s.id, 'ended', jsonb_build_object('session', s.id));
  delete from public.live_sessions where id = s.id;
  return jsonb_build_object('status', 'stopped');
end $$;

-- Download my data: the sessions the person is in (live or left), never anyone else's account.
create function public.my_data_part_live() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('live_sessions', (select coalesce(jsonb_agg(jsonb_build_object('design_name', s.design_name, 'started_at', s.started_at,
      'owner', s.owner_id = m.user_id, 'joined_at', m.joined_at, 'left_at', m.left_at, 'removed_at', m.removed_at,
      'steps_by_me', (select count(*) from public.live_steps st where st.session_id = s.id and st.author = m.id)) order by s.started_at), '[]'::jsonb)
    from public.live_members m join public.live_sessions s on s.id = m.session_id where m.user_id = auth.uid()))
$$;

revoke all on function public.live_limits(), public.live_on(), public.live_ms(timestamptz), public.live_may_join(text, text, boolean),
  public.live_send(uuid, text, jsonb), public.live_pen_message(uuid), public.live_move_pen(uuid, uuid), public.live_let_lapsed_go(uuid),
  public.live_me(uuid), public.live_cleanup(), public.live_start(text), public.live_join(text), public.live_state(uuid),
  public.live_pen(uuid, text, uuid), public.live_step(uuid, bigint, text), public.live_since(uuid, bigint, integer),
  public.live_sync(uuid, integer), public.live_leave(uuid), public.live_remove(uuid, uuid), public.live_stop(uuid),
  public.my_data_part_live() from public, anon, authenticated;
-- live_may_join is what the realtime policies ask, as the person subscribing.
grant execute on function public.live_limits(), public.live_may_join(text, text, boolean), public.live_start(text), public.live_join(text),
  public.live_state(uuid), public.live_pen(uuid, text, uuid), public.live_step(uuid, bigint, text), public.live_since(uuid, bigint, integer),
  public.live_sync(uuid, integer), public.live_leave(uuid), public.live_remove(uuid, uuid), public.live_stop(uuid) to authenticated;
grant execute on function public.live_cleanup() to service_role;
