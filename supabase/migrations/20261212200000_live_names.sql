-- Live design names (live, 12 Dec, Ben's test with a second account): the people in a session were shown by display
-- name only, so someone who never chose one showed as "Someone" with a "?" (and "Someone asks for the pen"), though
-- their own page called them by their sign-in name. Now:
-- - live_member_name(user): the display name, or else the first word of the sign-in name (full_name, else name, as the
--   app shows the person their own name: packages/account session.ts), with control and direction-changing characters
--   dropped, at most 60 characters (the app's limit for a member's name); null when there is neither.
-- - live_state's members carry `email`: the sign-in email, shown only when someone presses a name (Ben: "if you click
--   on the highlighted display name it shows their email"). Only members of the session read live_state (not-member
--   otherwise), so an email reaches only people in the same session, who came in by the starter's link. Apps from
--   before this file refuse a member with an unknown key, so the app that reads `email` (it also reads members without
--   it) goes live first; this file is pasted after it.
-- Server only: live_member_name is called only inside live_state. supabase/test/test_live_names.py checks all of this.

create function public.live_member_name(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select d.name from public.display_names d where d.user_id = p_user),
    (select nullif(left((regexp_match(regexp_replace(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', ''),
              '[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]', '', 'g'), '^\s*(\S+)'))[1], 60), '')
       from auth.users u where u.id = p_user));
$$;
revoke all on function public.live_member_name(uuid) from public, anon, authenticated;

create or replace function public.live_state(p_session uuid) returns jsonb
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
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', public.live_member_name(m.user_id), 'colour', m.colour,
                  'online', m.seen_at >= now() - interval '15 seconds', 'joined_at', public.live_ms(m.joined_at),
                  'email', (select left(u.email, 254) from auth.users u where u.id = m.user_id)) order by m.joined_at, m.id), '[]'::jsonb)
                from public.live_members m
                where m.session_id = s.id and m.left_at is null and m.removed_at is null));
end $$;
