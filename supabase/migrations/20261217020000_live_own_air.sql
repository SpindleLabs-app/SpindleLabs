-- Live design, LV7c (security hunt LV7 B3, 17 Dec 2026): every member sends on an air topic of their own.
--
-- Realtime checks the policies on realtime.messages only when someone joins a channel, and a broadcast or a presence
-- carries no sender, so on one shared air topic (`live:<topic>:air`) any member could send pointers and "look here"
-- and track presence under another member's id: shown with that member's name and colour, and someone who had left
-- kept "here". Now each member has `live:<topic>:air:<member id>`: only that member (as Realtime asks it at join) may
-- send and track on it, every member of the session may listen to it. The browser joins its own and listens to each
-- other member's, so whatever arrives on a member's topic is that member's. The shared air topic is closed.
-- Replaces live_may_join (20261216200000_live_guards.sql's: held accounts still get nothing). The policies are the same.

create or replace function public.live_may_join(p_topic text, p_extension text, p_write boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_topic is not null and p_extension in ('broadcast', 'presence') and public.live_on()
    and not public.account_held(auth.uid())
    and exists (
      select from public.live_sessions s join public.live_members m on m.session_id = s.id
      where m.user_id = auth.uid() and m.left_at is null and m.removed_at is null
        and (p_topic = 'live:' || s.topic || ':air:' || m.id::text
             or (not p_write and p_topic = 'live:' || s.topic || ':steps')
             or (not p_write and exists (
                   select from public.live_members o
                   where o.session_id = s.id and o.left_at is null and o.removed_at is null
                     and p_topic = 'live:' || s.topic || ':air:' || o.id::text))))
$$;
