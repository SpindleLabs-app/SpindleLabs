-- The owner's dashboard (Ben, 2026-12-12: ?admin, his account only). One function, admin_stats(), gives the owner
-- totals about SpindleLabs: how many accounts, sign-ups by day and week, how many were active, the app open right now,
-- live sessions, plans, plan changes this month, the database's size and reports sent. Only numbers: never an email,
-- a name, an id or anything else about one person.
--
-- * Who the owner is lives in app_owners (20261202120000_preview_password.sql), filled by the owner in the SQL
--   editor, never in the app or the public repository. Anyone else calling admin_stats() is refused (42501, which
--   the data API sends as 403), and the browser's anonymous role may not call it at all. The app's redirect for
--   anyone else is only for looks: this refusal is the lock.
-- * "Open right now" needs one new anonymous count: an open, visible tab adds one to the current five-minute slot's
--   total, once a slot (count_presence). No address, account, device or cookie is kept, only (slot, count), and
--   slots older than a day are deleted by the next count. The app sends it only where it sends the visit counts
--   (not when counting is off in Settings > Privacy, nor with Global Privacy Control or Do Not Track).
-- * Plan changes are counted by a trigger on plans as (Perth day, from plan, to plan, count), with no account id, so
--   "new this month" and "cancelled this month" can be read; counting starts when this migration is applied.
--   A paid account deleted counts as a change to 'deleted'.
-- * Days and months are Perth's (Australia/Perth, UTC+8, no daylight saving), as the owner reads them, except the
--   visit totals, which usage_counts keeps by UTC day.
-- supabase/test/test_admin_dashboard.py checks every rule here on a real PostgreSQL.

-- Five-minute slots of tabs open (anonymous).
create table public.presence_counts (
  slot timestamptz primary key,
  count bigint not null default 0 check (count >= 0)
);
alter table public.presence_counts enable row level security;
revoke all on public.presence_counts from public, anon, authenticated;

-- The five-minute slot `p_at` falls in (slots start on the clock's 0, 5, 10... minutes).
create function public.presence_slot(p_at timestamptz) returns timestamptz
language sql immutable set search_path = '' as $$
  select date_bin('5 minutes', p_at, timestamptz '2000-01-01 00:00:00+00')
$$;

-- An open, visible tab says so once a slot: the slot's total goes up by one (at most a million a slot). Slots older
-- than a day are deleted here, so the table stays a few hundred rows. Never says anything.
create function public.count_presence() returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  insert into public.presence_counts as p (slot, count)
  values (public.presence_slot(now()), 1)
  on conflict (slot) do update set count = p.count + 1 where p.count < 1000000;
  delete from public.presence_counts where slot < now() - interval '1 day';
end;
$$;

-- Plan changes by Perth day (anonymous).
create table public.plan_changes (
  day date not null,
  from_plan text not null check (char_length(from_plan) between 1 and 20),
  to_plan text not null check (char_length(to_plan) between 1 and 20),
  count bigint not null default 0 check (count >= 0),
  primary key (day, from_plan, to_plan)
);
alter table public.plan_changes enable row level security;
revoke all on public.plan_changes from public, anon, authenticated;

create function public.note_plan_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  goes_to text := case when tg_op = 'DELETE' then 'deleted' else new.plan end;
begin
  insert into public.plan_changes as c (day, from_plan, to_plan, count)
  values ((now() at time zone 'Australia/Perth')::date, old.plan, goes_to, 1)
  on conflict (day, from_plan, to_plan) do update set count = c.count + 1;
  return null;
end;
$$;
create trigger note_plan_change after update of plan on public.plans
  for each row when (old.plan is distinct from new.plan) execute function public.note_plan_change();
create trigger note_paid_plan_deleted after delete on public.plans
  for each row when (old.plan <> 'free') execute function public.note_plan_change();

-- Everything the dashboard shows, for the owner only. Each total is a count or a sum; see the head of this file.
create function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Australia/Perth')::date;
  utc_today date := (now() at time zone 'utc')::date;
  month_start date := date_trunc('month', (now() at time zone 'Australia/Perth'))::date;
  paid text[] := array['supporter', 'pro', 'team'];
  a1 bigint;
  a7 bigint;
  a30 bigint;
  active_from text := 'sessions';
begin
  if not public.is_app_owner(auth.uid()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- Active: signed in, or a sign-in renewed (Supabase's auth.sessions, updated at each renewal), within the window.
  -- Should auth.sessions ever be unreadable, sign-ins alone are counted and the answer says so.
  begin
    with seen as (
      select greatest(u.last_sign_in_at, (select max(s.updated_at) from auth.sessions s where s.user_id = u.id)) as at
      from auth.users u
    )
    select count(*) filter (where at > now() - interval '1 day'), count(*) filter (where at > now() - interval '7 days'),
           count(*) filter (where at > now() - interval '30 days')
    into a1, a7, a30 from seen;
  exception when insufficient_privilege or undefined_table or undefined_column then
    active_from := 'sign-ins';
    select count(*) filter (where u.last_sign_in_at > now() - interval '1 day'),
           count(*) filter (where u.last_sign_in_at > now() - interval '7 days'),
           count(*) filter (where u.last_sign_in_at > now() - interval '30 days')
    into a1, a7, a30 from auth.users u;
  end;
  return jsonb_build_object(
    'at', now(),
    'users', jsonb_build_object(
        'total', (select count(*) from auth.users),
        'today', (select count(*) from auth.users u where (u.created_at at time zone 'Australia/Perth')::date = today),
        'week', (select count(*) from auth.users u where u.created_at > now() - interval '7 days'),
        'month', (select count(*) from auth.users u where (u.created_at at time zone 'Australia/Perth')::date >= month_start),
        'active_1', a1,
        'active_7', a7,
        'active_30', a30,
        'active_from', active_from,
        'days', (
          select jsonb_agg(jsonb_build_object('day', d.day, 'count', (
            select count(*) from auth.users u where (u.created_at at time zone 'Australia/Perth')::date = d.day)) order by d.day)
          from (select g::date as day from generate_series(today - 13, today, interval '1 day') g) d),
        'weeks', (
          select jsonb_agg(jsonb_build_object('week', w.week, 'count', (
            select count(*) from auth.users u where date_trunc('week', (u.created_at at time zone 'Australia/Perth'))::date = w.week)) order by w.week)
          from (select g::date as week from generate_series(date_trunc('week', today::timestamp) - interval '7 weeks', date_trunc('week', today::timestamp), interval '1 week') g) w)
      ),
    'visits', jsonb_build_object(
      'today', (select coalesce(sum(c.count), 0) from public.usage_counts c where c.event = 'visit' and c.day = utc_today),
      'week', (select coalesce(sum(c.count), 0) from public.usage_counts c where c.event = 'visit' and c.day > utc_today - 7),
      'month', (select coalesce(sum(c.count), 0) from public.usage_counts c where c.event = 'visit' and c.day > utc_today - 30),
      'days', (
        select jsonb_agg(jsonb_build_object('day', d.day, 'count', coalesce((
          select c.count from public.usage_counts c where c.event = 'visit' and c.day = d.day), 0)) order by d.day)
        from (select g::date as day from generate_series(utc_today - 13, utc_today, interval '1 day') g) d)),
    'now', jsonb_build_object(
      -- The slot just ended is whole; the one under way is filling. The larger of the two.
      'open', (select coalesce(max(p.count), 0) from public.presence_counts p
               where p.slot >= public.presence_slot(now()) - interval '5 minutes' and p.slot <= public.presence_slot(now())),
      'live_sessions', (select count(*) from public.live_sessions s where s.last_active_at > now() - interval '10 minutes'),
      'live_people', (select count(*) from public.live_members m join public.live_sessions s on s.id = m.session_id
                      where s.last_active_at > now() - interval '10 minutes' and m.left_at is null and m.removed_at is null
                        and m.seen_at > now() - interval '10 minutes')),
    'plans', jsonb_build_object(
      'free', (select count(*) from public.plans p where p.plan = 'free'),
      'supporter', (select count(*) from public.plans p where p.plan = 'supporter'),
      'pro', (select count(*) from public.plans p where p.plan = 'pro'),
      'team', (select count(*) from public.plans p where p.plan = 'team'),
      'ai', (select count(*) from public.ai_allowance a where a.limit_micro_usd > 0),
      'cancelling', (select count(*) from public.plans p where p.plan = any (paid) and p.cancels_at_period_end),
      'past_due', (select count(*) from public.billing b where b.status = 'past_due'),
      'new_month', (select coalesce(sum(c.count), 0) from public.plan_changes c
                    where c.day >= month_start and c.from_plan = 'free' and c.to_plan = any (paid)),
      'cancelled_month', (select coalesce(sum(c.count), 0) from public.plan_changes c
                          where c.day >= month_start and c.from_plan = any (paid) and c.to_plan in ('free', 'deleted')),
      'counted_since', (select min(c.day) from public.plan_changes c)),
    'health', jsonb_build_object(
      'database_bytes', pg_database_size(current_database()),
      'storage_bytes', (select coalesce(sum((o.metadata ->> 'size')::numeric), 0)::bigint from storage.objects o
                        where jsonb_typeof(o.metadata -> 'size') = 'number'),
      'feedback_week', (select coalesce(sum(c.count), 0) from public.usage_counts c where c.event = 'feedback-sent' and c.day > utc_today - 7),
      'reports_week', (select count(*) from public.bug_report_log r where r.at > now() - interval '7 days'))
  );
end;
$$;

revoke execute on function public.presence_slot(timestamptz), public.count_presence(), public.note_plan_change(), public.admin_stats() from public, anon, authenticated;
grant execute on function public.count_presence() to anon, authenticated;
grant execute on function public.admin_stats() to authenticated;
