-- How much of a person's work their account keeps, by plan. Paste after every earlier migration. Nothing kept is
-- deleted or changed by it.
--
-- * The numbers are settings (design_space_settings), one row for Free and one for Pro, changed in the SQL editor; a
--   change holds from the next save. Pro's row is for everyone with Pro's features: Pro, the founding licence, Team.
-- * Free is as before (200 designs, 20 MiB, the newest 20 versions of a design), and a version it keeps from now on may
--   go once it is 30 days old. Versions kept before this have no such date.
-- * Pro starts at 50 MiB, not more: the whole database holds 500 MB for everyone, and stops taking new things at 400.
-- * Nobody loses anything by a limit coming down (Pro ended, or a setting lowered). A design that doesn't grow always
--   saves; nothing is deleted to get under it (a new version then takes the oldest's place, as at any limit); and the versions kept while someone had Pro stay after it, outside what
--   Free counts, deletes for room or lets run out.
-- supabase/test/test_design_space.py checks every rule here on a real PostgreSQL.

-- To change a number, in the SQL editor (sizes in bytes; 1 MiB is 1048576):
--   update public.design_space_settings set max_bytes = 100 * 1048576 where plan = 'pro';
create table public.design_space_settings (
  plan text primary key check (plan in ('free', 'pro')),
  max_designs integer not null check (max_designs between 1 and 10000),
  -- At least one design of the largest size, at most 10 GiB: a size typed in megabytes by mistake is refused.
  max_bytes bigint not null check (max_bytes between 5242880 and 10737418240),
  versions_kept integer not null check (versions_kept between 1 and 10000),
  -- Days a version is kept at least, room allowing; null for no end.
  version_days integer check (version_days between 1 and 3650),
  -- In place of save_limits()' hourBytes and nearlyFullOwnBytes; null leaves those.
  hour_bytes bigint check (hour_bytes >= 5242880),
  nearly_full_own_bytes bigint check (nearly_full_own_bytes >= 0)
);
insert into public.design_space_settings values
  ('free', 200, 20971520, 20, 30, null, null),
  -- 50 MiB, a first round of it in one hour with as much again; while the database is nearly full, 20 MiB.
  ('pro', 500, 52428800, 200, null, 104857600, 20971520);
revoke all on public.design_space_settings from public, anon, authenticated;
alter table public.design_space_settings enable row level security;
-- No policy: only the functions below read it.

alter table public.design_versions
  -- Kept while the person had Pro's space.
  add column from_pro boolean not null default false,
  -- When it may go for its age; null for never.
  add column keep_until timestamptz;

-- Whose row of the settings a person has.
create function public.space_plan(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when exists (select from public.plans p where p.user_id = p_user and p.plan in ('founding', 'pro', 'team')) then 'pro' else 'free' end
$$;

-- The limits of the person asking.
create or replace function public.design_limits() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('max_designs', s.max_designs, 'max_bytes', s.max_bytes, 'max_design_bytes', 5242880, 'max_picture_bytes', 32768,
    'versions_kept', s.versions_kept, 'version_gap_seconds', 600, 'version_days', s.version_days)
  from public.design_space_settings s where s.plan = public.space_plan(auth.uid())
$$;

-- As in 20261112140000_design_versions_session_end.sql, with the plan's limits and the rules at the top of this file.
create or replace function public.save_design_core(p_id uuid, p_expected integer, p_name text, p_source text, p_body text, p_picture text, p_saved_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  lim jsonb := public.design_limits();
  paid boolean := public.space_plan(auth.uid()) = 'pro';
  keep boolean;
  current_rev integer;
  old_bytes integer := 0;
  old_body text;
  old_saved timestamptz;
  old_written timestamptz;
  newest timestamptz;
  new_bytes integer;
  used bigint;
  n integer;
  out_row public.designs;
  oldest record;
  room bigint;
  versions_room integer;
begin
  if me is null then
    raise exception 'not signed in';
  end if;
  -- One save at a time per person, so two saves can't both fit in space only one has.
  select keep_designs into keep from public.profiles where id = me for update;
  if keep is distinct from true then
    return jsonb_build_object('status', 'off');
  end if;
  if p_body is null or octet_length(p_body) > (lim->>'max_design_bytes')::integer
     or (p_picture is not null and octet_length(p_picture) > (lim->>'max_picture_bytes')::integer) then
    return jsonb_build_object('status', 'too-big');
  end if;
  -- A save time no clock gives: refused like a file the account can't keep, so it never reaches a design.
  if p_saved_at is null or not isfinite(p_saved_at) then
    return jsonb_build_object('status', 'too-big');
  end if;
  if p_id is not null then
    select revision, bytes, body, saved_at, updated_at into current_rev, old_bytes, old_body, old_saved, old_written from public.designs where id = p_id and user_id = me;
    if not found then
      return jsonb_build_object('status', 'gone');
    end if;
    if current_rev is distinct from p_expected then
      return jsonb_build_object('status', 'changed', 'revision', current_rev);
    end if;
    -- The new size: the kept picture counts when none is sent.
    select octet_length(p_body) + coalesce(octet_length(coalesce(p_picture, picture)), 0) into new_bytes from public.designs where id = p_id;
  else
    new_bytes := octet_length(p_body) + coalesce(octet_length(p_picture), 0);
    select count(*) into n from public.designs where user_id = me;
    if n >= (lim->>'max_designs')::integer then
      return jsonb_build_object('status', 'full');
    end if;
  end if;
  -- Versions never cost a save: whether it fits is decided by the designs alone. A design that doesn't grow always
  -- saves, so someone over a limit that came down can go on working on what they have.
  select coalesce(sum(bytes), 0) into used from public.designs where user_id = me;
  if new_bytes > old_bytes and used - old_bytes + new_bytes > (lim->>'max_bytes')::bigint then
    return jsonb_build_object('status', 'full');
  end if;
  -- The most kept after this save: the limit, or what is kept now when that is already more (a limit that came down).
  select greatest((lim->>'max_bytes')::bigint, used + coalesce(sum(v.bytes), 0)),
         greatest((lim->>'versions_kept')::integer, (count(*) filter (where v.design_id = p_id))::integer)
    into room, versions_room from public.design_versions v where v.user_id = me and (paid or not v.from_pro);
  if p_id is null then
    insert into public.designs (user_id, name, source, body, picture, saved_at)
      values (me, p_name, p_source, p_body, p_picture, p_saved_at)
      returning * into out_row;
  else
    update public.designs set name = p_name, source = p_source, body = p_body, picture = coalesce(p_picture, picture),
        saved_at = p_saved_at, updated_at = now(), revision = revision + 1
      where id = p_id and user_id = me and revision = p_expected
      returning * into out_row;
    if not found then
      return jsonb_build_object('status', 'gone'); -- deleted by another request since it was read above
    end if;
    -- The copy just replaced, kept as a version when it is a different state and either it reached the account
    -- (server time) long enough after the newest version did, or it stood in the account that long before this
    -- save (the state a session ended in). A copy labelled with no real time is not kept.
    if old_body is distinct from p_body and isfinite(old_saved) then
      select max(kept_at) into newest from public.design_versions where design_id = p_id;
      if newest is null or old_written - newest >= make_interval(secs => (lim->>'version_gap_seconds')::integer)
         or now() - old_written >= make_interval(secs => (lim->>'version_gap_seconds')::integer) then
        insert into public.design_versions (design_id, user_id, saved_at, body, kept_at, from_pro, keep_until)
          values (p_id, me, old_saved, old_body, old_written, paid, now() + make_interval(days => (lim->>'version_days')::integer))
          on conflict (design_id, saved_at) do nothing;
      end if;
      delete from public.design_versions where design_id = p_id and (paid or not from_pro) and saved_at not in
        (select v.saved_at from public.design_versions v where v.design_id = p_id and (paid or not v.from_pro) order by v.kept_at desc, v.saved_at desc limit versions_room);
    end if;
  end if;
  if paid then
    -- Pro takes on the versions kept before it, so none of them runs out now or after Pro ends.
    update public.design_versions set from_pro = true, keep_until = null where user_id = me and (not from_pro or keep_until is not null);
  else
    delete from public.design_versions where user_id = me and keep_until <= now();
  end if;
  -- Over the space with the versions: the person's versions that reached the account first go first (without Pro, never
  -- one Pro kept).
  loop
    select (select coalesce(sum(bytes), 0) from public.designs where user_id = me)
         + (select coalesce(sum(bytes), 0) from public.design_versions where user_id = me and (paid or not from_pro)) into used;
    exit when used <= room;
    select design_id, saved_at into oldest from public.design_versions where user_id = me and (paid or not from_pro) order by kept_at, saved_at, design_id limit 1;
    exit when not found;
    delete from public.design_versions where design_id = oldest.design_id and saved_at = oldest.saved_at;
  end loop;
  return jsonb_build_object('status', 'saved', 'id', out_row.id, 'revision', out_row.revision, 'updated_at', out_row.updated_at);
end $$;

-- As in 20261222190000_account_limits.sql, with the plan's own hour and own room.
create or replace function public.save_design(p_id uuid, p_expected integer, p_name text, p_source text, p_body text, p_picture text, p_saved_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  lim jsonb := public.save_limits();
  mine public.design_space_settings;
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
  select * into mine from public.design_space_settings where plan = public.space_plan(me);
  nearly := pg_catalog.pg_database_size(pg_catalog.current_database()) > (lim->>'nearlyFullBytes')::bigint;
  if nearly then
    select coalesce(sum(d.bytes), 0), coalesce(sum(d.bytes) filter (where d.id = p_id), 0),
           sent + case when p_picture is null then coalesce(max(octet_length(d.picture)) filter (where d.id = p_id), 0) else 0 end
      into used, old_bytes, new_bytes from public.designs d where d.user_id = me;
    if new_bytes > old_bytes and used - old_bytes + new_bytes > coalesce(mine.nearly_full_own_bytes, (lim->>'nearlyFullOwnBytes')::bigint) then
      return jsonb_build_object('status', 'full', 'why', 'service');
    end if;
  end if;
  who_key := public.identity_key(me);
  again := greatest(
    public.save_fits_at(who_key, 'designs', sent, interval '1 hour', case when nearly then (lim->>'nearlyFullHourBytes')::bigint else coalesce(mine.hour_bytes, (lim->>'hourBytes')::bigint) end),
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

-- What counts in the person's space: the designs and their versions, and apart, the versions kept from a Pro that has
-- ended. `over`: the designs alone are past a limit, so nothing is added and no design grows until some go.
create or replace function public.my_design_space() returns jsonb
language sql stable security definer set search_path = '' as $$
  with l as (select public.design_limits() as lim, public.space_plan(auth.uid()) = 'pro' as paid),
    d as (select count(*) as n, coalesce(sum(bytes), 0) as bytes from public.designs where user_id = auth.uid()),
    v as (select coalesce(sum(x.bytes) filter (where l.paid or not x.from_pro), 0) as counted, coalesce(sum(x.bytes) filter (where not l.paid and x.from_pro), 0) as apart
          from l left join public.design_versions x on x.user_id = auth.uid())
  select l.lim || jsonb_build_object('designs', d.n, 'bytes', d.bytes + v.counted, 'version_bytes', v.counted, 'pro_version_bytes', v.apart,
    'over', d.n > (l.lim->>'max_designs')::integer or d.bytes > (l.lim->>'max_bytes')::bigint)
  from l, d, v
$$;

-- As in 20261105180000_design_versions.sql, with how long each is kept.
create or replace function public.my_data_part_design_versions() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('design_versions', coalesce(jsonb_agg(jsonb_build_object('design_id', v.design_id, 'saved_at', v.saved_at, 'kept_at', v.kept_at, 'kept_with_pro', v.from_pro, 'keep_until', v.keep_until, 'file', v.body) order by v.design_id, v.saved_at), '[]'::jsonb))
  from public.design_versions v where v.user_id = auth.uid()
$$;

revoke all on function public.space_plan(uuid), public.design_limits(), public.save_design_core(uuid, integer, text, text, text, text, timestamptz), public.save_design(uuid, integer, text, text, text, text, timestamptz),
  public.my_design_space(), public.my_data_part_design_versions() from public, anon, authenticated;
grant execute on function public.design_limits(), public.save_design(uuid, integer, text, text, text, text, timestamptz), public.my_design_space() to authenticated;
