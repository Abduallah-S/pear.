import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import { isInNewYorkCity } from '../../src/lib/discovery/nycBoundary';
import { viewportSearchArea } from '../../src/lib/discovery/nearbyArea';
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
): {
  type: string;
  geometry: { type: string; coordinates: number[] };
  properties: Record<string, unknown>;
} {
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

  it('normalizes named points, merges matches, rejects out-of-area or malformed results, and includes attribution', async () => {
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

  it.each([
    ['English', 'English place', 'English place'],
    ['Japanese', '東京喫茶店', 'Tokyo Coffee Shop'],
    ['Arabic', 'مقهى طوكيو', 'Tokyo Café'],
    ['Korean', '도쿄 카페', 'Tokyo Cafe'],
  ])(
    'prefers provider English names and preserves the %s original name',
    async (_language, localName, englishName = localName) => {
      const localizedFeature = feature('stable-place-id');
      localizedFeature.properties.name = localName;
      localizedFeature.properties['name:en'] = englishName;
      localizedFeature.properties.datasource = {
        raw: { name: localName, 'name:en': englishName },
      };
      const fetcher = vi.fn<typeof fetch>(async () => places(localizedFeature));
      const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });

      const result = await discovery.searchNearby({
        ...query,
        area: {
          kind: 'radius',
          center: manhattan,
          radiusMeters: 500,
        },
      });

      expect(result).toMatchObject({
        kind: 'results',
        places: [
          {
            id: 'geoapify:stable-place-id',
            name: englishName,
            ...(localName !== englishName && { originalName: localName }),
          },
        ],
      });
    },
  );

  it('keeps the original name when the provider has no English equivalent', async () => {
    const localFeature = feature('local-only-place');
    localFeature.properties.name = '京都の喫茶店';
    localFeature.properties.datasource = { raw: { name: '京都の喫茶店' } };
    const fetcher = vi.fn<typeof fetch>(async () => places(localFeature));
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });

    const result = await discovery.searchNearby(query);
    expect(result).toMatchObject({
      kind: 'results',
      places: [
        {
          id: 'geoapify:local-only-place',
          name: '京都の喫茶店',
        },
      ],
    });
    if (result.kind === 'results')
      expect(result.places[0].originalName).toBeUndefined();
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it.each([
    ['autocomplete', 'searchLocations'],
    ['reverse geocoding', 'reverseLocation'],
    ['Places', 'searchNearby'],
    ['Place Details', 'placeHours'],
  ] as const)('requests English from %s', async (_endpoint, method) => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/v2/places') return places();
      if (url.pathname === '/v2/place-details')
        return places({
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [manhattan.lng, manhattan.lat],
          },
          properties: {
            feature_type: 'details',
            opening_hours: 'Mo-Fr 09:00-17:00',
          },
        });
      return Response.json({ results: [] });
    });
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });

    if (method === 'searchLocations') await discovery.searchLocations('東京駅');
    if (method === 'reverseLocation')
      await discovery.reverseLocation(manhattan);
    if (method === 'searchNearby') await discovery.searchNearby(query);
    if (method === 'placeHours') await discovery.placeHours('stable-place-id');

    expect(
      new URL(String(fetcher.mock.calls[0][0])).searchParams.get('lang'),
    ).toBe('en');
  });

  it.each(['東京駅', 'محطة طوكيو'])(
    'preserves the typed search %s',
    async (text) => {
      const fetcher = vi.fn<typeof fetch>(async () =>
        Response.json({ results: [] }),
      );
      const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
      await discovery.searchLocations(text);
      const url = new URL(String(fetcher.mock.calls[0][0]));
      expect(url.searchParams.get('text')).toBe(text);
      expect(url.searchParams.get('lang')).toBe('en');
    },
  );

  it('keeps an autocomplete result original name alongside its English address', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({
        results: [
          {
            place_id: 'tokyo-station',
            name: 'Tokyo Station',
            formatted: 'Tokyo Station, Chiyoda, Tokyo, Japan',
            lat: 35.6812,
            lon: 139.7671,
            datasource: { raw: { name: '東京駅' } },
          },
        ],
      }),
    );
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });

    expect(await discovery.searchLocations('東京駅')).toMatchObject({
      kind: 'results',
      suggestions: [
        {
          label: 'Tokyo Station, Chiyoda, Tokyo, Japan',
          originalLabel: '東京駅',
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
        area: { kind: 'radius', center: jerseyCity, radiusMeters: 2001 },
      }),
    ).toEqual({ kind: 'invalid-query' });
    expect(await discovery.searchNearby({ ...query, offset: -1 })).toEqual({
      kind: 'invalid-query',
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    ['New York', manhattan],
    ['Paris', { lat: 48.8566, lng: 2.3522 }],
    ['Tokyo', { lat: 35.6762, lng: 139.6503 }],
    ['Cape Town', { lat: -33.9249, lng: 18.4241 }],
    ['São Paulo', { lat: -23.5505, lng: -46.6333 }],
    ['Sydney', { lat: -33.8688, lng: 151.2093 }],
  ])(
    'finds locations and nearby places in %s worldwide',
    async (label, point) => {
      vi.useFakeTimers();
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          Response.json({
            results: [
              {
                place_id: 'destination',
                formatted: label,
                lat: point.lat,
                lon: point.lng,
              },
            ],
          }),
        )
        .mockResolvedValueOnce(
          places(feature('nearby', ['catering.cafe'], point)),
        );
      const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
      const location = discovery.searchLocations(label);
      const nearby = discovery.searchNearby({
        ...query,
        area: { kind: 'radius', center: point, radiusMeters: 500 },
      });
      await vi.runAllTimersAsync();
      expect(await location).toEqual({
        kind: 'results',
        suggestions: [{ id: 'destination', label, ...point }],
      });
      expect(await nearby).toMatchObject({
        kind: 'results',
        places: [{ id: 'geoapify:nearby', ...point }],
      });
      const url = new URL(String(fetcher.mock.calls[0][0]));
      expect(url.searchParams.has('filter')).toBe(false);
      expect(url.searchParams.has('bias')).toBe(false);
    },
  );

  it.each([
    { ...viewport.area, west: -180, east: 180 },
    { ...viewport.area, south: -90, north: 90 },
    { ...viewport.area, west: 179.99, east: -179.99 },
    {
      kind: 'radius' as const,
      center: { lat: 91, lng: 0 },
      radiusMeters: 1000,
    },
  ])(
    'rejects a broad or invalid area before making a request',
    async (area) => {
      const fetcher = vi.fn<typeof fetch>();
      const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
      expect(await discovery.searchNearby({ ...query, area })).toEqual({
        kind: 'invalid-query',
      });
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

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
    expect(
      new URL(String(fetcher.mock.calls[0][0])).searchParams.get('lang'),
    ).toBe('en');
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

  it('falls back to a bounded radius at the antimeridian', () => {
    expect(
      viewportSearchArea(
        {
          kind: 'viewport',
          west: 179.98,
          east: 180.02,
          south: -17.01,
          north: -16.99,
        },
        1000,
      ),
    ).toEqual({
      kind: 'radius',
      center: { lat: -17, lng: 180 },
      radiusMeters: 1000,
    });
  });

  it('resolves reverse geocoding through the shared provider without inventing missing metadata', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({
        results: [
          {
            place_id: 'paris',
            formatted: 'Paris, France',
            lat: 48.8566,
            lon: 2.3522,
            city: 'Paris',
            country: 'France',
            country_code: 'fr',
            timezone: { name: 'Invalid/Zone' },
          },
        ],
      }),
    );
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
    expect(
      await discovery.reverseLocation({ lat: 48.8566, lng: 2.3522 }),
    ).toEqual({
      kind: 'results',
      suggestions: [
        {
          id: 'paris',
          label: 'Paris, France',
          lat: 48.8566,
          lng: 2.3522,
          city: 'Paris',
          country: 'France',
          countryCode: 'FR',
        },
      ],
    });
    const url = new URL(String(fetcher.mock.calls[0][0]));
    expect(url.pathname).toBe('/v1/geocode/reverse');
    expect(url.searchParams.get('limit')).toBe('1');
  });

  it('caches Places by exact filter and page, and refreshes them after expiration', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const fetcher = vi.fn<typeof fetch>(async () => places());
    const discovery = createGeoapifyDiscovery({ apiKey: 'fixture', fetcher });
    async function search(input: typeof query) {
      const result = discovery.searchNearby(input);
      await vi.advanceTimersByTimeAsync(335);
      expect((await result).kind).toBe('results');
    }
    await search(query);
    await search(query);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const next = discovery.searchNearby({ ...query, offset: 20 });
    const elsewhere = discovery.searchNearby({ ...query, area: viewport.area });
    await vi.advanceTimersByTimeAsync(1_000);
    await Promise.all([next, elsewhere]);
    expect(fetcher).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    await search(query);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it('shares Details requests and caches confirmed missing hours, with a shorter expiration', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const details = () =>
      Response.json({
        type: 'FeatureCollection',
        features: [{ properties: { feature_type: 'details' } }],
      });
    const fetcher = vi
      .fn<typeof fetch>(async () => details())
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    const discovery = createGeoapifyDiscovery({ apiKey: 'fixture', fetcher });
    expect(await discovery.readCachedPlaceHours?.('museum')).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
    expect(await discovery.placeHours('museum')).toEqual({
      kind: 'unavailable',
    });
    expect(await discovery.readCachedPlaceHours?.('museum')).toBeUndefined();
    const first = discovery.placeHours('museum');
    const second = discovery.placeHours('museum');
    await vi.advanceTimersByTimeAsync(335);
    for (const result of await Promise.all([
      first,
      second,
      discovery.placeHours('museum'),
    ]))
      expect(result).toMatchObject({ kind: 'details', openingHours: null });
    expect(await discovery.readCachedPlaceHours?.('museum')).toMatchObject({
      kind: 'details',
      openingHours: null,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(6 * 3_600_000);
    expect(await discovery.readCachedPlaceHours?.('museum')).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(await discovery.placeHours('museum')).toMatchObject({
      kind: 'details',
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('starts the Places timeout after its dispatch from the shared queue', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const starts: number[] = [];
    const fetcher = vi.fn<typeof fetch>((input, init) => {
      starts.push(Date.now());
      return starts.length === 1
        ? Promise.resolve(places())
        : untilAborted(input, init);
    });
    const discovery = createGeoapifyDiscovery({ apiKey: 'fixture', fetcher });
    const first = discovery.searchNearby(query);
    const second = discovery.searchNearby(viewport);
    let settled = false;
    void second.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(12_000);
    expect((await first).kind).toBe('results');
    expect(settled).toBe(false);
    expect(starts).toEqual([0, 334]);
    await vi.advanceTimersByTimeAsync(334);
    expect(await second).toEqual({ kind: 'timed-out' });
  });

  it('times out a slow request', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>(untilAborted);
    const discovery = createGeoapifyDiscovery({ apiKey: 'test', fetcher });
    const result = discovery.searchNearby(query);
    await vi.advanceTimersByTimeAsync(12_000);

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
