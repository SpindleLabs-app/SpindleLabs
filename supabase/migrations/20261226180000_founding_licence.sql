-- The founding licence: paid for once, and it never runs out. It gives what Pro gives except the hosted AI allowance
-- (that is only ever granted to Pro and Team). It rides on the payments of 20261105000000_payments.sql: the same
-- Stripe customer and the same billing function, which is the only caller of nearly everything here.
--
-- * One row per payment in founding_licences, kept as Stripe has it now: paid, disputed or refunded. A person has the
--   licence while one of their payments is paid, so a refund or a dispute takes it away and a dispute won gives it back.
-- * An active Pro subscription shows as Pro; when it ends the person goes to founding, never to free. Team is untouched.
-- * The number for sale is a setting (founding_offer, changed in the SQL editor; closed until someone opens it). A place
--   is held under one lock before Stripe's payment page is made, so two people can't both be sold the last one, and a
--   hold is given up only once Stripe says that page is finished with.
-- supabase/test/test_founding.py checks every rule here on a real PostgreSQL.

alter table public.plans drop constraint plans_plan_check;
alter table public.plans add constraint plans_plan_check check (plan in ('free', 'supporter', 'founding', 'pro', 'team'));

-- The offer: one row. To open it, change the number or end it, in the SQL editor:
--   update founding_offer set open = true, places = ..., price_words = '...', closes_at = null where only_row;
create table public.founding_offer (
  only_row boolean primary key default true check (only_row),
  open boolean not null default false,
  places integer not null default 0 check (places >= 0),
  -- The price as the app shows it; it must match the Stripe price.
  price_words text not null default '' check (char_length(price_words) <= 40),
  closes_at timestamptz,
  check (not open or price_words <> '')
);
insert into public.founding_offer default values;

create table public.founding_licences (
  stripe_payment_id text primary key check (stripe_payment_id ~ '^pi_[A-Za-z0-9_]+$'),
  -- Null once the account is deleted: the place stays counted as sold.
  user_id uuid references auth.users (id) on delete set null,
  amount integer not null check (amount >= 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  state text not null check (state in ('paid', 'disputed', 'refunded')),
  paid_at timestamptz not null,
  updated_at timestamptz not null default now()
);
create index founding_licences_user on public.founding_licences (user_id);

-- A place held while someone is on Stripe's page. No page yet (session null) for the moment it takes to make one.
create table public.founding_holds (
  user_id uuid primary key references auth.users (id) on delete cascade,
  stripe_session_id text unique check (stripe_session_id ~ '^cs_[A-Za-z0-9_]+$'),
  until timestamptz,
  made_at timestamptz not null default now(),
  check ((stripe_session_id is null) = (until is null))
);

revoke all on public.founding_offer, public.founding_licences, public.founding_holds from public, anon, authenticated;
alter table public.founding_offer enable row level security;
alter table public.founding_licences enable row level security;
alter table public.founding_holds enable row level security;
-- No policy: only the functions below touch them.

create function public.is_founder(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from public.founding_licences l where l.user_id = p_user and l.state = 'paid')
$$;

-- Places sold (a refunded one is for sale again) or held.
create function public.founding_taken() returns integer
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.founding_licences l where l.state <> 'refunded')::integer
       + (select count(*) from public.founding_holds)::integer
$$;

-- Holds a place for someone about to pay. {status}: held; mine, with the session of the page they already have; busy
-- (another tab of theirs is making a page now); sold-out; closed; already-founder; already-team.
create function public.hold_founding_place(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  offer public.founding_offer;
  my_plan text;
  held public.founding_holds;
begin
  -- One at a time, everywhere: what is counted below can't change until this is done.
  perform pg_catalog.pg_advisory_xact_lock(1179602510);
  select plan into my_plan from public.plans where user_id = p_user;
  if public.is_founder(p_user) then
    return jsonb_build_object('status', 'already-founder');
  elsif my_plan = 'team' then
    return jsonb_build_object('status', 'already-team');
  end if;
  select * into offer from public.founding_offer where only_row;
  if my_plan is null or offer.open is not true or offer.closes_at <= now() then
    return jsonb_build_object('status', 'closed');
  end if;
  -- A hold that never got its page (the server stopped half way): nobody was ever sent there, so nobody can pay it.
  delete from public.founding_holds where stripe_session_id is null and made_at < now() - interval '10 minutes';
  select * into held from public.founding_holds where user_id = p_user;
  if held.user_id is not null then
    return case when held.stripe_session_id is null then jsonb_build_object('status', 'busy')
                else jsonb_build_object('status', 'mine', 'session', held.stripe_session_id) end;
  end if;
  if public.founding_taken() >= offer.places then
    return jsonb_build_object('status', 'sold-out');
  end if;
  insert into public.founding_holds (user_id) values (p_user);
  return jsonb_build_object('status', 'held');
end $$;

-- Writes down the page a hold is for. False when the hold isn't waiting for one: the caller closes the page unused.
create function public.name_founding_hold(p_user uuid, p_session text, p_until timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.founding_holds set stripe_session_id = p_session, until = p_until where user_id = p_user and stripe_session_id is null;
  return found;
end $$;

-- Gives up a hold: by its page, once Stripe says it expired; or by the person, when no page could be made.
create function public.drop_founding_hold(p_user uuid, p_session text) returns void
language sql security definer set search_path = '' as $$
  delete from public.founding_holds where case when p_session is null then user_id = p_user and stripe_session_id is null else stripe_session_id = p_session end
$$;

-- The page a person has a hold for, or null.
create function public.founding_hold_of(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select h.stripe_session_id from public.founding_holds h where h.user_id = p_user
$$;

-- Pages past their time, whose end was never heard: the billing function asks Stripe how each ended.
create function public.stale_founding_holds(p_limit integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(h.stripe_session_id order by h.until, h.user_id), '[]'::jsonb)
  from (select * from public.founding_holds where until < now() order by until, user_id limit greatest(0, least(p_limit, 20))) h
$$;

-- What Stripe says about a founding payment. Returns false when it belongs to nobody (the account was deleted).
create function public.set_founding_from_stripe(p_customer text, p_session text, p_payment text, p_amount integer, p_currency text, p_state text, p_paid_at timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  who uuid;
  known boolean;
begin
  -- The same lock as holding a place: the hold becomes a sale in one step.
  perform pg_catalog.pg_advisory_xact_lock(1179602510);
  select user_id into who from public.founding_licences where stripe_payment_id = p_payment;
  known := found;
  if not known then
    select user_id into who from public.billing where stripe_customer_id = p_customer;
    if who is null then
      delete from public.founding_holds where stripe_session_id = p_session;
      return false;
    end if;
  end if;
  -- The plan's row before the licence, as set_paid_plan_from_stripe reads them, so neither writes from an old reading.
  perform 1 from public.plans where user_id = who for update;
  insert into public.founding_licences as l (stripe_payment_id, user_id, amount, currency, state, paid_at)
    values (p_payment, who, p_amount, p_currency, p_state, p_paid_at)
    on conflict (stripe_payment_id) do update set state = excluded.state, updated_at = now() where l.state <> excluded.state;
  delete from public.founding_holds where stripe_session_id = p_session;
  if public.is_founder(who) then
    update public.plans set plan = 'founding', renews_at = null, cancels_at_period_end = false, updated_at = now()
      where user_id = who and plan in ('free', 'supporter');
  else
    update public.plans set plan = 'free', updated_at = now() where user_id = who and plan = 'founding';
  end if;
  return true;
end $$;

create function public.founding_payment_known(p_payment text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from public.founding_licences l where l.stripe_payment_id = p_payment)
$$;

-- As in 20261210130000_supporter.sql, and someone with the licence goes back to it, never to free or supporter.
create or replace function public.set_paid_plan_from_stripe(p_customer text, p_subscription text, p_status text, p_renews_at timestamptz, p_cancels boolean, p_plan text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  who uuid;
  paid boolean := p_status in ('active', 'trialing', 'past_due');
begin
  if p_plan is null or p_plan not in ('pro', 'supporter') then
    raise exception 'plan must be pro or supporter';
  end if;
  update public.billing set stripe_subscription_id = p_subscription, status = p_status, updated_at = now()
    where stripe_customer_id = p_customer returning user_id into who;
  if who is null then
    return false;
  end if;
  perform 1 from public.plans where user_id = who for update;
  if public.is_founder(who) and not (paid and p_plan = 'pro') then
    update public.plans set plan = 'founding', renews_at = null, cancels_at_period_end = false, updated_at = now()
      where user_id = who and plan in ('free', 'supporter', 'founding', 'pro');
    return true;
  end if;
  update public.plans set
      plan = case when paid then p_plan else 'free' end,
      renews_at = case when paid then p_renews_at end,
      cancels_at_period_end = paid and coalesce(p_cancels, false),
      updated_at = now()
    where user_id = who and plan in ('free', 'supporter', 'founding', 'pro');
  return true;
end $$;

-- As in 20261222190000_account_limits.sql, going back to the licence instead of free for someone who has it.
create or replace function public.forget_billing(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.billing where user_id = p_user;
  update public.plans set plan = case when public.is_founder(p_user) then 'founding' else 'free' end, renews_at = null, cancels_at_period_end = false, updated_at = now()
    where user_id = p_user and plan in ('pro', 'supporter');
$$;

create or replace function public.lapsed_customers(p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.plans p set plan = case when public.is_founder(p.user_id) then 'founding' else 'free' end, renews_at = null, cancels_at_period_end = false, updated_at = now()
    where p.plan in ('pro', 'supporter') and p.renews_at < now() - interval '14 days'
      and not exists (select from public.billing b where b.user_id = p.user_id);
  return (select coalesce(jsonb_agg(c.stripe_customer_id order by c.updated_at, c.stripe_customer_id), '[]'::jsonb) from (
    select b.stripe_customer_id, p.updated_at from public.plans p join public.billing b on b.user_id = p.user_id
    where p.plan in ('pro', 'supporter') and p.renews_at < now() - interval '14 days'
    order by p.updated_at, b.stripe_customer_id limit greatest(0, least(p_limit, 20))) c);
end $$;

-- What the app shows: whether the licence is for sale, how many are left, its price, and whether this person has one.
create function public.founding_offer_now() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('open', o.open and coalesce(o.closes_at > now(), true),
    'left', case when o.open then greatest(0, o.places - public.founding_taken()) else 0 end,
    'price', case when o.open then o.price_words else '' end,
    'yours', public.is_founder(auth.uid()))
  from public.founding_offer o where auth.uid() is not null
$$;

-- Download my data: the person's founding payments.
create function public.my_data_part_founding() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('founding_licence', (select coalesce(jsonb_agg(jsonb_build_object('stripe_payment_id', l.stripe_payment_id, 'amount', l.amount, 'currency', l.currency, 'state', l.state, 'paid_at', l.paid_at) order by l.paid_at, l.stripe_payment_id), '[]'::jsonb)
                                                 from public.founding_licences l where l.user_id = auth.uid()))
$$;

-- The owner's dashboard also counts the licences (admin_stats checks who is asking).
alter function public.admin_stats() rename to admin_stats_core;
create function public.admin_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_set(s.stats, '{plans,founding}', to_jsonb((select count(*) from public.plans p where p.plan = 'founding')))
  from (select public.admin_stats_core() as stats) s
$$;

revoke all on function public.is_founder(uuid), public.founding_taken(), public.hold_founding_place(uuid), public.name_founding_hold(uuid, text, timestamptz),
  public.drop_founding_hold(uuid, text), public.founding_hold_of(uuid), public.stale_founding_holds(integer), public.founding_payment_known(text),
  public.set_founding_from_stripe(text, text, text, integer, text, text, timestamptz),
  public.founding_offer_now(), public.my_data_part_founding(), public.admin_stats(), public.admin_stats_core() from public, anon, authenticated;
grant execute on function public.is_founder(uuid), public.hold_founding_place(uuid), public.name_founding_hold(uuid, text, timestamptz),
  public.drop_founding_hold(uuid, text), public.founding_hold_of(uuid), public.stale_founding_holds(integer), public.founding_payment_known(text),
  public.set_founding_from_stripe(text, text, text, integer, text, text, timestamptz) to service_role;
grant execute on function public.founding_offer_now(), public.admin_stats() to authenticated;
