alter table public.pear_shared_trips
  add column if not exists host_id uuid references auth.users (id) on delete set null,
  add column if not exists host_active boolean not null default true,
  add column if not exists active_collaborators integer not null default 0,
  add column if not exists has_collaborator_joined boolean not null default false;

alter table pear_private.shared_trip_members
  add column if not exists role text not null default 'collaborator'
    check (role in ('host', 'collaborator')),
  add column if not exists left_at timestamptz;

create or replace function pear_private.is_shared_trip_member(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from pear_private.shared_trip_members
    where trip_id = p_id
      and user_id = (select auth.uid())
      and left_at is null
  );
$$;

create or replace function pear_private.sync_shared_trip_members(p_id uuid)
returns public.pear_shared_trips
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_trip public.pear_shared_trips%rowtype;
  v_host_id uuid;
  v_host_active boolean;
  v_active_collaborators integer;
  v_has_collaborator_joined boolean;
begin
  select host_id into v_host_id
  from public.pear_shared_trips
  where id = p_id;

  if not found then
    return null;
  end if;

  if v_host_id is null then
    v_host_active := true;
    select count(*)::integer into v_active_collaborators
    from pear_private.shared_trip_members
    where trip_id = p_id and left_at is null;
    select exists (
      select 1 from pear_private.shared_trip_members
      where trip_id = p_id
    ) into v_has_collaborator_joined;
  else
    select exists (
      select 1 from pear_private.shared_trip_members
      where trip_id = p_id and user_id = v_host_id and left_at is null
    ) into v_host_active;
    select count(*)::integer into v_active_collaborators
    from pear_private.shared_trip_members
    where trip_id = p_id and user_id <> v_host_id and left_at is null;
    select exists (
      select 1 from pear_private.shared_trip_members
      where trip_id = p_id and user_id <> v_host_id
    ) into v_has_collaborator_joined;
  end if;

  update public.pear_shared_trips
  set
    host_active = v_host_active,
    active_collaborators = v_active_collaborators,
    has_collaborator_joined = v_has_collaborator_joined
  where id = p_id
  returning * into updated_trip;

  return updated_trip;
end;
$$;

revoke all on function pear_private.sync_shared_trip_members(uuid) from public, anon, authenticated;

create or replace function public.pear_create_shared_trip(p_trip jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  shared_trip public.pear_shared_trips%rowtype;
begin
  if caller_id is null then
    raise exception 'Sign in to share a trip.' using errcode = '42501';
  end if;
  if not pear_private.valid_shared_trip(p_trip) then
    raise exception 'This itinerary cannot be shared.' using errcode = '22023';
  end if;

  insert into public.pear_shared_trips (
    trip,
    host_id,
    host_active,
    active_collaborators,
    has_collaborator_joined
  )
  values (p_trip, caller_id, true, 0, false)
  returning * into shared_trip;

  insert into pear_private.shared_trip_members (trip_id, user_id, role, left_at)
  values (shared_trip.id, caller_id, 'host', null);

  return to_jsonb(shared_trip);
end;
$$;

create or replace function public.pear_join_shared_trip(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  shared_trip public.pear_shared_trips%rowtype;
begin
  if caller_id is null then
    raise exception 'Sign in to open a shared trip.' using errcode = '42501';
  end if;

  select * into shared_trip from public.pear_shared_trips where id = p_id;
  if not found then
    return null;
  end if;

  insert into pear_private.shared_trip_members (trip_id, user_id, role, left_at)
  values (
    shared_trip.id,
    caller_id,
    case when shared_trip.host_id = caller_id then 'host' else 'collaborator' end,
    null
  )
  on conflict (trip_id, user_id) do update
    set left_at = null;

  shared_trip := pear_private.sync_shared_trip_members(shared_trip.id);

  return to_jsonb(shared_trip);
end;
$$;

create or replace function public.pear_leave_shared_trip(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  shared_trip public.pear_shared_trips%rowtype;
begin
  if caller_id is null then
    raise exception 'Sign in to leave a shared trip.' using errcode = '42501';
  end if;

  update pear_private.shared_trip_members
  set left_at = now()
  where trip_id = p_id
    and user_id = caller_id
    and left_at is null;

  if not found then
    return null;
  end if;

  shared_trip := pear_private.sync_shared_trip_members(p_id);
  return to_jsonb(shared_trip);
end;
$$;

revoke all on function public.pear_leave_shared_trip(uuid) from public, anon, authenticated;
grant execute on function public.pear_leave_shared_trip(uuid) to authenticated;
