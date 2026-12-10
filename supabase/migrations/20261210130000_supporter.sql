-- The Supporter plan: A$5 a month through Stripe, to help pay for SpindleLabs. It
-- unlocks nothing (everything stays free); the account shows a Supporter badge and a
-- thank-you. It rides on the Pro payments (20261105000000_payments.sql): the same
-- billing row, the same Stripe customer, the same billing function.
--
-- One paid subscription per person at a time, Supporter or Pro: Stripe won't hold
-- two live subscriptions in different currencies for one customer (Supporter is in
-- A$, Pro in US$), so the billing function refuses a second checkout and the plan is
-- one value.

-- A fourth plan. Team and Pro are unchanged.
alter table public.plans drop constraint plans_plan_check;
alter table public.plans add constraint plans_plan_check check (plan in ('free', 'supporter', 'pro', 'team'));

-- What Stripe says about a subscription of plan p_plan ('pro' or 'supporter', which
-- the billing function reads from the subscription's price) becomes the person's
-- plan: active, trialing and past_due keep it; any other status is the free plan.
-- A Team plan is never changed here. Returns false when no person has that customer
-- (their account was deleted), so the caller can cancel the subscription at Stripe.
-- set_plan_from_stripe (Pro only) stays for a billing function deployed before this.
create function public.set_paid_plan_from_stripe(p_customer text, p_subscription text, p_status text, p_renews_at timestamptz, p_cancels boolean, p_plan text) returns boolean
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
  update public.plans set
      plan = case when paid then p_plan else 'free' end,
      renews_at = case when paid then p_renews_at end,
      cancels_at_period_end = paid and coalesce(p_cancels, false),
      updated_at = now()
    where user_id = who and plan in ('free', 'supporter', 'pro');
  return true;
end $$;

revoke all on function public.set_paid_plan_from_stripe(text, text, text, timestamptz, boolean, text) from public, anon, authenticated;
grant execute on function public.set_paid_plan_from_stripe(text, text, text, timestamptz, boolean, text) to service_role;
