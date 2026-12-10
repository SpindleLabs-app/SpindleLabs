-- Counting visits (Ben 2026-12-10, launch): a handful of anonymous daily totals, so the launch can be read without a
-- third-party tracker. Nothing about a person is kept: no address, no account id, no device id, no cookie, no time
-- finer than the day. A row is (day, event, count); the app calls count_event(event) and the day's total goes up by one.
--
-- * Only events on the fixed list are counted (usage_events); anything else is ignored, so the table can never hold
--   more than (days x events) rows whatever is sent.
-- * Anyone may count (signed in or not), nobody in a browser may read: Ben reads the totals in the dashboard's
--   Table editor or with the SQL in usage_totals().
-- * Totals stop at 10 million a day per event, so a flood can't overflow anything; a flood can still make one day's
--   numbers wrong (there is no address to limit by, on purpose). The app sends at most one of each event per page,
--   except exports, which are counted each time.
-- supabase/test/test_usage_counts.py checks every rule here on a real PostgreSQL.

create table public.usage_counts (
  day date not null,
  event text not null,
  count bigint not null default 0 check (count >= 0),
  primary key (day, event)
);
alter table public.usage_counts enable row level security;
revoke all on public.usage_counts from public, anon, authenticated;

-- The events the app counts, each with what it means (also on the privacy page, "Counting visits").
create or replace function public.usage_events() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'visit', 'the app was opened (one a page load)',
    'first-body', 'a body was made in a design that had none, by the person (once a page load)',
    'tour-finished', 'the demo tour reached its last step (once a page load)',
    'export-stl', 'an STL file was saved',
    'export-3mf', 'a 3MF file was saved from Design',
    'export-obj', 'an OBJ file was saved',
    'export-step', 'a STEP file was saved',
    'print-file', 'a print file (G-code or a printer''s 3MF) was saved from Slice',
    'laser-file', 'an SVG or DXF was saved from Laser',
    'feedback-sent', 'feedback was sent (its words go to the bug-report service, never here)',
    'landing-shown', 'the landing page was shown',
    'landing-start', 'the landing page''s start button was pressed',
    'landing-tour', 'the landing page''s tour button was pressed',
    'landing-example', 'the landing page''s example button was pressed'
  )
$$;

-- The day's total for `p_event` goes up by one (UTC day). An event not on the list does nothing. Never says anything.
create function public.count_event(p_event text) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_event is null or length(p_event) > 40 or not (public.usage_events() ? p_event) then
    return;
  end if;
  insert into public.usage_counts as u (day, event, count)
  values ((now() at time zone 'utc')::date, p_event, 1)
  on conflict (day, event) do update set count = u.count + 1 where u.count < 10000000;
end;
$$;

-- For Ben in the SQL editor: each event's total for each of the last `p_days` days, newest first (owner only).
create function public.usage_totals(p_days int default 14) returns table (day date, event text, count bigint)
language sql stable security definer set search_path = '' as $$
  select u.day, u.event, u.count from public.usage_counts u
  where u.day > (now() at time zone 'utc')::date - greatest(1, least(coalesce(p_days, 14), 3660))
  order by u.day desc, u.event
$$;

revoke execute on function public.usage_events(), public.count_event(text), public.usage_totals(int) from public, anon, authenticated;
grant execute on function public.count_event(text) to anon, authenticated;
