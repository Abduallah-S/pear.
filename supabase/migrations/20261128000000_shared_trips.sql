create schema pear_private;
revoke all on schema pear_private from public;
grant usage on schema pear_private to authenticated;

create table public.pear_shared_trips (
  id uuid primary key default gen_random_uuid(),
  trip jsonb not null,
  revision integer not null default 0
);

create table pear_private.shared_trip_members (
  trip_id uuid not null references public.pear_shared_trips (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (trip_id, user_id)
);

alter table public.pear_shared_trips enable row level security;
alter table pear_private.shared_trip_members enable row level security;
revoke all on public.pear_shared_trips from public, anon, authenticated;
revoke all on pear_private.shared_trip_members from public, anon, authenticated;
grant select on public.pear_shared_trips to authenticated;

create function pear_private.is_shared_trip_member(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from pear_private.shared_trip_members
    where trip_id = p_id and user_id = (select auth.uid())
  );
$$;

revoke all on function pear_private.is_shared_trip_member(uuid) from public, anon, authenticated;
grant execute on function pear_private.is_shared_trip_member(uuid) to authenticated;

create policy "Members can read shared trips"
on public.pear_shared_trips
for select to authenticated
using (pear_private.is_shared_trip_member(id));

create function pear_private.valid_shared_trip(p_trip jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $validate$
declare
  day jsonb;
  stop jsonb;
  venue jsonb;
  travel jsonb;
  expected_day integer := 1;
  categories constant text[] := array['History', 'Art', 'Food', 'Nature', 'Architecture', 'Nightlife'];
begin
  if jsonb_typeof(p_trip) is distinct from 'object'
    or octet_length(p_trip::text) > 262144
    or jsonb_typeof(p_trip->'id') is distinct from 'string'
    or p_trip->>'city' is distinct from 'New York City'
    or jsonb_typeof(p_trip->'durationDays') is distinct from 'number'
    or p_trip->>'durationDays' not in ('1', '2', '3')
    or not coalesce(p_trip->>'pacing' in ('Relaxed', 'Moderate', 'Packed'), false)
    or jsonb_typeof(p_trip->'createdAt') is distinct from 'string'
    or jsonb_typeof(p_trip->'lastUpdated') is distinct from 'string'
    or jsonb_typeof(p_trip->'selectedCategories') is distinct from 'array'
    or jsonb_typeof(p_trip->'days') is distinct from 'array'
  then
    return false;
  end if;

  if jsonb_array_length(p_trip->'days') <> (p_trip->>'durationDays')::integer
    or exists (
      select 1 from jsonb_array_elements_text(p_trip->'selectedCategories') as category(value)
      where not coalesce(category.value = any(categories), false)
    )
  then
    return false;
  end if;

  for day in select value from jsonb_array_elements(p_trip->'days') loop
    if jsonb_typeof(day->'dayNumber') is distinct from 'number'
      or day->>'dayNumber' is distinct from expected_day::text
      or jsonb_typeof(day->'totalWalkingMiles') is distinct from 'number'
      or jsonb_typeof(day->'totalDwellHours') is distinct from 'number'
      or jsonb_typeof(day->'stops') is distinct from 'array'
    then
      return false;
    end if;

    for stop in select value from jsonb_array_elements(day->'stops') loop
      venue := stop->'venue';
      travel := stop->'travelFromPrevious';
      if jsonb_typeof(stop->'id') is distinct from 'string'
        or jsonb_typeof(stop->'venueId') is distinct from 'string'
        or jsonb_typeof(stop->'dayNumber') is distinct from 'number'
        or stop->>'dayNumber' is distinct from expected_day::text
        or not coalesce(stop->>'timeBlock' in ('Morning', 'Afternoon', 'Evening'), false)
        or jsonb_typeof(stop->'arrivalTime') is distinct from 'string'
        or jsonb_typeof(stop->'departureTime') is distinct from 'string'
        or jsonb_typeof(stop->'transitBufferMinutes') is distinct from 'number'
        or (stop ? 'isMealSlot' and jsonb_typeof(stop->'isMealSlot') <> 'boolean')
        or (stop ? 'travelFromPrevious' and (
          jsonb_typeof(travel->'distanceMiles') is distinct from 'number'
          or jsonb_typeof(travel->'durationMinutes') is distinct from 'number'
          or travel->>'mode' is distinct from 'walking'
        ))
        or jsonb_typeof(venue->'id') is distinct from 'string'
        or venue->>'id' is distinct from stop->>'venueId'
        or jsonb_typeof(venue->'name') is distinct from 'string'
        or not coalesce(venue->>'category' = any(categories), false)
        or jsonb_typeof(venue->'lat') is distinct from 'number'
        or jsonb_typeof(venue->'lng') is distinct from 'number'
        or jsonb_typeof(venue->'address') is distinct from 'string'
        or jsonb_typeof(venue->'dwellTimeMinutes') is distinct from 'number'
        or not coalesce(venue->>'costTier' in ('$', '$$', '$$$', '$$$$'), false)
        or jsonb_typeof(venue->'openingHour') is distinct from 'number'
        or jsonb_typeof(venue->'closingHour') is distinct from 'number'
        or jsonb_typeof(venue->'description') is distinct from 'string'
        or (venue ? 'imageUrl' and jsonb_typeof(venue->'imageUrl') <> 'string')
      then
        return false;
      end if;
    end loop;

    expected_day := expected_day + 1;
  end loop;

  return true;
end;
$validate$;

revoke all on function pear_private.valid_shared_trip(jsonb) from public, anon, authenticated;

create function public.pear_create_shared_trip(p_trip jsonb)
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

  insert into public.pear_shared_trips (trip)
  values (p_trip)
  returning * into shared_trip;

  insert into pear_private.shared_trip_members (trip_id, user_id)
  values (shared_trip.id, caller_id);

  return to_jsonb(shared_trip);
end;
$$;

create function public.pear_join_shared_trip(p_id uuid)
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

  insert into pear_private.shared_trip_members (trip_id, user_id)
  values (shared_trip.id, caller_id)
  on conflict do nothing;

  return to_jsonb(shared_trip);
end;
$$;

create function public.pear_update_shared_trip(p_id uuid, p_expected_revision integer, p_trip jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  shared_trip public.pear_shared_trips%rowtype;
begin
  if not pear_private.is_shared_trip_member(p_id) then
    return null;
  end if;
  if not pear_private.valid_shared_trip(p_trip) then
    raise exception 'This itinerary update could not be saved.' using errcode = '22023';
  end if;

  update public.pear_shared_trips
  set trip = p_trip, revision = revision + 1
  where id = p_id
    and revision = p_expected_revision
    and trip->>'id' = p_trip->>'id'
  returning * into shared_trip;

  if not found then
    return null;
  end if;
  return to_jsonb(shared_trip);
end;
$$;

revoke all on function public.pear_create_shared_trip(jsonb) from public, anon, authenticated;
revoke all on function public.pear_join_shared_trip(uuid) from public, anon, authenticated;
revoke all on function public.pear_update_shared_trip(uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.pear_create_shared_trip(jsonb) to authenticated;
grant execute on function public.pear_join_shared_trip(uuid) to authenticated;
grant execute on function public.pear_update_shared_trip(uuid, integer, jsonb) to authenticated;

alter publication supabase_realtime add table public.pear_shared_trips;
