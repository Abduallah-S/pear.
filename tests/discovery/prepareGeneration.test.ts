import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { validateCatalog } from '../../src/data/nycVenues';
import { ACTIVE_PLANNING_POLICY } from '../../src/engine/planningPolicy';
import {
  scheduleOrderedStops,
  validateSavedSchedule,
} from '../../src/engine/scheduleConstraints';
import { recalculateEditedDay } from '../../src/engine/recalculate';
import { generateTrip } from '../../src/engine/scheduler';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import {
  DEFAULT_GENERATION_ANCHOR as anchor,
  generateFromLivePool,
  prepareLiveCandidates,
} from '../../src/lib/discovery/prepareGeneration';
import { commonReportedHours } from '../../src/lib/discovery/reportedHours';
import type {
  DiscoveryPlace,
  PlaceDiscovery,
} from '../../src/lib/discovery/types';
import { getManualVenueAvailability } from '../../src/lib/venueFilters';
import type { Category, TripState, Venue } from '../../src/types/trip';

const catalog = validateCatalog(
  JSON.parse(readFileSync('public/data/nyc_venues.json', 'utf8')),
  JSON.parse(readFileSync('public/data/nyc_venue_details.json', 'utf8')),
);
const context = {
  hoursByVenue: catalog.planningHoursByVenue,
  policy: ACTIVE_PLANNING_POLICY,
};
const art: Category[] = ['Art'];
const preferences: Category[] = [
  'Food',
  'Art',
  'Nightlife',
  'Nature',
  'Architecture',
  'History',
];
const signal = new AbortController().signal;

function place(category: Category, index: number): DiscoveryPlace {
  const placeId = `${category}-${index}`;
  return {
    ...anchor,
    lng: anchor.lng + index * 0.00005,
    id: `geoapify:${placeId}`,
    name: placeId,
    categories: [category],
    source: { provider: 'geoapify', placeId },
  };
}
function provider() {
  return {
    searchLocations: vi.fn<PlaceDiscovery['searchLocations']>(),
    reverseLocation: vi.fn<PlaceDiscovery['reverseLocation']>(),
    searchNearby: vi.fn<PlaceDiscovery['searchNearby']>(
      async ({ category }) => ({
        kind: 'results',
        places: Array.from({ length: 20 }, (_, index) =>
          place(category, index),
        ),
        attribution: [],
        nextOffset: 20,
      }),
    ),
    placeHours: vi.fn<PlaceDiscovery['placeHours']>().mockResolvedValue({
      kind: 'details',
      openingHours: 'Mo-Su 09:00-22:00',
      description: 'A local venue with daily programming.',
    }),
  };
}

it.each([
  ['24/7', [[0, 1440]]],
  ['Mo-We 17:30-22:00; Th-Su 12:00-13:00, 17:30-22:00', [[1080, 1320]]],
  ['Mo-Th,Su 13:00-22:00; Fr 13:00-00:00; Sa 12:00-00:00', [[780, 1320]]],
  ['06:00-23:00', [[360, 1380]]],
  [
    'Mo-Su 16:00-02:00',
    [
      [0, 120],
      [960, 1440],
    ],
  ],
  ['Tu-Th 16:00-24:00; Fr-Sa 16:00-01:00; Su,Mo off', []],
  ['Mo-Su 09:00-17:00; PH off', []],
  ['Apr-Oct 09:00-17:00', []],
  ['by appointment', []],
  ['Mo-Su 09:00-17:00; Sa off', []],
  ['off', []],
  ['', []],
])('parses reported hours conservatively: %s', (text, expected) => {
  expect(commonReportedHours(text)).toEqual(expected);
});

it('bounds the requests, balances all six categories and preserves reported hours after JSON restoration', async () => {
  const discovery = provider();
  const result = await prepareLiveCandidates(
    discovery,
    anchor,
    preferences,
    [],
    signal,
  );
  expect(discovery.searchNearby).toHaveBeenCalledTimes(6);
  expect(discovery.placeHours).toHaveBeenCalledTimes(12);
  expect(discovery.searchNearby.mock.calls[0][0]).toMatchObject({
    category: 'Food',
    restaurantsOnly: true,
  });
  if (result.kind !== 'ready') throw new Error(result.kind);
  expect(result.venues.map(({ category }) => category).sort()).toEqual(
    [...preferences, ...preferences].sort(),
  );
  const restored: Venue = JSON.parse(JSON.stringify(result.venues[0]));
  expect(restored.description).toBe('A local venue with daily programming.');
  expect(getManualVenueAvailability(restored)).toMatchObject({
    status: 'reported',
    intervals: [[540, 1320]],
  });
});

it('drops duplicates and out-of-scope venues before Details and drops unusable hours afterwards', async () => {
  const discovery = provider();
  const shared = {
    ...place('Art', 0),
    categories: ['Art', 'Food'] as Category[],
  };
  discovery.searchNearby.mockResolvedValue({
    kind: 'results',
    places: [shared, shared, { ...place('Art', 1), lat: 40.69, lng: -73.99 }],
    attribution: [],
    nextOffset: 20,
  });
  discovery.placeHours.mockResolvedValue({
    kind: 'details',
    openingHours: 'Mo-Su off',
  });
  expect(
    await prepareLiveCandidates(discovery, anchor, art, [], signal),
  ).toEqual({ kind: 'ready', venues: [] });
  expect(discovery.placeHours.mock.calls).toEqual([
    [shared.source.placeId, signal],
  ]);
});

it.each(['missing-key', 'timed-out', 'rate-limited', 'unauthorized'] as const)(
  'surfaces %s with a complete curated fallback',
  async (kind) => {
    const discovery = provider();
    discovery.searchNearby.mockResolvedValue(
      kind === 'rate-limited' ? { kind, retryAt: 1 } : { kind },
    );
    expect(
      await prepareLiveCandidates(
        discovery,
        anchor,
        art,
        catalog.venues,
        signal,
      ),
    ).toEqual({ kind });
    expect(discovery.placeHours).not.toHaveBeenCalled();
    const interests: Category[] = ['History', 'Food'];
    expect(
      generateFromLivePool(
        catalog.venues,
        [],
        2,
        'Moderate',
        interests,
        context,
      ),
    ).toEqual({
      trip: generateTrip(catalog.venues, 2, 'Moderate', interests, context),
      usedLive: false,
    });
  },
);

it('rejects an outer-borough anchor and stops preparation when cancelled', async () => {
  const discovery = provider();
  const controller = new AbortController();
  expect(
    await prepareLiveCandidates(
      discovery,
      { lat: 40.69, lng: -73.99 },
      art,
      [],
      signal,
    ),
  ).toEqual({ kind: 'outside-manhattan' });
  expect(discovery.searchNearby).not.toHaveBeenCalled();
  discovery.searchNearby.mockImplementationOnce(async () => {
    controller.abort();
    return {
      kind: 'results',
      places: [place('Food', 0)],
      attribution: [],
      nextOffset: null,
    };
  });
  expect(
    await prepareLiveCandidates(discovery, anchor, art, [], controller.signal),
  ).toEqual({ kind: 'aborted' });
  expect(discovery.placeHours).not.toHaveBeenCalled();
});

it.each([1, 2, 3] as const)(
  'schedules real provider-shaped fixtures deterministically for %i days',
  async (days) => {
    const wait = {
      ...catalog.venues.find((venue) => venue.category === 'Food')!,
      ...anchor,
    };
    const meals = Array.from({ length: 6 }, (_, index) => ({
      ...wait,
      id: `meal-${index}`,
      openingHour: 9,
      closingHour: 22,
    }));
    const pool = await prepareLiveCandidates(
      provider(),
      anchor,
      art,
      meals,
      signal,
    );
    if (pool.kind !== 'ready') throw new Error(pool.kind);
    const output = generateFromLivePool(
      meals,
      pool.venues,
      days,
      'Relaxed',
      art,
      { policy: ACTIVE_PLANNING_POLICY },
    );
    expect(output.usedLive).toBe(true);
    expect(output.trip?.days).toHaveLength(days);
    expect(
      output.trip?.days.map(
        ({ stops }) =>
          stops.filter(({ venueId }) => venueId.startsWith('geoapify:Art'))
            .length,
      ),
    ).toEqual(Array(days).fill(2));
    expect(
      output.trip?.days.every((day) =>
        validateSavedSchedule(day, { policy: ACTIVE_PLANNING_POLICY }),
      ),
    ).toBe(true);
    expect(
      generateFromLivePool(
        meals,
        [...pool.venues].reverse(),
        days,
        'Relaxed',
        art,
        { policy: ACTIVE_PLANNING_POLICY },
      ),
    ).toEqual(output);
  },
);

it('reads only the default Details feature and handles reported hours nested in provider source data', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    new Response(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          {
            properties: {
              feature_type: 'details',
              datasource: { raw: { opening_hours: 'Mo-Su 10:00-17:00' } },
              description: 'A neighborhood museum with rotating exhibits.',
            },
          },
        ],
      }),
    ),
  );
  const discovery = createGeoapifyDiscovery({ apiKey: 'fixture', fetcher });
  expect(await discovery.placeHours('example')).toEqual({
    kind: 'details',
    openingHours: 'Mo-Su 10:00-17:00',
    description: 'A neighborhood museum with rotating exhibits.',
    hoursExpireAt: expect.any(Number),
  });
  const url = fetcher.mock.calls[0][0] as URL;
  expect(url.pathname).toBe('/v2/place-details');
  expect(url.searchParams.get('id')).toBe('example');
  expect(url.searchParams.has('features')).toBe(false);
});

it('uses restored reported hours through successive manual edits', async () => {
  const meals = Array.from({ length: 2 }, (_, index) => ({
    ...catalog.venues.find((venue) => venue.category === 'Food')!,
    ...anchor,
    id: `meal-${index}`,
    openingHour: 9,
    closingHour: 22,
  }));
  const pool = await prepareLiveCandidates(
    provider(),
    anchor,
    art,
    meals,
    signal,
  );
  if (pool.kind !== 'ready') throw new Error(pool.kind);
  const generated = generateFromLivePool(
    meals,
    pool.venues,
    1,
    'Relaxed',
    art,
    { policy: ACTIVE_PLANNING_POLICY },
  );
  let trip: TripState = JSON.parse(JSON.stringify(generated.trip));
  const venuesById = new Map(pool.venues.map((venue) => [venue.id, venue]));
  const options = {
    validationMode: 'manual' as const,
    manualAvailability: Object.fromEntries(
      pool.venues.map((venue) => [venue.id, getManualVenueAvailability(venue)]),
    ),
  };
  const apply = (stops: TripState['days'][number]['stops']) => {
    const day = recalculateEditedDay(trip, 1, stops, options);
    expect(validateSavedSchedule(day, options)).toBe(true);
    trip = { ...trip, days: [day] };
  };
  const original = trip.days[0].stops;
  const first = original.find((stop) => !stop.isMealSlot)!;
  const spare = [...venuesById.values()].filter(
    (venue) =>
      venue.category === 'Art' &&
      !original.some((stop) => stop.venueId === venue.id),
  );
  const [added, replacement] = spare;
  apply([
    ...original,
    { ...first, id: 'manual-extra', venueId: added.id, venue: added },
  ]);
  apply(
    trip.days[0].stops.map((stop) =>
      stop.id === first.id
        ? { ...stop, venueId: replacement.id, venue: replacement }
        : stop,
    ),
  );
  const ordered = [...trip.days[0].stops];
  const formerIndex = ordered.findIndex((stop) => stop.id === first.id);
  apply([
    ordered[formerIndex],
    ...ordered.filter((stop) => stop.id !== first.id),
  ]);
  expect(trip.days[0].stops.filter((stop) => !stop.isMealSlot)[0].venueId).toBe(
    replacement.id,
  );
  apply(trip.days[0].stops.filter((stop) => stop.id !== 'manual-extra'));
  expect(trip.days[0].stops).toHaveLength(original.length);
  const reported = { ...replacement, openingHour: 15 };
  expect(() =>
    scheduleOrderedStops(
      [{ ...first, venue: reported, venueId: reported.id }],
      {
        ...options,
        endMinutes: 840,
        manualAvailability: {
          [reported.id]: getManualVenueAvailability(reported),
        },
      },
    ),
  ).toThrow(/planning bounds|access windows/);
});

if (process.env.PEAR_G5_BENCH === '1') {
  it('measures curated and expanded scheduler runs without network time', async () => {
    const pool = await prepareLiveCandidates(
      provider(),
      anchor,
      preferences,
      catalog.venues,
      signal,
    );
    if (pool.kind !== 'ready') throw new Error(pool.kind);
    expect(pool.venues).toHaveLength(12);
    const expanded = [...catalog.venues, ...pool.venues];
    for (const [duration, pace] of [
      [1, 'Relaxed'],
      [2, 'Moderate'],
      [3, 'Relaxed'],
      [3, 'Packed'],
    ] as const) {
      const samples = { curated: [] as number[], expanded: [] as number[] };
      const scheduled = new Set<number>();
      const exhausted = { curated: 0, expanded: 0 };
      for (let attempt = 0; attempt < 5; attempt++) {
        for (const [label, venues] of [
          ['curated', catalog.venues],
          ['expanded', expanded],
        ] as const) {
          const start = performance.now();
          let trip: TripState;
          try {
            trip = generateTrip(venues, duration, pace, preferences, context);
          } catch (error) {
            if (
              !(error instanceof Error) ||
              !error.message.includes('deterministic search limit')
            )
              throw error;
            exhausted[label]++;
            samples[label].push(performance.now() - start);
            continue;
          }
          samples[label].push(performance.now() - start);
          expect(trip.days).toHaveLength(duration);
          expect(
            trip.days.every((day) => validateSavedSchedule(day, context)),
          ).toBe(true);
          if (label === 'expanded')
            scheduled.add(
              trip.days
                .flatMap((day) => day.stops)
                .filter((stop) => stop.venueId.startsWith('geoapify:')).length,
            );
        }
      }
      console.info({
        duration,
        pace,
        samples,
        exhausted,
        expandedLiveStops: [...scheduled],
      });
    }
  }, 60_000);
}
