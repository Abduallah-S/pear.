-- Preserve legacy NYC shares while allowing validated destination itineraries.
create or replace function pear_private.valid_shared_trip(p_trip jsonb)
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
  destination jsonb;
  start_date text;
  expected_day integer := 1;
  categories constant text[] := array['History', 'Art', 'Food', 'Nature', 'Architecture', 'Nightlife'];
begin
  destination := p_trip->'destination';

  if jsonb_typeof(p_trip) is distinct from 'object'
    or octet_length(p_trip::text) > 262144
    or jsonb_typeof(p_trip->'id') is distinct from 'string'
    or jsonb_typeof(p_trip->'city') is distinct from 'string'
    or (
      p_trip ? 'destination'
      and (
        jsonb_typeof(destination) is distinct from 'object'
        or jsonb_typeof(destination->'id') is distinct from 'string'
        or length(destination->>'id') = 0
        or jsonb_typeof(destination->'label') is distinct from 'string'
        or length(destination->>'label') = 0
        or jsonb_typeof(destination->'lat') is distinct from 'number'
        or jsonb_typeof(destination->'lng') is distinct from 'number'
        or jsonb_typeof(destination->'countryCode') is distinct from 'string'
        or length(destination->>'countryCode') = 0
        or p_trip->>'city' is distinct from destination->>'label'
        or ((destination ? 'originalLabel') and jsonb_typeof(destination->'originalLabel') is distinct from 'string')
        or ((destination ? 'city') and jsonb_typeof(destination->'city') is distinct from 'string')
        or ((destination ? 'region') and jsonb_typeof(destination->'region') is distinct from 'string')
        or ((destination ? 'country') and jsonb_typeof(destination->'country') is distinct from 'string')
        or ((destination ? 'timeZone') and jsonb_typeof(destination->'timeZone') is distinct from 'string')
      )
    )
    or (
      not (p_trip ? 'destination')
      and p_trip->>'city' is distinct from 'New York City'
    )
    or (p_trip ? 'planningMode' and p_trip->>'planningMode' is distinct from 'automatic')
    or jsonb_typeof(p_trip->'durationDays') is distinct from 'number'
    or p_trip->>'durationDays' not in ('1', '2', '3', '4', '5', '6', '7')
    or not coalesce(p_trip->>'pacing' in ('Relaxed', 'Moderate', 'Packed'), false)
    or jsonb_typeof(p_trip->'createdAt') is distinct from 'string'
    or jsonb_typeof(p_trip->'lastUpdated') is distinct from 'string'
    or jsonb_typeof(p_trip->'selectedCategories') is distinct from 'array'
    or jsonb_typeof(p_trip->'days') is distinct from 'array'
  then
    return false;
  end if;

  if p_trip ? 'startDate' then
    start_date := p_trip->>'startDate';
    if jsonb_typeof(p_trip->'startDate') is distinct from 'string'
      or length(start_date) <> 10
      or start_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or left(start_date, 4) = '0000'
    then
      return false;
    end if;

    begin
      if make_date(
        substring(start_date, 1, 4)::integer,
        substring(start_date, 6, 2)::integer,
        substring(start_date, 9, 2)::integer
      ) + ((p_trip->>'durationDays')::integer - 1) > date '9999-12-31' then
        return false;
      end if;
    exception when datetime_field_overflow then
      return false;
    end;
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
