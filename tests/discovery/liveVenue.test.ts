import { expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isInNewYorkCity } from '../../src/lib/discovery/nycBoundary';
import {
  isLiveVenue,
  normalizeDiscoveredVenue,
  sameVenue,
} from '../../src/lib/discovery/liveVenue';
import type { DiscoveryPlace } from '../../src/lib/discovery/types';
import {
  getManualVenueAvailability,
  isVenueOpen,
} from '../../src/lib/venueFilters';
import {
  createSharedTrip,
  joinSharedTrip,
} from '../../src/lib/storage/sharedTrip';
import type { TripState, Venue } from '../../src/types/trip';

const place: DiscoveryPlace = {
  id: 'geoapify:example',
  source: { provider: 'geoapify', placeId: 'example' },
  name: 'Example Café',
  address: '10 Broadway, New York, NY',
  categories: ['Art', 'Food'],
  lat: 40.707,
  lng: -74.011,
};

it.each([
  ['Manhattan', 40.719, -73.991],
  ['Brooklyn', 40.69, -73.99],
  ['Queens', 40.76, -73.83],
  ['Bronx', 40.83, -73.89],
  ['Staten Island', 40.6426, -74.0786],
])(
  'preserves provider identity and coordinates across filters in %s',
  (_borough, lat, lng) => {
    const point = { ...place, lat, lng };
    expect(isInNewYorkCity(point)).toBe(true);
    const art = normalizeDiscoveredVenue(point, 'Art', []);
    const food = normalizeDiscoveredVenue(point, 'Food', []);
    expect(art).toMatchObject({
      id: place.id,
      name: place.name,
      category: 'Art',
      lat,
      lng,
    });
    expect(food).toMatchObject({ id: place.id, category: 'Food' });
    expect(sameVenue(art!, food!)).toBe(true);
    expect(normalizeDiscoveredVenue(point, 'Nature', [])).toBeUndefined();
  },
);

it('prefers a matching curated record and keeps nearby distinct businesses separate', () => {
  const venue = normalizeDiscoveredVenue(place, 'Art', [])!;
  const curated: Venue = {
    ...venue,
    id: 'curated-example',
    category: 'Food',
    address: '10 Broadway',
    openingHour: 10,
    closingHour: 17,
  };
  expect(normalizeDiscoveredVenue(place, 'Art', [curated])).toBe(curated);
  for (const distinct of [
    { ...curated, name: 'Another Café' },
    { ...curated, address: '12 Broadway' },
  ]) {
    expect(normalizeDiscoveredVenue(place, 'Art', [distinct])?.id).toBe(
      place.id,
    );
  }
});

it('uses a provider description when one is available', () => {
  const venue = normalizeDiscoveredVenue(
    { ...place, description: 'A small gallery featuring local artists.' },
    'Art',
    [],
  );
  expect(venue?.description).toBe('A small gallery featuring local artists.');
});

it('leaves the description empty when the provider has none', () => {
  expect(normalizeDiscoveredVenue(place, 'Art', [])?.description).toBe('');
});

it('keeps places with distinct Japanese names at the same address separate', () => {
  const first = normalizeDiscoveredVenue(
    {
      ...place,
      name: '桜カフェ',
      address: '東京都中央区銀座1丁目',
      lat: 35.67,
      lng: 139.77,
    },
    'Food',
    [],
  );
  if (!first) throw new Error('Missing venue fixture');
  const second = { ...first, id: 'geoapify:other-cafe', name: '富士カフェ' };

  expect(sameVenue(first, second)).toBe(false);
});

it('reconstructs unknown availability from a serialized shared venue snapshot', async () => {
  const venue = normalizeDiscoveredVenue(
    { ...place, address: undefined },
    'Food',
    [],
  )!;
  const trip: TripState = {
    id: 'trip-example',
    city: 'New York City',
    durationDays: 1,
    pacing: 'Relaxed',
    selectedCategories: ['History'],
    createdAt: '',
    lastUpdated: '',
    days: [
      {
        dayNumber: 1,
        totalWalkingMiles: 0,
        totalDwellHours: 1,
        stops: [
          {
            id: 'lunch',
            venueId: venue.id,
            venue,
            dayNumber: 1,
            timeBlock: 'Afternoon',
            arrivalTime: '12:00 PM',
            departureTime: '1:00 PM',
            isMealSlot: true,
            transitBufferMinutes: 0,
          },
        ],
      },
    ],
  };
  let serialized = '';
  const rpc = vi.fn(async (name: string, args: { p_trip?: TripState }) => {
    if (name === 'pear_create_shared_trip')
      serialized = JSON.stringify(args.p_trip);
    return {
      data: { id: 'share-id', revision: 1, trip: JSON.parse(serialized) },
      error: null,
    };
  });
  const client = { rpc } as unknown as SupabaseClient;
  const { id } = await createSharedTrip(client, trip);
  const restored = (await joinSharedTrip(client, id))!.trip.days[0].stops[0]
    .venue;
  expect(restored).toEqual(venue);
  expect(isLiveVenue(restored)).toBe(true);
  expect(isVenueOpen(restored)).toBeNull();
  expect(getManualVenueAvailability(restored)).toMatchObject({
    status: 'provisional',
    intervals: [[0, 1440]],
  });
});

it('matches equivalent street suffixes without merging different street numbers', () => {
  const venue = normalizeDiscoveredVenue(
    { ...place, address: '75 9th Avenue, New York' },
    'Art',
    [],
  )!;
  const curated = { ...venue, id: 'curated', address: '75 9th Ave' };
  expect(sameVenue(venue, curated)).toBe(true);
  expect(sameVenue(venue, { ...curated, address: '77 9th Ave' })).toBe(false);
});
