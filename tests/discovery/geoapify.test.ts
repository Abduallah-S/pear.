import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import { isInNewYorkCity } from '../../src/lib/discovery/nycBoundary';
import type { NearbyQuery } from '../../src/lib/discovery/types';

const manhattan = { lat: 40.7536, lng: -73.9832 };
const jerseyCity = { lat: 40.7317, lng: -74.0634 };
const query: NearbyQuery = {
  area: { kind: 'radius', center: manhattan, radiusMeters: 500 },
  category: 'Food',
};
const viewport: NearbyQuery = {
  area: {
    kind: 'viewport',
    west: -74,
    south: 40.74,
    east: -73.97,
    north: 40.76,
  },
  category: 'Food',
};

function feature(
  id: string,
  tags = ['catering.restaurant'],
  point = manhattan,
) {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [point.lng, point.lat] },
    properties: {
      place_id: id,
      name: ' Example café ',
      formatted: 'Example address',
      categories: tags,
    },
  };
}

function places(...features: unknown[]) {
  return Response.json({ type: 'FeatureCollection', features });
}

function untilAborted(
  _input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  return new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
      once: true,
    });
  });
}

afterEach(() => vi.useRealTimers());

describe('NYC discovery boundary', () => {
  it.each([
    ['Manhattan', manhattan, true],
    ['Brooklyn', { lat: 40.6928, lng: -73.9903 }, true],
    ['Queens', { lat: 40.7597, lng: -73.8297 }, true],
    ['The Bronx', { lat: 40.8269, lng: -73.8914 }, true],
    ['Staten Island', { lat: 40.6426, lng: -74.0786 }, true],
    ['Jersey City', jerseyCity, false],
    ['Long Island outside Queens', { lat: 40.7473, lng: -73.6407 }, false],
  ])('classifies %s', (_name, point, expected) => {
    expect(isInNewYorkCity(point)).toBe(expected);
  });
});

describe('Geoapify discovery', () => {
  it('encodes a longitude-first radius and uses the curated provider categories', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => places());
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
    await discovery.searchNearby(query);
    const url = new URL(String(fetcher.mock.calls[0][0]));

    expect(url.pathname).toBe('/v2/places');
    expect(url.searchParams.get('filter')).toBe('circle:-73.9832,40.7536,500');
    expect(url.searchParams.get('bias')).toBe('proximity:-73.9832,40.7536');
    expect(url.searchParams.get('categories')).toBe(
      'catering.restaurant,catering.cafe,catering.food_court',
    );
    expect(url.searchParams.get('limit')).toBe('20');
  });

  it('encodes a viewport rectangle and uses its center as a ranking bias', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => places());
    const discovery = createGeoapifyDiscovery({
      apiKey: 'test',
      fetcher,
    });
    await discovery.searchNearby(viewport);
    const url = new URL(String(fetcher.mock.calls[0][0]));
    expect(url.searchParams.get('filter')).toBe('rect:-74,40.74,-73.97,40.76');
    expect(url.searchParams.get('bias')).toBe('proximity:-73.985,40.75');
  });

  it('normalizes named points, merges matches, rejects foreign or malformed results, and includes attribution', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      places(
        feature('cafe', ['catering.cafe', 'catering.bar']),
        feature('cafe', ['catering.restaurant', 'heritage.unesco']),
        feature('foreign', ['catering.restaurant'], jerseyCity),
        feature('unrelated', ['leisure.park']),
        {
          ...feature('invalid'),
          properties: { place_id: 'invalid', name: '' },
        },
        { ...feature('missing-geometry'), geometry: {} },
        null,
      ),
    );
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });

    expect(await discovery.searchNearby(query)).toEqual({
      kind: 'results',
      places: [
        {
          id: 'geoapify:cafe',
          name: 'Example café',
          address: 'Example address',
          ...manhattan,
          categories: ['Food', 'Nightlife', 'History'],
          source: { provider: 'geoapify', placeId: 'cafe' },
        },
      ],
      nextOffset: null,
      attribution: [
        { label: 'Powered by Geoapify', url: 'https://www.geoapify.com/' },
        {
          label: '© OpenStreetMap contributors',
          url: 'https://www.openstreetmap.org/copyright',
        },
      ],
    });
  });

  it('uses absolute provider offsets even when normalization removes most of a page', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      places(...Array.from({ length: 20 }, () => feature('same'))),
    );
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
    expect(
      await discovery.searchNearby({ ...query, offset: 20 }),
    ).toMatchObject({
      kind: 'results',
      places: [{ id: 'geoapify:same' }],
      nextOffset: 40,
    });
    const url = new URL(String(fetcher.mock.calls[0][0]));
    expect(url.searchParams.get('offset')).toBe('20');
  });

  it('returns clear outcomes before sending a request for an invalid area or missing key', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const disabled = createGeoapifyDiscovery({ apiKey: ' ', fetcher });
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
    expect(await disabled.searchNearby(query)).toEqual({ kind: 'missing-key' });
    expect(
      await discovery.searchNearby({
        ...query,
        area: { kind: 'radius', center: jerseyCity, radiusMeters: 500 },
      }),
    ).toEqual({ kind: 'invalid-query' });
    expect(await discovery.searchNearby({ ...query, offset: -1 })).toEqual({
      kind: 'invalid-query',
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'unauthorized'],
    [403, 'unauthorized'],
    [503, 'unavailable'],
  ])(
    'classifies HTTP %d without exposing provider response text',
    async (status, kind) => {
      const fetcher = vi.fn<typeof fetch>(
        async () => new Response('provider body', { status }),
      );
      const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
      expect(await discovery.searchNearby(query)).toEqual({ kind });
    },
  );

  it('distinguishes a malformed response from an empty result', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ features: [] }),
    );
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
    expect(await discovery.searchNearby(query)).toEqual({
      kind: 'invalid-response',
    });
  });

  it('deduplicates concurrent searches and lets a subscriber cancel independently', async () => {
    let respond: (response: Response) => void = () => {};
    const fetcher = vi.fn<typeof fetch>(
      () =>
        new Promise((resolve) => {
          respond = resolve;
        }),
    );
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
    const controller = new AbortController();
    const first = discovery.searchNearby(query, controller.signal);
    const second = discovery.searchNearby(query);
    controller.abort();

    expect(await first).toEqual({ kind: 'aborted' });
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    respond(places(feature('cafe')));
    expect(await second).toMatchObject({
      kind: 'results',
      places: [{ id: 'geoapify:cafe' }],
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('aborts the network request when the final subscriber cancels', async () => {
    const fetcher = vi.fn<typeof fetch>(untilAborted);
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
    const controller = new AbortController();
    const result = discovery.searchNearby(query, controller.signal);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    controller.abort();

    expect(await result).toEqual({ kind: 'aborted' });
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('spaces requests and cancels queued work before it consumes a request', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const starts: number[] = [];
    const fetcher = vi.fn<typeof fetch>(async () => {
      starts.push(Date.now());
      return places();
    });
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
    const controller = new AbortController();
    const results = Promise.all([
      discovery.searchNearby(query),
      discovery.searchNearby({ ...query, offset: 20 }, controller.signal),
      discovery.searchNearby({ ...query, offset: 40 }),
      discovery.searchNearby({ ...query, offset: 60 }),
    ]);
    await vi.advanceTimersByTimeAsync(10);
    controller.abort();
    await vi.runAllTimersAsync();

    expect((await results).map(({ kind }) => kind)).toEqual([
      'results',
      'aborted',
      'results',
      'results',
    ]);
    expect(starts).toEqual([0, 334, 668]);
  });

  it('times out a slow request', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>(untilAborted);
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
    const result = discovery.searchNearby(query);
    await vi.advanceTimersByTimeAsync(8_000);

    expect(await result).toEqual({ kind: 'timed-out' });
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it.each([
    ['2', 2_000],
    [null, 60_000],
  ])(
    'cools down after a 429 with Retry-After %s',
    async (retryAfter, duration) => {
      vi.useFakeTimers();
      vi.setSystemTime(0);
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(null, {
            status: 429,
            headers: retryAfter ? { 'Retry-After': retryAfter } : {},
          }),
        )
        .mockResolvedValueOnce(places(feature('cafe')));
      const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });

      expect(await discovery.searchNearby(query)).toEqual({
        kind: 'rate-limited',
        retryAt: duration,
      });
      expect(await discovery.searchNearby(viewport)).toEqual({
        kind: 'rate-limited',
        retryAt: duration,
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(duration);
      expect(await discovery.searchNearby(query)).toMatchObject({
        kind: 'results',
      });
    },
  );
});

it('uses the same quota cooldown for autocomplete and nearby searches', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(null, { status: 429 }));
  const discovery = createGeoapifyDiscovery({ apiKey: 'fixture-key', fetcher });
  const limited = await discovery.searchLocations('Brooklyn');
  expect(limited).toMatchObject({ kind: 'rate-limited' });
  expect(
    await discovery.searchNearby({
      category: 'Food',
      area: {
        kind: 'radius',
        center: { lat: 40.69, lng: -73.99 },
        radiusMeters: 500,
      },
    }),
  ).toEqual(limited);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('reports a missing key without fetching autocomplete suggestions', async () => {
  const fetcher = vi.fn<typeof fetch>();
  const discovery = createGeoapifyDiscovery({ apiKey: ' ', fetcher });
  expect(await discovery.searchLocations('Brooklyn')).toEqual({
    kind: 'missing-key',
  });
  expect(fetcher).not.toHaveBeenCalled();
});

it('filters out same-city results beyond the declared radius', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    places(
      feature('close'),
      feature('too-far', ['catering.restaurant'], { lat: 40.783, lng: -73.97 }),
    ),
  );
  const provider = createGeoapifyDiscovery({ apiKey: 'fixture', fetcher });
  expect(
    await provider.searchNearby({
      category: 'Food',
      area: { kind: 'radius', center: manhattan, radiusMeters: 500 },
    }),
  ).toMatchObject({
    kind: 'results',
    places: [{ id: 'geoapify:close' }],
  });
});

it('settles nearby requests in browsers without AbortSignal.any', async () => {
  vi.stubGlobal('AbortSignal', {});
  try {
    const fetcher = vi.fn<typeof fetch>(async () => places(feature('close')));
    const provider = createGeoapifyDiscovery({ apiKey: 'fixture', fetcher });
    expect(
      await provider.searchNearby({
        category: 'Food',
        area: { kind: 'radius', center: manhattan, radiusMeters: 500 },
      }),
    ).toMatchObject({ kind: 'results' });
  } finally {
    vi.unstubAllGlobals();
  }
});
