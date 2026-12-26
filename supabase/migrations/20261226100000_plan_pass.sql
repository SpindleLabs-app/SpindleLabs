-- The plan pass: a short signed note saying which plan a person has, which their browser keeps so the app still
-- knows it with no connection (supabase/functions/plan-pass signs it; packages/account/src/pass.ts checks it).
-- This holds the key the notes are signed with. The function makes the key itself the first time it is asked, so
-- nobody ever sees, copies or pastes the private half: it exists only in this table, which only the server reads.
-- supabase/test/test_plan_pass.py checks every rule here on a real PostgreSQL.

create table public.plan_pass_keys (
  -- The first 16 hex digits of SHA-256 of the public key's x and y, so a pass names the key that signed it.
  kid text primary key check (kid ~ '^[0-9a-f]{16}$'),
  -- P-256 keys as JSON Web Keys. The public one is checked never to hold the private number, d.
  private_key jsonb not null check (private_key ? 'd'),
  public_key jsonb not null check (not public_key ? 'd' and public_key ? 'x' and public_key ? 'y'),
  -- The one key that signs; a key replaced later stays, not current, so passes it signed still name a known key.
  signs boolean not null default true,
  made_at timestamptz not null default now()
);
create unique index plan_pass_keys_one_signs on public.plan_pass_keys (signs) where signs;
revoke all on public.plan_pass_keys from public, anon, authenticated;
alter table public.plan_pass_keys enable row level security;
-- No policy: only the functions below, run by the server, touch it.

-- The key that signs, or null when none was made yet.
create function public.plan_pass_key() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('kid', k.kid, 'private_key', k.private_key, 'public_key', k.public_key) from public.plan_pass_keys k where k.signs
$$;

-- Keeps the first key made and gives back the one kept: two first requests at the same moment each make one, and
-- both then sign with the same.
create function public.keep_plan_pass_key(p_kid text, p_private jsonb, p_public jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.plan_pass_keys (kid, private_key, public_key) values (p_kid, p_private, p_public)
    on conflict do nothing;
  return public.plan_pass_key();
end $$;

-- What a pass says about a person: their plan, and when it ends if it was cancelled. Null for nobody.
create function public.plan_for_pass(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('plan', p.plan, 'ends_at', case when p.cancels_at_period_end then p.renews_at end) from public.plans p where p.user_id = p_user
$$;

revoke all on function public.plan_pass_key(), public.keep_plan_pass_key(text, jsonb, jsonb), public.plan_for_pass(uuid) from public, anon, authenticated;
grant execute on function public.plan_pass_key(), public.keep_plan_pass_key(text, jsonb, jsonb), public.plan_for_pass(uuid) to service_role;
