-- Save password said "The sign-in service didn't accept that sign-in" (Ben, 2026-12-10). Supabase loads pg-safeupdate
-- for requests from the app, which refuses a DELETE with no WHERE at all, even inside a function ("DELETE requires a
-- WHERE clause"), and set_preview_password emptied two tables with bare deletes: saving a password (and turning it
-- off) always failed. The same function with `where true` on both; nothing else changes. Checked for every function by
-- supabase/test/test_safeupdate.py, which a plain PostgreSQL wouldn't catch.
create or replace function public.set_preview_password(p_password text) returns text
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
    delete from public.preview_password where true;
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
  delete from public.preview_password_tries where true; -- a new password: old wrong tries say nothing about it
  insert into public.community_testers (user_id) values (me) on conflict (user_id) do nothing;
  return 'saved';
end $$;
