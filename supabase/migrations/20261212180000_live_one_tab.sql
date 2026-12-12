-- Live design, one tab per person (LV2d2, Ben's two-account check, 12 Dec 2026). Run after 20261210150000_live.sql,
-- 20261211010000_live_big_change.sql and 20261211120000_security_hunt_fixes.sql.
--
-- A person is one member of a session (live_members is unique on session and account), so the same account joining
-- from a second tab or browser became the SAME member twice: both pages took the same pen, sent steps with the same
-- numbers and showed one person twice. Ben found it "fully weird" and asked for it to be stopped.
--
-- Now the newest page wins. Each page makes a random tab id (kept for the tab's life, so a reload is the same tab) and
-- sends it with every call that changes something or reads the people: live_start, live_join, live_state, live_pen,
-- live_step and live_leave each get a version with p_tab. Starting and joining record the tab on the member's row (a row
-- with no tab yet just takes it); when joining replaces another tab,
-- the pen is let go if that member held it (the new page has not got the session's design yet: holding at once would
-- send whatever it had open) and everyone is told "members", so the old page reads live_state and hears "other-tab".
-- From then on any call from the old tab answers "other-tab" and changes nothing. The versions without p_tab stay as
-- they are, for an app page loaded before this: a row whose tab is null is anyone's.
--
-- Realtime's channel checks (live_may_join) are unchanged: a page that lost its turn may still hear the session until
-- it closes itself, which it does on "other-tab" with plain words.

alter table public.live_members add column tab uuid;

-- True unless the caller is an active member of the session whose kept tab is another one. Not a member, or no tab kept
-- (joined by an older app): true, and the function called next answers as it always has.
create function public.live_tab_ok(p_session uuid, p_tab uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.tab is null or m.tab = p_tab from public.live_members m
                   where m.session_id = p_session and m.user_id = auth.uid() and m.left_at is null and m.removed_at is null), true)
$$;

create function public.live_join(p_token text, p_tab uuid) returns jsonb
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
    perform public.live_send(sid, 'members', jsonb_build_object('session', sid));
  end if;
  return r;
end $$;

create function public.live_start(p_design_name text, p_tab uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if p_tab is null then
    return jsonb_build_object('status', 'bad');
  end if;
  r := public.live_start(p_design_name);
  if r->>'status' = 'started' then
    update public.live_members set tab = p_tab where id = (r->>'me')::uuid;
  end if;
  return r;
end $$;

create function public.live_state(p_session uuid, p_tab uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if not public.live_tab_ok(p_session, p_tab) then
    return jsonb_build_object('status', 'other-tab');
  end if;
  return public.live_state(p_session);
end $$;

create function public.live_pen(p_session uuid, p_action text, p_to uuid, p_tab uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if not public.live_tab_ok(p_session, p_tab) then
    return jsonb_build_object('status', 'other-tab');
  end if;
  return public.live_pen(p_session, p_action, p_to);
end $$;

create function public.live_step(p_session uuid, p_seq bigint, p_message text, p_tab uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if not public.live_tab_ok(p_session, p_tab) then
    return jsonb_build_object('status', 'other-tab');
  end if;
  return public.live_step(p_session, p_seq, p_message);
end $$;

create function public.live_leave(p_session uuid, p_tab uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if not public.live_tab_ok(p_session, p_tab) then
    return jsonb_build_object('status', 'other-tab');
  end if;
  return public.live_leave(p_session);
end $$;

revoke all on function public.live_tab_ok(uuid, uuid), public.live_start(text, uuid), public.live_join(text, uuid), public.live_state(uuid, uuid),
  public.live_pen(uuid, text, uuid, uuid), public.live_step(uuid, bigint, text, uuid), public.live_leave(uuid, uuid)
from public, anon, authenticated;
grant execute on function public.live_start(text, uuid), public.live_join(text, uuid), public.live_state(uuid, uuid), public.live_pen(uuid, text, uuid, uuid),
  public.live_step(uuid, bigint, text, uuid), public.live_leave(uuid, uuid) to authenticated;
