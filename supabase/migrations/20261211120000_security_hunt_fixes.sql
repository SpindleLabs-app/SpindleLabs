-- Fixes from the security hunt of 2026-12-11 (private tracking issue SpindleLabs-app/bug-reports#8). Nothing here
-- changes what a person sees in normal use; every limit is a tightening. Paste after every earlier migration.
-- supabase/test/test_security_1211.py checks each part on a real PostgreSQL.
--
--  1. Preview password (A1, A2): wrong tries are kept by a salted hash of the person's sign-in address for their hour,
--     so deleting the account and signing in again no longer gives five fresh tries, and the "everyone" limit counts
--     PEOPLE who guessed wrong (30 an hour), not tries, so six guessers can't lock Ben's friends out.
--  2. Reports (A3): each report says whether it was signed in when made, so a reporter deleting their account neither
--     frees room under the 200-a-link cap nor uses up the signed-out reports' own 20.
--  3. display_name_key (A5): closed to the browser (the app never calls it; set_display_name still does).
--  4. Library files (G1): an account with files in the library bucket is deleted only through the billing function,
--     which deletes the files through Storage first (library_files_of). library_orphan_files() lists, for the owner in the SQL
--     editor, files left by accounts deleted before this fix, to delete in the dashboard.
--  5. Project ceiling (G4): past 400 MB of database, save_design, share_design, begin_publish and live_start answer
--     "full" and live_step "busy" (answers the app already handles). Each is wrapped: the old function is renamed
--     <name>_core, closed to the browser, and called by a new <name> that checks first.
--  6. Live design (D1/G3, D2, D4): what one person's sessions keep is capped (224 MiB: one session of the largest
--     project at its busiest), half-sent copies and changes untouched for 70 minutes are deleted, removing someone
--     gives the session a new link (the old ones still let back only people already in it), and reading back is
--     capped at 200 MiB an hour and 500 MiB a day a person (answered "busy").
--  7. Bug reports (B1): at most 20 MiB of designs and pictures a day from one sender.

-- 1. Preview password ------------------------------------------------------------------------------------------------

-- A random key, made here and never shown, so a stored hash can't be looked up from a list of addresses.
create table public.identity_salt (
  id boolean primary key default true check (id),
  salt bytea not null default extensions.gen_random_bytes(32)
);
insert into public.identity_salt default values;
revoke all on public.identity_salt from anon, authenticated;
alter table public.identity_salt enable row level security;

-- Who a person is across deleting their account and signing in again: HMAC-SHA-256 of their sign-in address (lower
-- case, spaces trimmed; the account id when there is none). Server only.
create function public.identity_key(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select encode(extensions.hmac(convert_to(lower(btrim(coalesce(u.email, u.id::text))), 'UTF8'), (select salt from public.identity_salt), 'sha256'), 'hex')
  from auth.users u where u.id = p_user
$$;

alter table public.preview_password_tries drop constraint preview_password_tries_pkey;
alter table public.preview_password_tries drop constraint preview_password_tries_user_id_fkey;
alter table public.preview_password_tries alter column user_id drop not null;
alter table public.preview_password_tries add constraint preview_password_tries_user_id_fkey foreign key (user_id) references auth.users (id) on delete set null;
alter table public.preview_password_tries add column who text;
update public.preview_password_tries set who = public.identity_key(user_id) where true;
delete from public.preview_password_tries where who is null;
alter table public.preview_password_tries alter column who set not null;
alter table public.preview_password_tries add constraint preview_password_tries_who check (who ~ '^[0-9a-f]{64}$');
create index preview_password_tries_who_at on public.preview_password_tries (who, tried_at);

create or replace function public.preview_password_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('min_length', 10, 'max_length', 64, 'wrong_per_account', 5, 'wrong_people_everyone', 30, 'window_seconds', 3600)
$$;

-- As in 20261202120000_preview_password.sql (its comment lists the answers), with the tries kept by identity_key: the
-- person's own five survive deleting the account, and "busy" means 30 different people guessed wrong this hour (it
-- stops only someone new; a person already counted keeps their own five).
create or replace function public.enter_preview_password(p_password text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  lim jsonb := public.preview_password_limits();
  stored text;
  since timestamptz;
  mine_key text;
  mine integer;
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
  mine_key := public.identity_key(me);
  select count(*) into mine from public.preview_password_tries where who = mine_key;
  if mine >= (lim->>'wrong_per_account')::int then
    return 'wait';
  end if;
  if mine = 0 and (select count(distinct who) from public.preview_password_tries) >= (lim->>'wrong_people_everyone')::int then
    return 'busy';
  end if;
  -- Anything too long to be the password is a wrong try, never hashed (no slow work for a huge string).
  if p_password is not null and octet_length(p_password) <= 72 and extensions.crypt(p_password, stored) = stored then
    insert into public.community_testers (user_id, via_password) values (me, true) on conflict (user_id) do nothing;
    delete from public.preview_password_tries where who = mine_key;
    return 'in';
  end if;
  insert into public.preview_password_tries (user_id, who) values (me, mine_key);
  return 'wrong';
end $$;

-- 2. Reports ---------------------------------------------------------------------------------------------------------

alter table public.share_reports add column signed_in boolean not null default false;
update public.share_reports set signed_in = true where reporter is not null;

-- Set from the reporter as the report is made, whoever inserts it.
create function public.share_report_signed_in() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.signed_in := new.reporter is not null;
  return new;
end $$;
create trigger share_reports_signed_in before insert on public.share_reports for each row execute function public.share_report_signed_in();

-- As in 20261111120000_shares.sql (its comment lists the answers), with the link's two caps counted by signed_in.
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
  -- One report at a time per link, so the caps below hold under racing reports.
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
end $$;

-- 3. display_name_key ------------------------------------------------------------------------------------------------

revoke execute on function public.display_name_key(text) from public, anon, authenticated;

-- 4. Library files ---------------------------------------------------------------------------------------------------

-- The names of every file of the person's in the library bucket (their entries' files, and anything they uploaded).
-- For the billing function, which deletes them through Storage before deleting the account. Server only.
create function public.library_files_of(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(o.name order by o.name), '[]'::jsonb) from storage.objects o
  where o.bucket_id = 'library'
    and (o.owner_id = p_user::text
         or exists (select from public.library_entries e where e.user_id = p_user and o.name = public.library_file_name(e.id)))
$$;

-- For the owner in the SQL editor (`select library_orphan_files();`; closed to the browser): files in the library
-- bucket whose entry is gone (left by accounts deleted before this fix), with their sizes, to delete in the
-- dashboard's Storage page.
create function public.library_orphan_files() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', o.name, 'bytes', coalesce((o.metadata->>'size')::bigint, 0)) order by o.name), '[]'::jsonb)
  from storage.objects o
  where o.bucket_id = 'library'
    and not exists (select from public.library_entries e where e.id = public.library_entry_of(o.name))
$$;

-- As in 20261105000000_payments.sql, and while the person has files in the library bucket only the billing function
-- may delete the account (Storage files have no foreign key to the account, so they would stay, and the space and
-- daily limits, counted from the entries, would start again for the next account).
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
  delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.identity_key(uuid), public.share_report_signed_in(), public.library_files_of(uuid), public.library_orphan_files() from public, anon, authenticated;
grant execute on function public.library_files_of(uuid) to service_role;

-- 5. Project ceiling -------------------------------------------------------------------------------------------------

-- Supabase's Free plan makes the database read-only past 500 MB; refusing new things at 400 MB keeps it writable
-- (deleting, signing in, turning things off) whoever fills it.
create function public.project_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('maxDatabaseBytes', 400000000::bigint)
$$;

create function public.project_full() returns boolean
language sql stable security definer set search_path = '' as $$
  select pg_catalog.pg_database_size(pg_catalog.current_database()) > (public.project_limits()->>'maxDatabaseBytes')::bigint
$$;

alter function public.save_design(uuid, integer, text, text, text, text, timestamptz) rename to save_design_core;
create function public.save_design(p_id uuid, p_expected integer, p_name text, p_source text, p_body text, p_picture text, p_saved_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and public.project_full() then
    return jsonb_build_object('status', 'full');
  end if;
  return public.save_design_core(p_id, p_expected, p_name, p_source, p_body, p_picture, p_saved_at);
end $$;

alter function public.share_design(text, text, text) rename to share_design_core;
create function public.share_design(p_name text, p_body text, p_picture text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and public.project_full() then
    return jsonb_build_object('status', 'full');
  end if;
  return public.share_design_core(p_name, p_body, p_picture);
end $$;

alter function public.begin_publish(text, text, text, text[], text) rename to begin_publish_core;
create function public.begin_publish(p_title text, p_description text, p_licence text, p_tags text[], p_picture text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and public.project_full() then
    return jsonb_build_object('status', 'full');
  end if;
  return public.begin_publish_core(p_title, p_description, p_licence, p_tags, p_picture);
end $$;

alter function public.live_start(text) rename to live_start_core;
create function public.live_start(p_design_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and public.project_full() then
    return jsonb_build_object('status', 'full');
  end if;
  return public.live_start_core(p_design_name);
end $$;

-- 6. Live design -----------------------------------------------------------------------------------------------------

alter table public.live_usage drop constraint live_usage_kind_check;
alter table public.live_usage add constraint live_usage_kind_check check (kind in ('start', 'send', 'read'));

-- The keep and read caps (sizes in UTF-8 bytes). keptBytesPerPerson fits one session of the largest project at its
-- busiest: its complete copy (342 x 200 KB), 20 MB of steps, a big change as large as a copy and a new copy on its
-- way (220.4 MiB), so no session can be stuck below it.
create function public.live_guard_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'keptBytesPerPerson', 234881024, -- steps and copies kept by all the sessions one person started (224 MiB)
    'staleMinutes', 70,              -- a half-sent copy or change nobody added to for this long is deleted
    'readBytesPerHour', 209715200,   -- catch-up answers one person may read an hour (200 MiB)
    'readBytesPerDay', 524288000     -- and a day (500 MiB)
  )
$$;

-- Bytes kept for the sessions `p_user` started: every step, piece and copy, whole or half-sent. Server only.
create function public.live_kept_bytes(p_user uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(octet_length(st.message)) from public.live_steps st join public.live_sessions s on s.id = st.session_id where s.owner_id = p_user), 0)::bigint
       + coalesce((select sum(octet_length(sp.message)) from public.live_sync_parts sp join public.live_sessions s on s.id = sp.session_id where s.owner_id = p_user), 0)::bigint
$$;

-- Deletes a half-sent change (pieces past last_seq) and a half-sent copy (not the complete one) when nothing was
-- added to them for staleMinutes: of one session, or of every session when p_session is null. Past the hourly caps a
-- sender waits at most an hour, so 70 minutes never takes one that is still coming.
create function public.live_drop_stale(p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  cutoff timestamptz := now() - make_interval(mins => (public.live_guard_limits()->>'staleMinutes')::int);
begin
  delete from public.live_steps st using public.live_sessions s
  where st.session_id = s.id and (p_session is null or s.id = p_session) and st.seq > s.last_seq
    and not exists (select from public.live_steps n where n.session_id = s.id and n.seq > s.last_seq and n.at >= cutoff);
  delete from public.live_sync_parts sp using public.live_sessions s
  where sp.session_id = s.id and (p_session is null or s.id = p_session)
    and (sp.seq, sp.hash) is distinct from (s.sync_seq, s.sync_hash)
    and not exists (select from public.live_sync_parts n where n.session_id = s.id and n.seq = sp.seq and n.hash = sp.hash and n.at >= cutoff);
end $$;

-- As in 20261210150000_live.sql, and half-sent copies and changes too.
create or replace function public.live_cleanup() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.live_sessions where last_active_at < now() - interval '24 hours';
  delete from public.live_usage where at < now() - interval '1 day';
  perform public.live_drop_stale(null);
end $$;

-- live_step as in 20261211010000_live_big_change.sql, after two checks for the pen holder: the project's ceiling and
-- the session starter's kept bytes. Both answer "busy" (the app waits and tries again; a complete copy or the stale
-- cleanup makes room).
alter function public.live_step(uuid, bigint, text) rename to live_step_core;
create function public.live_step(p_session uuid, p_seq bigint, p_message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.live_sessions;
  mid uuid;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if public.live_on() then
    select * into s from public.live_sessions where id = p_session for update;
    if found then
      perform public.live_drop_stale(s.id);
      perform public.live_let_lapsed_go(s.id);
      select * into s from public.live_sessions where id = p_session;
      mid := public.live_me(s.id);
      if mid is not null and s.pen_holder = mid
         and (public.project_full()
              or public.live_kept_bytes(s.owner_id) + coalesce(octet_length(p_message), 0) > (public.live_guard_limits()->>'keptBytesPerPerson')::bigint) then
        return jsonb_build_object('status', 'busy');
      end if;
    end if;
  end if;
  return public.live_step_core(p_session, p_seq, p_message);
end $$;

-- The read caps: a member past them is answered "busy" (nothing read, nothing counted); every "ok" answer is counted
-- by its size as sent. Outsiders get the old answers, uncounted.
create function public.live_may_read(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.live_me(p_session) is null
      or ((select coalesce(sum(u.bytes), 0) from public.live_usage u where u.user_id = auth.uid() and u.kind = 'read' and u.at > now() - interval '1 hour')
            < (public.live_guard_limits()->>'readBytesPerHour')::bigint
          and (select coalesce(sum(u.bytes), 0) from public.live_usage u where u.user_id = auth.uid() and u.kind = 'read' and u.at > now() - interval '1 day')
            < (public.live_guard_limits()->>'readBytesPerDay')::bigint)
$$;

alter function public.live_since(uuid, bigint, integer) rename to live_since_core;
create function public.live_since(p_session uuid, p_seq bigint, p_part integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  answer jsonb;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if not public.live_may_read(p_session) then
    return jsonb_build_object('status', 'busy');
  end if;
  answer := public.live_since_core(p_session, p_seq, p_part);
  if answer->>'status' = 'ok' then
    insert into public.live_usage (session_id, user_id, kind, bytes) values (p_session, auth.uid(), 'read', octet_length(answer::text));
  end if;
  return answer;
end $$;

alter function public.live_sync(uuid, integer) rename to live_sync_core;
create function public.live_sync(p_session uuid, p_part integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  answer jsonb;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if not public.live_may_read(p_session) then
    return jsonb_build_object('status', 'busy');
  end if;
  answer := public.live_sync_core(p_session, p_part);
  if answer->>'status' = 'ok' then
    insert into public.live_usage (session_id, user_id, kind, bytes) values (p_session, auth.uid(), 'read', octet_length(answer::text));
  end if;
  return answer;
end $$;

-- Links a session had before someone was removed (SHA-256 of the token, as live_sessions keeps it): they let back
-- only people already in the session, never anyone new. Gone with the session.
create table public.live_old_tokens (
  token_hash bytea primary key,
  session_id uuid not null references public.live_sessions (id) on delete cascade
);
create index live_old_tokens_session on public.live_old_tokens (session_id);
revoke all on public.live_old_tokens from anon, authenticated;
alter table public.live_old_tokens enable row level security;

-- As in 20261210150000_live.sql, and the session gets a new link, given to the owner as `token`.
create or replace function public.live_remove(p_session uuid, p_member uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.live_sessions;
  tok text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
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
  if s.owner_id is distinct from me or public.live_me(s.id) is null then
    return jsonb_build_object('status', 'not-owner');
  end if;
  if p_member is null or p_member = public.live_me(s.id)
     or not exists (select from public.live_members where id = p_member and session_id = s.id and removed_at is null) then
    return jsonb_build_object('status', 'bad');
  end if;
  update public.live_members set removed_at = now(), asked_no = null where id = p_member;
  perform public.live_send(s.id, 'moved', jsonb_build_object('session', s.id));
  insert into public.live_old_tokens (token_hash, session_id) values (s.token_hash, s.id) on conflict (token_hash) do nothing;
  update public.live_sessions set topic = replace(gen_random_uuid()::text, '-', ''), token_hash = sha256(convert_to(tok, 'UTF8')), last_active_at = now() where id = s.id;
  if (select pen_holder from public.live_sessions where id = s.id) = p_member then
    perform public.live_move_pen(s.id, null);
  end if;
  return jsonb_build_object('status', 'removed', 'token', tok);
end $$;

-- As in 20261210150000_live.sql, and an old link (live_old_tokens) finds the session only for someone already in it.
create or replace function public.live_join(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s public.live_sessions;
  m public.live_members;
  c smallint;
  h bytea;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  if not public.live_on() then
    return jsonb_build_object('status', 'off');
  end if;
  if public.account_held(me) then
    return jsonb_build_object('status', 'held');
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('status', 'gone');
  end if;
  perform public.live_cleanup();
  h := sha256(convert_to(p_token, 'UTF8'));
  select * into s from public.live_sessions where token_hash = h for update;
  if not found then
    select ls.* into s from public.live_old_tokens o join public.live_sessions ls on ls.id = o.session_id where o.token_hash = h for update of ls;
    if not found or not exists (select from public.live_members where session_id = s.id and user_id = me) then
      return jsonb_build_object('status', 'gone');
    end if;
  end if;
  select * into m from public.live_members where session_id = s.id and user_id = me;
  if found and m.removed_at is not null then
    return jsonb_build_object('status', 'removed');
  end if;
  if found and m.left_at is null then
    return jsonb_build_object('status', 'already', 'session', s.id, 'topic', s.topic, 'me', m.id);
  end if;
  if (select count(*) from public.live_members where session_id = s.id and left_at is null and removed_at is null) >= 32 then
    return jsonb_build_object('status', 'full');
  end if;
  select min(x)::smallint into c from generate_series(0, 31) x
  where x not in (select colour from public.live_members where session_id = s.id and left_at is null and removed_at is null);
  if m.id is null then
    insert into public.live_members (session_id, user_id, colour) values (s.id, me, c) returning * into m;
  else
    update public.live_members set left_at = null, colour = c, joined_at = now(), seen_at = now(), asked_no = null where id = m.id returning * into m;
  end if;
  update public.live_sessions set last_active_at = now() where id = s.id;
  perform public.live_send(s.id, 'members', jsonb_build_object('session', s.id));
  return jsonb_build_object('status', 'joined', 'session', s.id, 'topic', s.topic, 'me', m.id);
end $$;

revoke all on function
  public.project_limits(), public.project_full(),
  public.save_design_core(uuid, integer, text, text, text, text, timestamptz), public.save_design(uuid, integer, text, text, text, text, timestamptz),
  public.share_design_core(text, text, text), public.share_design(text, text, text),
  public.begin_publish_core(text, text, text, text[], text), public.begin_publish(text, text, text, text[], text),
  public.live_start_core(text), public.live_start(text),
  public.live_step_core(uuid, bigint, text), public.live_step(uuid, bigint, text),
  public.live_since_core(uuid, bigint, integer), public.live_since(uuid, bigint, integer),
  public.live_sync_core(uuid, integer), public.live_sync(uuid, integer),
  public.live_guard_limits(), public.live_kept_bytes(uuid), public.live_drop_stale(uuid), public.live_may_read(uuid)
from public, anon, authenticated;
grant execute on function
  public.save_design(uuid, integer, text, text, text, text, timestamptz), public.share_design(text, text, text),
  public.begin_publish(text, text, text, text[], text), public.live_start(text), public.live_step(uuid, bigint, text),
  public.live_since(uuid, bigint, integer), public.live_sync(uuid, integer)
to authenticated;

-- 7. Bug reports -----------------------------------------------------------------------------------------------------

create or replace function public.bug_report_limits() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('per_sender_hour', 5, 'per_sender_day', 15, 'all_day', 200, 'design_bytes_day', 100 * 1024 * 1024,
                            'bytes_per_sender_day', 20 * 1024 * 1024)
$$;

-- As in 20261111010000_bug_report_limits.sql, and one sender's designs and pictures together stay within
-- bytes_per_sender_day (a report without either always fits).
create or replace function public.bug_report_allowed(p_sender text, p_bytes bigint) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  lim jsonb := public.bug_report_limits();
begin
  if p_sender is null or p_sender !~ '^[0-9a-f]{64}$' then
    raise exception 'not a sender hash';
  end if;
  if p_bytes is null or p_bytes < 0 then
    raise exception 'not a size';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.bug_report_allowed'));
  delete from public.bug_report_log where at < now() - interval '1 day';
  if (select count(*) from public.bug_report_log where sender = p_sender and at > now() - interval '1 hour') >= (lim ->> 'per_sender_hour')::int
     or (select count(*) from public.bug_report_log where sender = p_sender) >= (lim ->> 'per_sender_day')::int
     or (select count(*) from public.bug_report_log) >= (lim ->> 'all_day')::int
     or (select coalesce(sum(bytes), 0) from public.bug_report_log) + p_bytes > (lim ->> 'design_bytes_day')::bigint
     or (select coalesce(sum(bytes), 0) from public.bug_report_log where sender = p_sender) + p_bytes > (lim ->> 'bytes_per_sender_day')::bigint then
    return false;
  end if;
  insert into public.bug_report_log (sender, bytes) values (p_sender, p_bytes);
  return true;
end;
$$;
