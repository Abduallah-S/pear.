import { describe, expect, it } from 'vitest';
import { generateWorldwideTrip } from '../../src/lib/discovery/prepareGeneration';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import { reportedAvailability } from '../../src/lib/discovery/reportedHours';
import type {
  DiscoveryPlace,
  PlaceDiscovery,
} from '../../src/lib/discovery/types';
import type { Category } from '../../src/types/trip';

const paris = {
  id: 'paris',
  label: 'Paris',
  countryCode: 'FR',
  timeZone: 'Europe/Paris',
  lat: 48.85,
  lng: 2.35,
};

function fixture(
  activities: number,
  restaurants: number,
  hours = 'Mo-Su 09:00-22:00',
) {
  const calls: string[] = [];
  const provider: PlaceDiscovery = {
    async searchNearby({ category, offset = 0 }) {
      const count = category === 'Food' ? restaurants : activities;
      calls.push(`${category}:${offset}`);
      const places: DiscoveryPlace[] = Array.from(
        { length: Math.min(20, count - offset) },
        (_, index) => {
          const name = `${category}-${index + offset}`;
          return {
            ...paris,
            id: `geoapify:${name}`,
            name,
            categories: [category],
            source: { provider: 'geoapify', placeId: name },
          };
        },
      );
      return {
        kind: 'results',
        places,
        attribution: [],
        nextOffset: count > offset + 20 ? offset + 20 : null,
      };
    },
    async placeHours(id) {
      calls.push(id);
      return { kind: 'details', openingHours: hours };
    },
    async searchLocations() {
      return { kind: 'unavailable' };
    },
    async reverseLocation() {
      return { kind: 'unavailable' };
    },
  };
  return { provider, calls };
}

describe('worldwide automatic generation', () => {
  it('admits a 5 km provider search for generation and keeps the normal discovery radius limit', async () => {
    const filters: string[] = [];
    const provider = createGeoapifyDiscovery({
      apiKey: 'fixture',
      fetcher: async (input) => {
        filters.push(new URL(String(input)).searchParams.get('filter') ?? '');
        return Response.json({ type: 'FeatureCollection', features: [] });
      },
    });
    const query = {
      area: { kind: 'radius' as const, center: paris, radiusMeters: 5000 },
      category: 'Art' as const,
    };
    expect((await provider.searchNearby(query)).kind).toBe('invalid-query');
    expect(
      (await provider.searchNearby({ ...query, purpose: 'generation' })).kind,
    ).toBe('results');
    expect(filters).toEqual(['circle:2.35,48.85,5000']);
  });

  it('checks the destination before Details and distinguishes routing failure from missing coverage', async () => {
    const { provider, calls } = fixture(2, 2);
    const search = provider.searchNearby;
    provider.searchNearby = async (query, signal) => {
      const page = await search(query, signal);
      if (page.kind !== 'results' || query.category === 'Food') return page;
      return {
        ...page,
        places: [
          ...page.places.map((place) => ({ ...place, lng: paris.lng + 0.02 })),
          {
            ...page.places[0],
            id: 'geoapify:WrongCountry',
            name: 'WrongCountry',
            countryCode: 'DE',
          },
          {
            ...page.places[0],
            id: 'geoapify:FarAway',
            name: 'FarAway',
            lat: 40.74,
          },
        ],
      };
    };
    const result = await generateWorldwideTrip(
      provider,
      {
        destination: paris,
        anchor: paris,
        duration: 1,
        pace: 'Relaxed',
        interests: ['Art'],
      },
      new AbortController().signal,
    );
    expect(result.kind).toBe('infeasible');
    expect(result.eligibleVenues).toBe(4);
    expect(result.requests.details).toBe(4);
    expect(calls).not.toContain('WrongCountry');
    expect(calls).not.toContain('FarAway');
  });

  it.each([
    [1, 'Relaxed', 'History', 4],
    [2, 'Moderate', 'Nature', 5],
    [3, 'Packed', 'Architecture', 6],
    [4, 'Relaxed', 'Nightlife', 4],
    [5, 'Moderate', 'Art', 5],
    [6, 'Relaxed', 'Food', 4],
  ] as const)(
    'generates %i undated %s days for %s',
    async (duration, pace, interest, stopsPerDay) => {
      const { provider, calls } = fixture(35, 35);
      const result = await generateWorldwideTrip(
        provider,
        {
          destination: paris,
          anchor: paris,
          duration,
          pace,
          interests: [interest],
        },
        new AbortController().signal,
      );
      expect(result.kind).toBe('generated');
      if (result.kind !== 'generated') throw new Error(result.kind);
      expect(result.trip.days).toHaveLength(duration);
      expect(
        result.trip.days.every(
          (day) =>
            day.stops.length === stopsPerDay &&
            day.stops.filter((stop) => stop.isMealSlot).length === 2,
        ),
      ).toBe(true);
      expect(
        calls.filter((call) => /:\d+$/.test(call)).length,
      ).toBeLessThanOrEqual(interest === 'Food' ? 2 : 4);
    },
  );

  it('reuses places across days only under the approved revisit policy and re-times them for each weekday', async () => {
    const { provider } = fixture(4, 2, 'Sa 09:00-22:00; Su 10:15-22:00');
    const input = {
      destination: paris,
      anchor: paris,
      startDate: '2026-03-28',
      duration: 2 as const,
      interests: ['Art' satisfies Category],
    };
    const signal = new AbortController().signal;
    expect(
      (
        await generateWorldwideTrip(
          provider,
          { ...input, pace: 'Relaxed' },
          signal,
        )
      ).kind,
    ).toBe('insufficient-coverage');
    const result = await generateWorldwideTrip(
      provider,
      { ...input, pace: 'Packed' },
      signal,
    );
    expect(result.kind).toBe('generated');
    if (result.kind !== 'generated') throw new Error(result.kind);
    expect(result.trip.days.map((day) => day.stops[0].arrivalTime)).toEqual([
      '9:00 AM',
      '10:15 AM',
    ]);
    expect(
      new Set(
        result.trip.days.flatMap((day) =>
          day.stops.map((stop) => stop.venueId),
        ),
      ).size,
    ).toBe(6);
  });

  it('bounds refills for unsupported hours across all six categories and counts failed detail attempts', async () => {
    const { provider, calls } = fixture(40, 40, 'PH off');
    const originalDetails = provider.placeHours;
    let pending = 0;
    let peak = 0;
    provider.placeHours = async (id) => {
      peak = Math.max(peak, ++pending);
      const response = await originalDetails(id);
      pending--;
      return id === 'Food-0' ? { kind: 'timed-out' } : response;
    };
    const result = await generateWorldwideTrip(
      provider,
      {
        destination: paris,
        anchor: paris,
        duration: 7,
        pace: 'Packed',
        interests: [
          'History',
          'Food',
          'Art',
          'Nature',
          'Architecture',
          'Nightlife',
        ],
      },
      new AbortController().signal,
    );
    expect(result).toEqual({
      kind: 'timed-out',
      requests: { places: 6, details: 60 },
      eligibleVenues: 0,
    });
    expect(new Set(calls).size).toBe(calls.length);
    expect(peak).toBe(3);
  });

  it.each(['missing-key', 'rate-limited', 'aborted'] as const)(
    'reports %s without making detail calls',
    async (kind) => {
      const { provider, calls } = fixture(3, 2);
      const controller = new AbortController();
      if (kind === 'aborted') controller.abort();
      provider.searchNearby = async () =>
        kind === 'rate-limited' ? { kind, retryAt: 1 } : { kind };
      const result = await generateWorldwideTrip(
        provider,
        {
          destination: paris,
          anchor: paris,
          duration: 1,
          pace: 'Relaxed',
          interests: ['History'],
        },
        controller.signal,
      );
      expect(result.kind).toBe(kind);
      expect(result.requests.details).toBe(0);
      expect(calls).toEqual([]);
    },
  );

  it('fills seven Packed days with 42 distinct venues, including 14 protected meals', async () => {
    const { provider, calls } = fixture(28, 14);
    const result = await generateWorldwideTrip(
      provider,
      {
        destination: paris,
        anchor: paris,
        startDate: '2026-03-27',
        duration: 7,
        pace: 'Packed',
        interests: ['History'],
      },
      new AbortController().signal,
    );
    expect(result.kind).toBe('generated');
    if (result.kind !== 'generated') throw new Error(result.kind);
    expect(result.trip.city).toBe('Paris');
    expect(result.trip.startDate).toBe('2026-03-27');
    expect(result.trip.planningMode).toBe('automatic');
    expect(
      result.trip.days.map(
        ({ stops }) => stops.filter(({ isMealSlot }) => isMealSlot).length,
      ),
    ).toEqual([2, 2, 2, 2, 2, 2, 2]);
    expect(
      new Set(
        result.trip.days.flatMap((day) =>
          day.stops.map((stop) => stop.venueId),
        ),
      ).size,
    ).toBe(42);
    expect(calls).toContain('History:20');
    expect(result.requests.details).toBe(42);
  });

  it('keeps weekday availability on serialized snapshots and uses conservative hours without dates', async () => {
    const { provider } = fixture(2, 2, 'Mo off; Tu-Su 09:15-22:00');
    const request = {
      destination: paris,
      anchor: paris,
      duration: 1 as const,
      pace: 'Relaxed' as const,
      interests: ['Art' satisfies Category],
    };
    const signal = new AbortController().signal;
    expect((await generateWorldwideTrip(provider, request, signal)).kind).toBe(
      'missing-hours',
    );
    expect(
      (
        await generateWorldwideTrip(
          provider,
          { ...request, startDate: '2026-03-30' },
          signal,
        )
      ).kind,
    ).toBe('missing-hours');
    const result = await generateWorldwideTrip(
      provider,
      { ...request, startDate: '2026-03-31' },
      signal,
    );
    expect(result.kind).toBe('generated');
    if (result.kind !== 'generated') throw new Error(result.kind);
    const saved: typeof result.trip = JSON.parse(JSON.stringify(result.trip));
    const first = saved.days[0].stops[0];
    expect(first.arrivalTime).toBe('9:15 AM');
    expect(
      reportedAvailability(first.venue, '2026-03-30', 1)?.intervals,
    ).toEqual([]);
    expect(
      reportedAvailability(first.venue, '2026-03-31', 1)?.intervals,
    ).toEqual([[555, 1320]]);
    const rebuilt = await generateWorldwideTrip(
      provider,
      {
        ...request,
        startDate: '2026-03-31',
        knownVenues: saved.days[0].stops.map((stop) => stop.venue),
      },
      signal,
    );
    expect(rebuilt.kind).toBe('generated');
    expect(rebuilt.requests).toEqual({ places: 2, details: 0 });
  });
});
