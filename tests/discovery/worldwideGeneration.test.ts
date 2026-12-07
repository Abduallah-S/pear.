import { describe, expect, it, vi } from 'vitest';
import { generateWorldwideTrip } from '../../src/lib/discovery/prepareGeneration';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import { reportedAvailability } from '../../src/lib/discovery/reportedHours';
import type {
  DiscoveryPlace,
  PlaceDiscovery,
} from '../../src/lib/discovery/types';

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

const sparsePacked = {
  destination: paris,
  anchor: paris,
  duration: 2,
  pace: 'Packed',
  interests: ['History'],
} satisfies Parameters<typeof generateWorldwideTrip>[1];

function sparsePackedProvider() {
  const { provider } = fixture(20, 4);
  const search = provider.searchNearby;
  provider.searchNearby = async (query, signal) => {
    const result = await search(query, signal);
    if (result.kind !== 'results') return result;
    return {
      ...result,
      places: result.places.map((place, index) => ({
        ...place,
        openingHours: index < 4 ? '24/7' : undefined,
      })),
    };
  };
  return provider;
}

describe('worldwide automatic generation', () => {
  it('finds a sparse Packed itinerary before checking more Details', async () => {
    const provider = sparsePackedProvider();
    const events: string[] = [];
    provider.placeHours = async () => {
      events.push('details');
      return { kind: 'details', openingHours: null };
    };
    const result = await generateWorldwideTrip(
      provider,
      {
        ...sparsePacked,
        onProgress({ stage }) {
          if (stage === 'building') events.push(stage);
        },
      },
      new AbortController().signal,
    );
    expect(events[0]).toBe('building');
    expect(result.kind).toBe('generated');
    if (result.kind !== 'generated') throw new Error(result.kind);
    expect(result.trip.days.map(({ stops }) => stops.length)).toEqual([6, 6]);
  });

  it('keeps the valid trip and stops after two Details batches add nothing', async () => {
    const provider = sparsePackedProvider();
    provider.placeHours = async () => ({ kind: 'details', openingHours: null });
    const result = await generateWorldwideTrip(
      provider,
      sparsePacked,
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      kind: 'generated',
      searchEnd: 'diminishing-returns',
      requests: { details: 6 },
      repeats: 4,
      eligibleVenues: 8,
      measurements: { schedulerRuns: 1 },
    });
  });

  it('takes a better schedule when Details supply enough unused activities', async () => {
    const result = await generateWorldwideTrip(
      sparsePackedProvider(),
      sparsePacked,
      new AbortController().signal,
    );
    expect(result).toMatchObject({ kind: 'generated', repeats: 0 });
    if (result.kind !== 'generated') throw new Error(result.kind);
    expect(
      new Set(
        result.trip.days.flatMap(({ stops }) =>
          stops.map(({ venueId }) => venueId),
        ),
      ),
    ).toHaveProperty('size', 12);
  });

  it('evaluates the last changed pool even when only one more activity becomes eligible', async () => {
    const provider = sparsePackedProvider();
    const hours = vi
      .fn(provider.placeHours)
      .mockResolvedValue({ kind: 'details', openingHours: null });
    hours.mockResolvedValueOnce({ kind: 'details', openingHours: '24/7' });
    provider.placeHours = hours;
    const result = await generateWorldwideTrip(
      provider,
      sparsePacked,
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      kind: 'generated',
      repeats: 3,
      eligibleVenues: 9,
      measurements: { schedulerRuns: 2, detailsEligible: 1 },
    });
  });

  it('prefers another Places page after dry Details batches when it can improve the plan', async () => {
    const { provider, calls } = fixture(60, 4);
    const search = provider.searchNearby;
    provider.searchNearby = async (query, signal) => {
      const result = await search(query, signal);
      if (result.kind !== 'results') return result;
      return {
        ...result,
        places: result.places.map((place, index) => ({
          ...place,
          openingHours:
            query.category === 'Food' ||
            query.offset === 40 ||
            (!query.offset && index < 4)
              ? '24/7'
              : undefined,
        })),
      };
    };
    provider.placeHours = async () => ({ kind: 'details', openingHours: null });
    const result = await generateWorldwideTrip(
      provider,
      sparsePacked,
      new AbortController().signal,
    );
    expect(calls).toContain('History:40');
    expect(result).toMatchObject({
      kind: 'generated',
      repeats: 0,
      requests: { details: 6, places: 4 },
    });
  });

  it('uses cached positive and missing hours before contacting the provider for Details', async () => {
    const provider = sparsePackedProvider();
    provider.readCachedPlaceHours = async (id) => {
      if (id === 'History-4') return { kind: 'details', openingHours: null };
      if (['History-14', 'History-15', 'History-16', 'History-17'].includes(id))
        return { kind: 'details', openingHours: '24/7' };
    };
    const fetchDetails = vi.spyOn(provider, 'placeHours');
    const result = await generateWorldwideTrip(
      provider,
      sparsePacked,
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      kind: 'generated',
      repeats: 0,
      requests: { details: 0 },
    });
    expect(fetchDetails).not.toHaveBeenCalled();
  });

  it('requires two distinct restaurants in the same day before scheduling a sparse trip', async () => {
    const { provider } = fixture(5, 1);
    const search = provider.searchNearby;
    provider.searchNearby = async (query, signal) => {
      const page = await search(query, signal);
      if (page.kind !== 'results') return page;
      return {
        ...page,
        places: page.places.map((place) => ({
          ...place,
          openingHours: '24/7',
        })),
      };
    };
    const result = await generateWorldwideTrip(
      provider,
      sparsePacked,
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      kind: 'insufficient-coverage',
      measurements: { schedulerRuns: 0 },
      requests: { details: 0 },
    });
  });

  it('still checks unresolved restaurants when cached failures cannot fill both meal slots', async () => {
    const { provider } = fixture(10, 3);
    const search = provider.searchNearby;
    provider.searchNearby = async (query, signal) => {
      const page = await search(query, signal);
      if (page.kind !== 'results') return page;
      return {
        ...page,
        places: page.places.map((place, index) => ({
          ...place,
          openingHours:
            index < (query.category === 'Food' ? 1 : 4) ? '24/7' : undefined,
        })),
      };
    };
    provider.readCachedPlaceHours = async (id) =>
      id.startsWith('History-')
        ? { kind: 'details', openingHours: null }
        : undefined;
    const result = await generateWorldwideTrip(
      provider,
      sparsePacked,
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      kind: 'generated',
      requests: { details: 2 },
      measurements: { cachedDetails: 6, detailsEligible: 2 },
    });
  });

  it.each(['deadline', 'cancel', 'quota', 'provider-timeout'] as const)(
    'handles %s during enrichment after a valid schedule is available',
    async (outcome) => {
      const provider = sparsePackedProvider();
      const cancellation = new AbortController();
      const deadline = new AbortController();
      const timeout = vi
        .spyOn(AbortSignal, 'timeout')
        .mockReturnValue(deadline.signal);
      provider.placeHours = async () => {
        if (outcome === 'deadline') deadline.abort();
        if (outcome === 'cancel') cancellation.abort();
        if (outcome === 'quota')
          return { kind: 'rate-limited', retryAt: 12_345 };
        return {
          kind: outcome === 'provider-timeout' ? 'timed-out' : 'aborted',
        };
      };
      try {
        const result = await generateWorldwideTrip(
          provider,
          sparsePacked,
          cancellation.signal,
        );
        expect(result.measurements.schedulerRuns).toBe(1);
        if (outcome === 'cancel') {
          expect(result.kind).toBe('aborted');
        } else {
          expect(result).toMatchObject({
            kind: 'generated',
            repeats: 4,
            searchEnd: {
              deadline: 'generation-timeout',
              quota: 'rate-limited',
              'provider-timeout': 'provider-incomplete',
            }[outcome],
          });
          if (outcome === 'quota')
            expect(result.measurements.retryAt).toBe(12_345);
        }
      } finally {
        timeout.mockRestore();
      }
    },
  );

  it('builds seven Packed days from eleven successful Places pages when the last category times out', async () => {
    const { provider, calls } = fixture(40, 40);
    const search = provider.searchNearby;
    provider.searchNearby = async (query, signal) => {
      const page = await search(query, signal);
      if (query.category === 'Nightlife' && query.offset === 20)
        return { kind: 'timed-out' };
      if (page.kind !== 'results') return page;
      return {
        ...page,
        places: page.places.map((place, index) => ({
          ...place,
          openingHours: query.offset === 20 || index === 0 ? '24/7' : undefined,
        })),
      };
    };
    const result = await generateWorldwideTrip(
      provider,
      {
        destination: paris,
        anchor: paris,
        duration: 7,
        pace: 'Packed',
        interests: [
          'Food',
          'Art',
          'History',
          'Nature',
          'Architecture',
          'Nightlife',
        ],
      },
      new AbortController().signal,
    );
    expect(result.kind).toBe('generated');
    if (result.kind !== 'generated') throw new Error(result.kind);
    expect(result.requests).toEqual({ places: 12, details: 0 });
    expect(result.eligibleVenues).toBe(106);
    expect(result.measurements).toMatchObject({
      estimatedCredits: 12,
      failedPlaces: 1,
      retriedPlaces: 0,
      schedulerRuns: 1,
      incompleteCategories: ['Nightlife'],
      eligibleByCategory: {
        Food: 21,
        Art: 21,
        History: 21,
        Nature: 21,
        Architecture: 21,
        Nightlife: 1,
      },
    });
    if (process.env.PEAR_U6_MOCK_METRICS === '1')
      console.info('Seven-day partial Places fixture', result.measurements);
    expect(calls.filter((call) => call === 'Nightlife:20')).toHaveLength(1);
    const stops = result.trip.days.flatMap((day) => day.stops);
    expect(stops).toHaveLength(42);
    expect(stops.filter((stop) => stop.isMealSlot)).toHaveLength(14);
  });

  const shortTrip = {
    destination: paris,
    anchor: paris,
    duration: 1 as const,
    pace: 'Relaxed' as const,
    interests: ['History'],
  } satisfies Parameters<typeof generateWorldwideTrip>[1];

  it.each([
    ['generated', 'results'],
    ['partial-provider-failure', 'timed-out'],
    ['rate-limited', 'rate-limited'],
    ['aborted', 'aborted'],
  ] as const)(
    'reports %s after selective recovery for protected meals',
    async (kind, recovery) => {
      const { provider, calls } = fixture(2, 2);
      const controller = new AbortController();
      const search = provider.searchNearby;
      let foodAttempts = 0;
      provider.searchNearby = async (query, signal) => {
        if (query.category === 'Food') {
          if (++foodAttempts === 1 || recovery === 'timed-out')
            return { kind: 'timed-out' };
          if (recovery === 'rate-limited')
            return { kind: recovery, retryAt: Date.now() + 60_000 };
        }
        const page = await search(query, signal);
        return page.kind === 'results'
          ? {
              ...page,
              places: page.places.map((place) => ({
                ...place,
                openingHours: '24/7',
              })),
            }
          : page;
      };
      const result = await generateWorldwideTrip(
        provider,
        {
          ...shortTrip,
          onProgress({ stage }) {
            if (stage === 'retrying' && recovery === 'aborted')
              controller.abort();
          },
        },
        controller.signal,
      );
      expect(result.kind).toBe(kind);
      expect(result.requests).toEqual({
        places: recovery === 'aborted' ? 2 : 3,
        details: 0,
      });
      expect(calls.filter((call) => call === 'History:0')).toHaveLength(1);
      expect(foodAttempts).toBe(recovery === 'aborted' ? 1 : 2);
    },
  );

  it('distinguishes total provider failure from sparse results', async () => {
    const { provider } = fixture(0, 0);
    provider.searchNearby = async () => ({ kind: 'unavailable' });
    const result = await generateWorldwideTrip(
      provider,
      shortTrip,
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      kind: 'unavailable',
      requests: { places: 3, details: 0 },
      measurements: { failedPlaces: 3, retriedPlaces: 1, schedulerRuns: 0 },
    });
  });

  it('expands only restaurant coverage and deduplicates the repeated nearby restaurant', async () => {
    const { provider, calls } = fixture(2, 2);
    const search = provider.searchNearby;
    const radii: number[] = [];
    provider.searchNearby = async (query, signal) => {
      const page = await search(query, signal);
      if (page.kind !== 'results') return page;
      const radius = query.area.kind === 'radius' ? query.area.radiusMeters : 0;
      if (query.category === 'Food') radii.push(radius);
      const places =
        query.category === 'Food' && radius === 1800
          ? page.places.slice(0, 1)
          : page.places;
      return {
        ...page,
        places: places.map((place) => ({ ...place, openingHours: '24/7' })),
      };
    };
    const result = await generateWorldwideTrip(
      provider,
      shortTrip,
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      kind: 'generated',
      eligibleVenues: 4,
      requests: { places: 3, details: 0 },
      measurements: {
        expandedPlaces: 1,
        eligibleByCategory: { Food: 2, History: 2 },
      },
    });
    expect(radii).toEqual([1800, 5000]);
    expect(calls.filter((call) => call === 'History:0')).toHaveLength(1);
  });

  it('keeps unknown hours out of a sparse destination and uses bounded requests', async () => {
    const { provider } = fixture(2, 2);
    provider.placeHours = async () => ({ kind: 'details', openingHours: null });
    const result = await generateWorldwideTrip(
      provider,
      shortTrip,
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      kind: 'missing-hours',
      eligibleVenues: 0,
      requests: { places: 3, details: 3 },
      measurements: { schedulerRuns: 0, expandedPlaces: 1 },
    });
  });

  it('reports candidate counts and can cancel when the itinerary is ready to build', async () => {
    const { provider } = fixture(2, 2);
    const controller = new AbortController();
    const stages: string[] = [];
    const result = await generateWorldwideTrip(
      provider,
      {
        destination: paris,
        anchor: paris,
        duration: 1,
        pace: 'Relaxed',
        interests: ['History'],
        onProgress(progress) {
          stages.push(progress.stage);
          if (progress.stage === 'building') {
            expect(progress.eligibleVenues).toBe(4);
            setTimeout(() => controller.abort(), 0);
          }
        },
      },
      controller.signal,
    );
    expect(result.kind).toBe('aborted');
    expect(stages).toEqual(
      expect.arrayContaining(['searching', 'checking-hours', 'building']),
    );
  });

  it('uses provider-reported hours from Places before issuing Details', async () => {
    const calls: string[] = [];
    const provider = createGeoapifyDiscovery({
      apiKey: 'fixture',
      fetcher: async (input) => {
        const url = new URL(String(input));
        calls.push(url.pathname);
        const food =
          url.searchParams.get('categories') === 'catering.restaurant';
        return Response.json({
          type: 'FeatureCollection',
          features: (food ? [0, 1] : [0, 1, 2, 3]).map((index) => ({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [paris.lng, paris.lat] },
            properties: {
              place_id: `${food ? 'restaurant' : 'park'}-${index}`,
              name: `${food ? 'Restaurant' : 'Park'} ${index}`,
              country_code: 'fr',
              categories: [food ? 'catering.restaurant' : 'leisure.park'],
              ...(food
                ? { opening_hours: '24/7' }
                : { datasource: { raw: { opening_hours: '24/7' } } }),
            },
          })),
        });
      },
    });
    const result = await generateWorldwideTrip(
      provider,
      {
        destination: paris,
        anchor: paris,
        duration: 1,
        pace: 'Relaxed',
        interests: ['Nature'],
      },
      new AbortController().signal,
    );
    expect(result.kind).toBe('generated');
    const warmed = await generateWorldwideTrip(
      provider,
      {
        destination: paris,
        anchor: paris,
        duration: 2,
        pace: 'Packed',
        interests: ['Nature'],
      },
      new AbortController().signal,
    );
    expect(warmed).toMatchObject({
      kind: 'generated',
      measurements: {
        estimatedCredits: 0,
        cacheHits: 2,
        cacheMisses: 0,
        dispatchedDetails: 0,
      },
    });
    expect(calls).toEqual(['/v2/places', '/v2/places']);
  });

  it.each([2, 3] as const)(
    'represents History and Nature alongside Food on a %i-day Moderate trip',
    async (duration) => {
      const { provider } = fixture(20, 20);
      const result = await generateWorldwideTrip(
        provider,
        {
          destination: paris,
          anchor: paris,
          duration,
          pace: 'Moderate',
          interests: ['History', 'Food', 'Nature'],
        },
        new AbortController().signal,
      );
      expect(result.kind).toBe('generated');
      if (result.kind !== 'generated') throw new Error(result.kind);
      for (const day of result.trip.days) {
        expect(day.stops.filter((stop) => stop.isMealSlot)).toHaveLength(2);
        expect(
          day.stops
            .filter((stop) => !stop.isMealSlot)
            .map((stop) => stop.venue.category),
        ).toEqual(expect.arrayContaining(['History', 'Nature']));
      }
    },
  );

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
      interests: ['Art'],
    } satisfies Omit<Parameters<typeof generateWorldwideTrip>[1], 'pace'>;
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
    expect(result.repeats).toBe(6);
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
    expect(result).toMatchObject({
      kind: 'partial-provider-failure',
      requests: { places: 12, details: 12 },
      eligibleVenues: 0,
      measurements: {
        estimatedCredits: 36,
        failedDetails: 1,
        schedulerRuns: 0,
      },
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
    expect(result.measurements.schedulerRuns).toBeLessThanOrEqual(4);
  });

  it('keeps weekday availability on serialized snapshots and uses conservative hours without dates', async () => {
    const { provider } = fixture(2, 2, 'Mo off; Tu-Su 09:15-22:00');
    const request = {
      destination: paris,
      anchor: paris,
      duration: 1 as const,
      pace: 'Relaxed' as const,
      interests: ['Art'],
    } satisfies Parameters<typeof generateWorldwideTrip>[1];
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
