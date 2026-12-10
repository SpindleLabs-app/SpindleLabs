-- Live design, LV1c follow-up to 20261210150000_live.sql: a big change (sent as chunks numbered last_seq + 1) over
-- 20 MB could never be accepted. The 20 MB rule ("steps kept since the last full copy; past it, send a new copy")
-- counted the change's own half-sent chunks, and a new copy doesn't let those go (they belong to the next step), so
-- the holder was told "sync-needed" for ever. Now the rule counts only whole steps (seq up to last_seq); the change on
-- its way is still capped by the size of a whole project (342 chunks) and the hourly byte cap. Only that one line of
-- live_step changes; everything else is as in 20261210150000_live.sql. Paste after it (or with it, after it).
create or replace function public.live_step(p_session uuid, p_seq bigint, p_message text) returns jsonb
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
    if (select coalesce(sum(octet_length(message)), 0) from public.live_steps where session_id = s.id and seq <= s.last_seq) + bytes > 20971520 then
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
