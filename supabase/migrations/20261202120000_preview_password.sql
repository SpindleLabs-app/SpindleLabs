-- The preview password (Ben, 2026-12-02: "a password that lets you into ?all … so that I can have friends log in if
-- they know the password … I can set it the first time I log into ?all"). The owner sets one password; a signed-in
-- person who types it is put on the community testers list (20261115120000_community_testers.sql), which is what the
-- server already asks before opening any feature still waiting for its legal check. So the password opens exactly what
-- a tester gets, for that account only, and nothing for anyone else.
--
-- Who the owner is lives here, never in the app or the public repository: `app_owners`, filled by the owner in the
-- Supabase dashboard's SQL editor (the browser can neither read nor change it):
--   insert into public.app_owners (user_id) select id from auth.users where email = '<the owner''s email>';
-- The password itself is never stored: only its bcrypt hash (pgcrypto's crypt with a fresh random salt, cost 12), in a
-- table the browser can't read. Checking it happens here, never in the browser. Guessing is limited: 5 wrong tries an
-- hour per account, and 30 wrong tries an hour from everyone together, so even many accounts get at most 720 guesses a
-- day; the password must be 10 to 64 characters.
--
-- The owner can change the password (people already let in stay in), turn it off (`set_preview_password(null)`), and
-- take everyone the password let in back off the list (`remove_preview_guests()`); testers the owner added by hand stay.
-- supabase/test/test_preview_password.py checks every rule here on a real PostgreSQL.

-- Supabase keeps pgcrypto in the `extensions` schema already; these make a plain PostgreSQL the same (tests).
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table public.app_owners (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
revoke all on public.app_owners from anon, authenticated;
alter table public.app_owners enable row level security;
-- No policy: only the functions below and the owner (SQL editor) touch it.

-- Who the password let in, so the owner can take exactly them off again.
alter table public.community_testers add column via_password boolean not null default false;

-- At most one row: the hash of the password in use. No row: no password, nobody gets in by one.
create table public.preview_password (
  id boolean primary key default true check (id),
  hash text not null check (hash like '$2a$%'),
  set_at timestamptz not null default now()
);
revoke all on public.preview_password from anon, authenticated;
alter table public.preview_password enable row level security;

-- Wrong tries, kept an hour for the limits (the person's own deleted on their next try; all of them when they get in).
create table public.preview_password_tries (
  user_id uuid not null references auth.users (id) on delete cascade,
  tried_at timestamptz not null default clock_timestamp(),
  primary key (user_id, tried_at)
);
create index preview_password_tries_at on public.preview_password_tries (tried_at);
revoke all on public.preview_password_tries from anon, authenticated;
alter table public.preview_password_tries enable row level security;

create function public.preview_password_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('min_length', 10, 'max_length', 64, 'wrong_per_account', 5, 'wrong_everyone', 30, 'window_seconds', 3600)
$$;

create function public.is_app_owner(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and exists (select from public.app_owners where user_id = p_user)
$$;

-- What the app should show the person asking, with ?all in the address:
--   signed-out    sign in first;
--   set-password  the owner, and no password yet: ask them to choose one;
--   owner         the owner, a password is set (they may change it or turn it off);
--   in            already a tester (added by hand or by the password);
--   password      ask for the password;
--   not-open      no password is set, so there is nothing to type.
create function public.preview_access() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then 'signed-out'
    when public.is_app_owner(auth.uid()) then case when exists (select from public.preview_password) then 'owner' else 'set-password' end
    when exists (select from public.community_testers where user_id = auth.uid()) then 'in'
    when exists (select from public.preview_password) then 'password'
    else 'not-open'
  end
$$;

-- The owner chooses (or changes) the password; null turns it off. Answers saved/off/short/long/not-owner.
-- The owner is put on the testers list too, so everything the password opens is open to them.
create function public.set_preview_password(p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  lim jsonb := public.preview_password_limits();
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if not public.is_app_owner(me) then
    return 'not-owner';
  end if;
  if p_password is null then
    delete from public.preview_password;
    return 'off';
  end if;
  if char_length(p_password) < (lim->>'min_length')::int then
    return 'short';
  end if;
  -- bcrypt reads at most 72 bytes; past that two passwords would be the same password.
  if char_length(p_password) > (lim->>'max_length')::int or octet_length(p_password) > 72 then
    return 'long';
  end if;
  insert into public.preview_password (id, hash, set_at) values (true, extensions.crypt(p_password, extensions.gen_salt('bf', 12)), now())
    on conflict (id) do update set hash = excluded.hash, set_at = excluded.set_at;
  delete from public.preview_password_tries; -- a new password: old wrong tries say nothing about it
  insert into public.community_testers (user_id) values (me) on conflict (user_id) do nothing;
  return 'saved';
end $$;

-- A signed-in person types the password. Answers in/already/wrong/wait/busy/not-open/held.
--   wait: this account has had 5 wrong tries in the last hour; busy: everyone together has had 30.
-- One check at a time (an advisory lock), so tries sent at once can't slip past the limits.
create function public.enter_preview_password(p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  lim jsonb := public.preview_password_limits();
  stored text;
  since timestamptz;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if public.is_app_owner(me) or exists (select from public.community_testers where user_id = me) then
    return 'already';
  end if;
  select hash into stored from public.preview_password;
  if stored is null then
    return 'not-open';
  end if;
  if public.account_held(me) then
    return 'held';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.enter_preview_password'));
  since := clock_timestamp() - make_interval(secs => (lim->>'window_seconds')::int);
  delete from public.preview_password_tries where tried_at < since;
  if (select count(*) from public.preview_password_tries where user_id = me) >= (lim->>'wrong_per_account')::int then
    return 'wait';
  end if;
  if (select count(*) from public.preview_password_tries) >= (lim->>'wrong_everyone')::int then
    return 'busy';
  end if;
  -- Anything too long to be the password is a wrong try, never hashed (no slow work for a huge string).
  if p_password is not null and octet_length(p_password) <= 72 and extensions.crypt(p_password, stored) = stored then
    insert into public.community_testers (user_id, via_password) values (me, true) on conflict (user_id) do nothing;
    delete from public.preview_password_tries where user_id = me;
    return 'in';
  end if;
  insert into public.preview_password_tries (user_id) values (me);
  return 'wrong';
end $$;

-- The owner takes everyone the password let in back off the testers list; answers how many (null for anyone else).
create function public.remove_preview_guests() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  if not public.is_app_owner(auth.uid()) then
    return null;
  end if;
  delete from public.community_testers where via_password and user_id <> auth.uid();
  get diagnostics n = row_count;
  return n;
end $$;

-- Download my data: whether the person is an owner or was let in by the password, and their wrong tries kept.
create function public.my_data_part_preview_password() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('preview', jsonb_build_object(
    'owner', public.is_app_owner(auth.uid()),
    'tester', exists (select from public.community_testers where user_id = auth.uid()),
    'let_in_by_password', exists (select from public.community_testers where user_id = auth.uid() and via_password),
    'wrong_tries_kept', (select coalesce(jsonb_agg(t.tried_at order by t.tried_at), '[]'::jsonb) from public.preview_password_tries t where t.user_id = auth.uid())))
$$;

revoke all on function public.preview_password_limits(), public.is_app_owner(uuid), public.preview_access(), public.set_preview_password(text), public.enter_preview_password(text), public.remove_preview_guests(), public.my_data_part_preview_password() from public, anon, authenticated;
grant execute on function public.preview_access() to anon, authenticated;
grant execute on function public.set_preview_password(text), public.enter_preview_password(text), public.remove_preview_guests() to authenticated;
