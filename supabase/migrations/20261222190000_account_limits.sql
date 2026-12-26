-- Limits and order of work in the accounts database, 22 December 2026. Paste after every earlier migration. Nothing a
-- person keeps is deleted or changed by it, and a save that is refused leaves the design in the person's browser.
-- supabase/test/test_account_limits.py checks each part on a real PostgreSQL.
--
--  1. Saving designs: what one person sends is counted over an hour and a day, and once the whole database is nearly
--     full each account keeps a small room of its own, so small designs still save. An answer that isn't about the
--     person's own space says so (`why`), and when to try again (`retry_at`). Settings and the print log are counted too.
--  2. Payments: forgetting a person's payments puts their plan back to free; plans long past their renewal date are
--     listed for the billing function to look up again.
--  3. Deleting an account, the print log and Friends take the person's own profile row first, one order everywhere.
--  4. Live design and Friends look at their switch and at a text's size before anything else.
--  5. Library tags are one plain list.
--  6. Moderation: a link comes back after a rejected claim only when a claim is what keeps it down.
--  7. Reports: a person's reports are counted one at a time.
--  8. The preview password's limit on different people.

-- 1. Saving ------------------------------------------------------------------------------------------------------------

-- Bytes one person may send, and what changes when the database passes nearlyFullBytes. An honest first round of a
-- full account (20 MiB) fits in an hour with as much again; nearlyFullHour takes the largest single design and picture.
create function public.save_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'hourBytes', 41943040,              -- designs, an hour (40 MiB)
    'dayBytes', 209715200,              -- designs, a day (200 MiB)
    'nearlyFullBytes', 250000000::bigint, -- the database's size from which the three below hold instead
    'nearlyFullHourBytes', 8388608,     -- 8 MiB
    'nearlyFullDayBytes', 41943040,     -- 40 MiB
    'nearlyFullOwnBytes', 4194304,      -- a person's designs may still grow to this together (4 MiB)
    'otherHourBytes', 8388608,          -- settings and prints, an hour (8 MiB)
    'otherDayBytes', 41943040           -- and a day (40 MiB)
  )
$$;

-- Bytes sent in each five minutes of the last day. `who` is identity_key (a salted hash of the sign-in address), so
-- the count is the person's, not one account id's. Nothing about what was saved.
create table public.save_usage (
  who text not null check (who ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('designs', 'other')),
  slot timestamptz not null,
  bytes bigint not null check (bytes >= 0),
  primary key (who, kind, slot)
);
create index save_usage_slot on public.save_usage (slot);
revoke all on public.save_usage from anon, authenticated;
alter table public.save_usage enable row level security;

-- When `p_bytes` more fit in `p_window` with at most `p_limit`: null for now, else the time the oldest have passed.
create function public.save_fits_at(p_who text, p_kind text, p_bytes bigint, p_window interval, p_limit bigint) returns timestamptz
language sql stable security definer set search_path = '' as $$
  with s as (
    select u.slot, u.bytes, coalesce(sum(u.bytes) over (order by u.slot desc rows between unbounded preceding and 1 preceding), 0) as later
    from public.save_usage u where u.who = p_who and u.kind = p_kind and u.slot > now() - p_window
  )
  select case when (select coalesce(sum(s.bytes), 0) from s) + p_bytes > p_limit
              then (select min(s.slot + p_window) from s where s.later + p_bytes <= p_limit) end
$$;

-- Adds a save to the person's count, and drops counts over a day old (skipping any another save is dropping).
create function public.save_count(p_who text, p_kind text, p_bytes bigint) returns void
language sql security definer set search_path = '' as $$
  insert into public.save_usage as u (who, kind, slot, bytes) values (p_who, p_kind, date_bin('5 minutes', now(), 'epoch'), p_bytes)
    on conflict (who, kind, slot) do update set bytes = u.bytes + excluded.bytes;
  delete from public.save_usage d using (select x.who, x.kind, x.slot from public.save_usage x where x.slot <= now() - interval '1 day' for update skip locked) old
    where d.who = old.who and d.kind = old.kind and d.slot = old.slot;
$$;

-- As in 20261211120000_security_hunt_fixes.sql, and "full" with `why`: "service" (everyone's room together) or "rate"
-- (this person's hour or day, with `retry_at`). Without `why` it is the person's own space, as before. Only a save
-- that is kept is counted.
create or replace function public.save_design(p_id uuid, p_expected integer, p_name text, p_source text, p_body text, p_picture text, p_saved_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  lim jsonb := public.save_limits();
  sent bigint := coalesce(octet_length(p_body), 0) + coalesce(octet_length(p_picture), 0);
  nearly boolean;
  keep boolean;
  who_key text;
  used bigint;
  old_bytes bigint;
  new_bytes bigint;
  again timestamptz;
  answer jsonb;
begin
  if me is not null and public.project_full() then
    return jsonb_build_object('status', 'full', 'why', 'service');
  end if;
  -- One save at a time per person, so the counts hold.
  select keep_designs into keep from public.profiles where id = me for update;
  -- Off, or a file the account never keeps: save_design_core has the answer.
  if keep is distinct from true or sent > (public.design_limits()->>'max_design_bytes')::bigint + (public.design_limits()->>'max_picture_bytes')::bigint then
    return public.save_design_core(p_id, p_expected, p_name, p_source, p_body, p_picture, p_saved_at);
  end if;
  nearly := pg_catalog.pg_database_size(pg_catalog.current_database()) > (lim->>'nearlyFullBytes')::bigint;
  if nearly then
    select coalesce(sum(d.bytes), 0), coalesce(sum(d.bytes) filter (where d.id = p_id), 0),
           sent + case when p_picture is null then coalesce(max(octet_length(d.picture)) filter (where d.id = p_id), 0) else 0 end
      into used, old_bytes, new_bytes from public.designs d where d.user_id = me;
    if new_bytes > old_bytes and used - old_bytes + new_bytes > (lim->>'nearlyFullOwnBytes')::bigint then
      return jsonb_build_object('status', 'full', 'why', 'service');
    end if;
  end if;
  who_key := public.identity_key(me);
  again := greatest(
    public.save_fits_at(who_key, 'designs', sent, interval '1 hour', (lim->>(case when nearly then 'nearlyFullHourBytes' else 'hourBytes' end))::bigint),
    public.save_fits_at(who_key, 'designs', sent, interval '1 day', (lim->>(case when nearly then 'nearlyFullDayBytes' else 'dayBytes' end))::bigint));
  if again is not null then
    return jsonb_build_object('status', 'full', 'why', 'rate', 'retry_at', again);
  end if;
  answer := public.save_design_core(p_id, p_expected, p_name, p_source, p_body, p_picture, p_saved_at);
  if answer->>'status' = 'saved' then
    perform public.save_count(who_key, 'designs', sent);
  end if;
  return answer;
end $$;

-- Settings and prints: past the hour or the day they answer "busy" (nothing kept, nothing lost: the app keeps its own
-- copy and tries again). A request too large to be kept at all goes on to the old function, which says so.
create function public.save_other_busy(p_bytes bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  lim jsonb := public.save_limits();
  who_key text := public.identity_key(auth.uid());
begin
  perform 1 from public.profiles where id = auth.uid() for update;
  return p_bytes <= 2097152
    and (public.save_fits_at(who_key, 'other', p_bytes, interval '1 hour', (lim->>'otherHourBytes')::bigint) is not null
         or public.save_fits_at(who_key, 'other', p_bytes, interval '1 day', (lim->>'otherDayBytes')::bigint) is not null);
end $$;

alter function public.save_settings(jsonb, integer) rename to save_settings_core;
create function public.save_settings(p_settings jsonb, p_expected integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sent bigint := coalesce(octet_length(p_settings::text), 0);
  answer jsonb;
begin
  if auth.uid() is not null and public.save_other_busy(sent) then
    return jsonb_build_object('status', 'busy');
  end if;
  answer := public.save_settings_core(p_settings, p_expected);
  if answer->>'status' = 'saved' then
    perform public.save_count(public.identity_key(auth.uid()), 'other', sent);
  end if;
  return answer;
end $$;

alter function public.save_prints(jsonb) rename to save_prints_core;
create function public.save_prints(p_prints jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sent bigint := coalesce(octet_length(p_prints::text), 0);
  answer jsonb;
begin
  if auth.uid() is not null and public.save_other_busy(sent) then
    return jsonb_build_object('status', 'busy');
  end if;
  answer := public.save_prints_core(p_prints);
  if answer->>'status' = 'done' then
    perform public.save_count(public.identity_key(auth.uid()), 'other', sent);
  end if;
  return answer;
end $$;

-- Download my data: the person's own counts.
create function public.my_data_part_save_usage() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('bytes_saved_last_day', coalesce(jsonb_agg(jsonb_build_object('kind', u.kind, 'from', u.slot, 'bytes', u.bytes) order by u.slot, u.kind), '[]'::jsonb))
  from public.save_usage u where u.who = public.identity_key(auth.uid())
$$;

revoke all on function
  public.save_limits(), public.save_fits_at(text, text, bigint, interval, bigint), public.save_count(text, text, bigint), public.save_other_busy(bigint),
  public.save_settings_core(jsonb, integer), public.save_settings(jsonb, integer), public.save_prints_core(jsonb), public.save_prints(jsonb),
  public.my_data_part_save_usage()
from public, anon, authenticated;
grant execute on function public.save_settings(jsonb, integer), public.save_prints(jsonb) to authenticated;

-- 2. Payments ----------------------------------------------------------------------------------------------------------

-- The person's payments forgotten, and with them the plan they paid for (a Team place isn't paid for here).
create or replace function public.forget_billing(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.billing where user_id = p_user;
  update public.plans set plan = 'free', renews_at = null, cancels_at_period_end = false, updated_at = now()
    where user_id = p_user and plan in ('pro', 'supporter');
$$;

-- Paid plans over 14 days past their renewal date (Stripe tells us of each renewal, and tries for 3 days). With no
-- payments linked nothing can be paying, so the plan ends here; the others' Stripe customers are given, longest since
-- looked at first, for the billing function to read again from Stripe: it alone decides.
create function public.lapsed_customers(p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.plans p set plan = 'free', renews_at = null, cancels_at_period_end = false, updated_at = now()
    where p.plan in ('pro', 'supporter') and p.renews_at < now() - interval '14 days'
      and not exists (select from public.billing b where b.user_id = p.user_id);
  return (select coalesce(jsonb_agg(c.stripe_customer_id order by c.updated_at, c.stripe_customer_id), '[]'::jsonb) from (
    select b.stripe_customer_id, p.updated_at from public.plans p join public.billing b on b.user_id = p.user_id
    where p.plan in ('pro', 'supporter') and p.renews_at < now() - interval '14 days'
    order by p.updated_at, b.stripe_customer_id limit greatest(0, least(p_limit, 20))) c);
end $$;
revoke all on function public.lapsed_customers(integer) from public, anon, authenticated;
grant execute on function public.lapsed_customers(integer) to service_role;

-- 3. The profile row first ---------------------------------------------------------------------------------------------

-- As in 20261211120000_security_hunt_fixes.sql, and the person's profile row before their sign-in, as a save does.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if exists (select from public.billing b where b.user_id = auth.uid()) then
    raise exception 'payments linked: delete through the billing function';
  end if;
  if jsonb_array_length(public.library_files_of(auth.uid())) > 0 then
    raise exception 'library files kept: delete through the billing function';
  end if;
  perform 1 from public.profiles where id = auth.uid() for update;
  delete from auth.users where id = auth.uid();
end
$$;

-- As in 20261113120000_print_log.sql.
create or replace function public.delete_my_print_log() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  perform 1 from public.profiles where id = auth.uid() for update;
  delete from public.print_log where user_id = auth.uid();
  if found then
    update public.profiles set print_log_since = clock_timestamp() where id = auth.uid();
    return true;
  end if;
  return false;
end
$$;

-- As in 20261113180000_friends.sql, passing over a row another request is working on (it goes next time).
create or replace function public.friends_tidy(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.friend_requests where id in (
    select r.id from public.friend_requests r where (r.from_user = p_user or r.to_user = p_user)
      and r.sent_at < now() - make_interval(days => (public.friends_limits()->>'request_days')::integer) for update skip locked);
  delete from public.friend_tries where user_id = p_user and tried_at < now() - interval '1 day';
$$;

-- As in 20261115120000_community_testers.sql.
create or replace function public.set_friends(p_on boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  perform 1 from public.profiles where id = me for update;
  if p_on is not true then
    delete from public.friend_codes where user_id = me;
    delete from public.friendships where a = me or b = me;
    delete from public.friend_requests where to_user = me or (from_user = me and not declined);
    update public.friend_requests set cancelled_at = coalesce(cancelled_at, now()) where from_user = me;
    return 'off';
  end if;
  if exists (select from public.friend_codes where user_id = me) then
    return 'on';
  end if;
  if not public.sharing_on() then
    return 'not-yet';
  end if;
  if public.account_held(me) then
    return 'held';
  end if;
  if not exists (select from public.display_names where user_id = me) then
    return 'no-name';
  end if;
  perform public.friend_code_give(me);
  return 'on';
end
$$;

-- As in 20261113200000_account_security.sql.
create or replace function public.accept_friend_request(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  lim jsonb := public.friends_limits();
  them uuid;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  perform 1 from public.profiles where id = me for update;
  if not exists (select from public.friend_codes where user_id = me) then
    return 'gone';
  end if;
  perform public.friends_tidy(me);
  select r.from_user into them from public.friend_requests r where r.id = p_id and r.to_user = me and not r.declined
    and not exists (select from public.friend_blocks k where k.blocker = me and k.blocked = r.from_user);
  if them is null then
    return 'gone';
  end if;
  perform public.friends_join_lock();
  if public.friend_count(me) >= (lim->>'max_friends')::integer or public.friend_count(them) >= (lim->>'max_friends')::integer then
    return 'full';
  end if;
  perform public.friends_join(me, them);
  return 'friends';
end
$$;

-- 4. Switch and size first ---------------------------------------------------------------------------------------------

-- As in 20261113200000_account_security.sql; the ID is read only once Friends is found on, and only from a short text.
create or replace function public.send_friend_request(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  lim jsonb := public.friends_limits();
  key text;
  them uuid;
  mine text;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  -- One request at a time per person, so the daily and waiting counts hold.
  perform 1 from public.profiles where id = me for update;
  select code into mine from public.friend_codes where user_id = me for update;
  if mine is null then
    return 'off';
  end if;
  if public.account_held(me) then
    return 'held';
  end if;
  if octet_length(p_code) <= 1000 then
    key := public.friend_code_key(p_code);
  end if;
  if key is null then
    return 'bad';
  end if;
  perform public.friends_tidy(me);
  if (select count(*) from public.friend_tries where user_id = me) >= (lim->>'tries_a_day')::integer then
    return 'too-many';
  end if;
  insert into public.friend_tries (user_id) values (me);
  if key = mine then
    return 'self';
  end if;
  select user_id into them from public.friend_codes where code = key;
  if them is null then
    return 'not-found';
  end if;
  perform public.friends_tidy(them);
  if exists (select from public.friend_blocks where blocker = me and blocked = them) then
    return 'blocked';
  end if;
  if exists (select from public.friendships where a = least(me, them) and b = greatest(me, them)) then
    return 'already';
  end if;
  if exists (select from public.friend_requests where from_user = me and to_user = them and cancelled_at is null) then
    return 'waiting';
  end if;
  -- They asked first (still asking, and haven't blocked the asker): asking back is a yes.
  if exists (select from public.friend_requests where from_user = them and to_user = me and cancelled_at is null)
     and not exists (select from public.friend_blocks where blocker = them and blocked = me) then
    perform public.friends_join_lock();
    if public.friend_count(me) >= (lim->>'max_friends')::integer or public.friend_count(them) >= (lim->>'max_friends')::integer then
      return 'full';
    end if;
    perform public.friends_join(me, them);
    return 'friends';
  end if;
  if public.friend_count(me) >= (lim->>'max_friends')::integer
     or (select count(*) from public.friend_requests where from_user = me and cancelled_at is null) >= (lim->>'max_waiting')::integer then
    return 'full';
  end if;
  -- A request taken back after a no is asked again: it stays declined, shows to the asker waiting from now.
  insert into public.friend_requests (from_user, to_user, code) values (me, them, key)
    on conflict (from_user, to_user) do update set cancelled_at = null, sent_at = now(), code = excluded.code;
  return 'sent';
end
$$;

-- As in 20261216200000_live_guards.sql; 4,000 bytes leave room for a name of 100 characters with others that don't show.
create or replace function public.live_start(p_design_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  name text;
begin
  if auth.uid() is not null and not public.live_on() then
    return jsonb_build_object('status', 'off');
  end if;
  if auth.uid() is not null and public.project_full() then
    return jsonb_build_object('status', 'full');
  end if;
  if octet_length(p_design_name) > 4000 then
    return jsonb_build_object('status', 'bad');
  end if;
  name := btrim(regexp_replace(p_design_name,
    '[\u0001-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb]', '', 'g'));
  if name is not null and public.live_js_length(name) > 100 then
    return jsonb_build_object('status', 'bad');
  end if;
  return public.live_start_core(name);
end
$$;

-- 5. Library tags ------------------------------------------------------------------------------------------------------

create or replace function public.library_tags_ok(p_tags text[]) returns boolean
language sql immutable set search_path = '' as $$
  -- The shape and the count first, in a CASE so that nothing is read from a list that is too long.
  select case when p_tags is null or coalesce(pg_catalog.array_ndims(p_tags), 1) <> 1
                   or pg_catalog.cardinality(p_tags) > (public.library_limits()->>'max_tags')::integer then false
         else not exists (select from pg_catalog.unnest(p_tags) t
                          where t is null or t !~ '^[a-z0-9][a-z0-9-]*$' or pg_catalog.char_length(t) < 2
                             or pg_catalog.char_length(t) > (public.library_limits()->>'max_tag')::integer)
              and (select count(distinct t) from pg_catalog.unnest(p_tags) t) = pg_catalog.cardinality(p_tags) end
$$;
update public.library_entries set tags = '{}', search = public.library_search_text(title, description, '{}')
  where coalesce(array_ndims(tags), 1) <> 1 or cardinality(tags) > 8;
alter table public.library_entries add constraint library_entries_tags_flat check (coalesce(array_ndims(tags), 1) = 1 and cardinality(tags) <= 8);

-- 6. Moderation --------------------------------------------------------------------------------------------------------

-- Whether a copyright claim, and nothing else, is what keeps the link down. Links already down stay down.
alter table public.shares add column removed_by_claim boolean not null default false;
alter table public.shares add constraint shares_removed_by_claim check (removed_at is not null or not removed_by_claim);

-- As in 20261111160000_moderation.sql; a moderator's own take-down counts even while a claim has the link down.
create or replace function public.decide_share(p_id uuid, p_action text, p_moderator text, p_note text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  s public.shares;
begin
  if p_action not in ('take-down', 'put-back', 'dismiss') then
    raise exception 'unknown decision %', p_action;
  end if;
  select * into s from public.shares where id = p_id for update;
  if not found then
    return false;
  end if;
  if p_action = 'take-down' then
    if s.removed_at is not null and not s.removed_by_claim then
      return false;
    end if;
    update public.shares set removed_at = coalesce(removed_at, now()), removed_by_claim = false where id = p_id;
  elsif p_action = 'put-back' then
    if s.removed_at is null then
      return false;
    end if;
    update public.shares set removed_at = null, removed_by_claim = false where id = p_id;
  end if;
  update public.share_reports set reviewed_at = now() where share_id = p_id and reviewed_at is null;
  insert into public.moderation_log (action, share_id, user_id, moderator, note) values (p_action, p_id, s.user_id, p_moderator, coalesce(p_note, ''));
  return true;
end
$$;

create or replace function public.remove_share(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.shares set removed_at = coalesce(removed_at, now()), removed_by_claim = false
    where id = p_id and (removed_at is null or removed_by_claim) and off_at is null;
  return found;
end
$$;

create or replace function public.hold_account(p_user uuid, p_until timestamptz, p_reason text, p_take_links boolean, p_moderator text, p_note text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from auth.users u where u.id = p_user) then
    return false;
  end if;
  insert into public.account_holds (user_id, until, reason) values (p_user, p_until, p_reason)
    on conflict (user_id) do update set since = now(), until = excluded.until, reason = excluded.reason;
  if p_take_links then
    update public.shares set removed_at = coalesce(removed_at, now()), removed_by_claim = false
      where user_id = p_user and (removed_at is null or removed_by_claim) and off_at is null;
  end if;
  insert into public.moderation_log (action, user_id, moderator, note) values ('hold', p_user, p_moderator, coalesce(p_note, ''));
  return true;
end
$$;

create or replace function public.record_claim(p_share uuid, p_claimant text, p_contact text, p_work text, p_moderator text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  claim_id bigint;
  s public.shares;
begin
  select * into s from public.shares where id = p_share for update;
  if not found then
    return null;
  end if;
  insert into public.takedown_claims (share_id, claimant, contact, work, took_down)
    values (p_share, p_claimant, p_contact, p_work, s.removed_at is null and s.off_at is null) returning id into claim_id;
  update public.shares set removed_at = coalesce(removed_at, now()), removed_by_claim = removed_by_claim or (s.removed_at is null and s.off_at is null)
    where id = p_share;
  insert into public.moderation_log (action, share_id, user_id, moderator, note) values ('claim', p_share, s.user_id, p_moderator, 'claim ' || claim_id || ' received; link down while it is looked at');
  return claim_id;
end
$$;

-- An upheld claim keeps the link down for good; a rejected one lets it back only when claims alone kept it down and
-- none is still open.
create or replace function public.decide_claim(p_claim bigint, p_outcome text, p_moderator text, p_note text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  c public.takedown_claims;
  restore boolean;
begin
  if p_outcome not in ('upheld', 'rejected') then
    raise exception 'unknown outcome %', p_outcome;
  end if;
  select * into c from public.takedown_claims where id = p_claim and outcome = 'open';
  if not found then
    return false;
  end if;
  -- The link's row first, then the claims: one decision on a link at a time.
  perform 1 from public.shares where id = c.share_id for update;
  select * into c from public.takedown_claims where id = p_claim and outcome = 'open' for update;
  if not found then
    return false;
  end if;
  update public.takedown_claims set outcome = p_outcome, decided_at = now() where id = p_claim;
  if p_outcome = 'upheld' then
    update public.shares set removed_by_claim = false where id = c.share_id;
  end if;
  restore := p_outcome = 'rejected'
    and exists (select from public.shares s where s.id = c.share_id and s.removed_by_claim)
    and not exists (select from public.takedown_claims t where t.share_id = c.share_id and t.outcome = 'open');
  if restore then
    perform public.decide_share(c.share_id, 'put-back', p_moderator, 'claim ' || p_claim || ' rejected: ' || coalesce(p_note, ''));
  else
    perform public.decide_share(c.share_id, 'dismiss', p_moderator, 'claim ' || p_claim || ' ' || p_outcome || ': ' || coalesce(p_note, ''));
  end if;
  return true;
end
$$;

-- 7. Reports -----------------------------------------------------------------------------------------------------------

-- As in 20261211120000_security_hunt_fixes.sql; the reporter's row before the link's, so their day is counted in turn.
create or replace function public.report_share(p_id uuid, p_kind text, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  lim jsonb := public.share_limits();
  me uuid := auth.uid();
  sharer uuid;
  n integer;
begin
  if not public.sharing_on() then
    return 'off';
  end if;
  if p_kind is null or p_kind not in ('copied', 'weapon', 'sexual', 'hateful', 'illegal', 'not-a-design', 'personal-info', 'other')
     or char_length(coalesce(p_reason, '')) > (lim->>'max_reason')::integer then
    return 'bad';
  end if;
  -- One report at a time per person, then per link, so the caps below hold under racing reports.
  if me is not null then
    perform 1 from public.profiles where id = me for update;
  end if;
  select user_id into sharer from public.shares where id = p_id and off_at is null and removed_at is null for update;
  if not found then
    return 'gone';
  end if;
  if me is null then
    select count(*) into n from public.share_reports where share_id = p_id and not signed_in;
    if n >= (lim->>'signed_out_reports_per_link')::integer then
      return 'enough';
    end if;
  else
    if me = sharer then
      return 'own';
    end if;
    select count(*) into n from public.share_reports where share_id = p_id and signed_in;
    if n >= (lim->>'reports_per_link')::integer then
      return 'enough';
    end if;
    select count(*) into n from public.share_reports where share_id = p_id and reporter = me;
    if n >= (lim->>'reports_per_person')::integer then
      return 'enough';
    end if;
    select count(*) into n from public.share_reports where reporter = me and created_at > now() - interval '24 hours';
    if n >= (lim->>'reports_per_person_per_day')::integer then
      return 'enough';
    end if;
  end if;
  begin
    insert into public.share_reports (share_id, reporter, kind, reason) values (p_id, me, p_kind, coalesce(p_reason, ''));
  exception when raise_exception then
    if sqlerrm = 'account held' then
      return 'held';
    end if;
    raise;
  end;
  return 'kept';
end
$$;

-- 8. The preview password ----------------------------------------------------------------------------------------------

-- "busy" now takes 300 different people guessing wrong in an hour, not 30; each person's own five an hour stay.
create or replace function public.preview_password_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('min_length', 10, 'max_length', 64, 'wrong_per_account', 5, 'wrong_people_everyone', 300, 'window_seconds', 3600)
$$;
