import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { projectRoute } from '../../src/components/timeline/itineraryRouteGeometry';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import {
  createItineraryRouteResolver,
  parseRouteResponse,
  routeKey,
  type RouteLeg,
} from '../../src/lib/discovery/itineraryRouting';
import type { DiscoveryCacheEntry } from '../../src/lib/storage/dexieStorage';

const leg: RouteLeg = {
  origin: { lat: 40.7128, lng: -74.006 },
  destination: { lat: 40.717, lng: -73.998 },
  profile: 'walk',
};
const response = (coordinates: unknown, type = 'MultiLineString') => ({
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', geometry: { type, coordinates }, properties: {} },
  ],
});
const points = [
  [-74.006, 40.7128],
  [-74.003, 40.717],
  [-73.998, 40.717],
];
const itineraryDay = (
  dayScope = 'trip:1',
  signal = new AbortController().signal,
) => ({ dayScope, signal, offline: false });

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    clear: () => storage.clear(),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('sends lat,lng waypoints, decodes multipart GeoJSON and gives Leaflet lat,lng', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json(response([points.slice(0, 2), points.slice(1)])),
  );
  const provider = createGeoapifyDiscovery({ apiKey: 'mock-key', fetcher });
  const result = await provider.resolveRoute(leg, itineraryDay());
  expect(
    new URL(String(fetcher.mock.calls[0][0])).searchParams.get('waypoints'),
  ).toBe('40.7128,-74.006|40.717,-73.998');
  expect(
    new URL(String(fetcher.mock.calls[0][0])).searchParams.get('mode'),
  ).toBe('walk');
  expect(result.kind).toBe('routed');
  if (result.kind !== 'routed') return;
  expect(projectRoute(result.geometry, false)).toEqual(
    [
      [
        [40.7128, -74.006],
        [40.717, -74.003],
      ],
      [
        [40.717, -74.003],
        [40.717, -73.998],
      ],
    ].map((part) => part.map(([lat, lng]) => [lat, expect.closeTo(lng, 8)])),
  );
});

it.each([
  [[points.map(([lng, lat]) => [lat, lng])], 'longitude and latitude swapped'],
  [[points.toReversed()], 'reversed endpoints'],
  [[[[151, 91], points[2]]], 'out of range'],
  [[points, [points[2]]], 'malformed second part'],
  [
    [
      [
        [10, 10],
        [11, 11],
      ],
    ],
    'unrelated endpoints',
  ],
  [[[points[0], points[0]]], 'degenerate geometry'],
  [[], 'missing geometry'],
])('rejects bad geometry %j (%s)', (geometry) => {
  expect(parseRouteResponse(response(geometry), leg)).toEqual({
    kind: 'unavailable',
  });
});

it('renders a dateline crossing locally in both Leaflet longitude frames', () => {
  const crossing: RouteLeg = {
    origin: { lat: -16.8, lng: 179.98 },
    destination: { lat: -16.79, lng: -179.98 },
    profile: 'drive',
  };
  const parsed = parseRouteResponse(
    response([
      [
        [179.98, -16.8],
        [-179.98, -16.79],
      ],
    ]),
    crossing,
  );
  expect(parsed.kind).toBe('routed');
  if (parsed.kind !== 'routed') return;
  expect(projectRoute(parsed.geometry, true)).toEqual([
    [
      [-16.8, expect.closeTo(179.98, 8)],
      [-16.79, expect.closeTo(180.02, 8)],
    ],
  ]);
  expect(projectRoute(parsed.geometry, false)).toEqual([
    [
      [-16.8, expect.closeTo(179.98, 8)],
      [expect.closeTo(-16.795, 8), 180],
    ],
    [
      [expect.closeTo(-16.795, 8), -180],
      [-16.79, expect.closeTo(-179.98, 8)],
    ],
  ]);
});

it('skips coincident and intercity legs but dispatches just under 20 km', async () => {
  const fetcher = vi.fn<typeof fetch>(async () =>
    Response.json(response([points])),
  );
  const provider = createGeoapifyDiscovery({ apiKey: 'mock-key', fetcher });
  const origin = { lat: 0, lng: 100 };
  await provider.resolveRoute(
    { ...leg, origin, destination: origin },
    itineraryDay(),
  );
  await provider.resolveRoute(
    { ...leg, origin, destination: { lat: 0.18, lng: 100 } },
    itineraryDay(),
  );
  expect(fetcher).not.toHaveBeenCalled();
  await provider.resolveRoute(
    { ...leg, origin, destination: { lat: 0.179, lng: 100 } },
    itineraryDay(),
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('reuses warm, directional geometry, restores it offline and expires it after seven days', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  const storage = new Map<string, DiscoveryCacheEntry>();
  const options = {
    configured: true,
    readCache: async (key: string) => storage.get(key),
    writeCache: async (entry: DiscoveryCacheEntry) => {
      storage.set(entry.key, entry);
    },
    request: vi.fn(async () => parseRouteResponse(response([points]), leg)),
  };
  const resolve = createItineraryRouteResolver(options);
  const result = await resolve(leg, itineraryDay());
  expect(result.kind).toBe('routed');
  expect(await resolve(leg, itineraryDay('trip:2'))).toEqual(result);
  expect(options.request).toHaveBeenCalledTimes(1);
  const offline = createItineraryRouteResolver({
    ...options,
    configured: false,
  });
  expect(await offline(leg, { ...itineraryDay(), offline: true })).toEqual(
    result,
  );
  expect(
    routeKey({ ...leg, origin: leg.destination, destination: leg.origin }),
  ).not.toBe(routeKey(leg));
  expect(await offline({ ...leg, profile: 'drive' }, itineraryDay())).toEqual({
    kind: 'unavailable',
  });
  expect(options.request).toHaveBeenCalledTimes(1);
  vi.setSystemTime(new Date('2026-01-08T00:00:00Z'));
  expect(await offline(leg, { ...itineraryDay(), offline: true })).toEqual({
    kind: 'unavailable',
  });
  expect((await resolve(leg, itineraryDay())).kind).toBe('routed');
  expect(options.request).toHaveBeenCalledTimes(2);
});

function routeTo(index: number): RouteLeg {
  return { ...leg, destination: { lat: 40.713 + index * 0.0001, lng: -74 } };
}

it('keeps a successful leg when another route fails and suppresses immediate reattempts', async () => {
  vi.useFakeTimers();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json(response([points])));
  const provider = createGeoapifyDiscovery({ apiKey: 'mock-key', fetcher });
  const missing = provider.resolveRoute(routeTo(1), itineraryDay());
  const mapped = provider.resolveRoute(leg, itineraryDay());
  await vi.runAllTimersAsync();
  expect(await missing).toEqual({ kind: 'unavailable' });
  expect((await mapped).kind).toBe('routed');
  expect(await provider.resolveRoute(routeTo(1), itineraryDay())).toEqual({
    kind: 'unavailable',
  });
  await vi.advanceTimersByTimeAsync(60_001);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('limits dispatches across itinerary days, lets cache hits through and skips automatic retries', async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn<typeof fetch>(async (input) => {
    const waypoints =
      new URL(String(input)).searchParams.get('waypoints') ?? '';
    return Response.json(
      response([
        waypoints
          .split('|')
          .map((point) => point.split(',').map(Number).reverse()),
      ]),
    );
  });
  const provider = createGeoapifyDiscovery({ apiKey: 'fixture', fetcher });
  const day = (start: number, end: number, scope: string) =>
    Array.from({ length: end - start }, (_, index) =>
      provider.resolveRoute(routeTo(start + index), itineraryDay(scope)),
    );
  const first = day(0, 14, 'one');
  await vi.runAllTimersAsync();
  expect((await Promise.all(first)).map(({ kind }) => kind)).toEqual([
    ...Array.from({ length: 12 }, () => 'routed'),
    'budget-exhausted',
    'budget-exhausted',
  ]);
  const second = day(14, 26, 'two');
  const third = day(26, 36, 'three');
  await vi.runAllTimersAsync();
  expect(
    (await Promise.all(second)).filter(({ kind }) => kind === 'routed'),
  ).toHaveLength(12);
  expect(
    (await Promise.all(third)).filter(({ kind }) => kind === 'routed'),
  ).toHaveLength(6);
  expect(
    (await provider.resolveRoute(routeTo(1), itineraryDay('three'))).kind,
  ).toBe('routed');
  expect(fetcher).toHaveBeenCalledTimes(30);
});

function pendingResponse(signal?: AbortSignal | null): Promise<Response> {
  return new Promise((_, reject) =>
    signal?.addEventListener('abort', () => reject(signal.reason), {
      once: true,
    }),
  );
}

it('gives waiting foreground work the next start slot and limits concurrent routing to two', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  const starts: Array<[string, number]> = [];
  const fetcher = vi.fn<typeof fetch>((input, init) => {
    const path = new URL(String(input)).pathname;
    starts.push([path, Date.now()]);
    return path === '/v1/routing'
      ? pendingResponse(init?.signal)
      : Promise.resolve(Response.json({ results: [] }));
  });
  const provider = createGeoapifyDiscovery({ apiKey: 'mock-key', fetcher });
  const routes = [0, 1, 2].map((index) =>
    provider.resolveRoute(routeTo(index), itineraryDay()),
  );
  await vi.advanceTimersByTimeAsync(5);
  const foreground = provider.searchLocations('Paris');
  await vi.advanceTimersByTimeAsync(2000);
  expect(starts).toEqual([
    ['/v1/routing', 0],
    ['/v1/geocode/autocomplete', 334],
    ['/v1/routing', 668],
  ]);
  await foreground;
  await vi.runAllTimersAsync();
  expect((await Promise.all(routes)).map(({ kind }) => kind)).toEqual([
    'timed-out',
    'timed-out',
    'timed-out',
  ]);
  expect(starts).toHaveLength(4);
});

it('coalesces callers, cancels only when the final caller leaves, and ignores a late response', async () => {
  vi.useFakeTimers();
  let release: (response: Response) => void = () => {};
  const fetcher = vi.fn<typeof fetch>(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const provider = createGeoapifyDiscovery({ apiKey: 'mock-key', fetcher });
  const first = new AbortController();
  const second = new AbortController();
  const a = provider.resolveRoute(leg, itineraryDay('one', first.signal));
  const b = provider.resolveRoute(leg, itineraryDay('two', second.signal));
  await vi.advanceTimersByTimeAsync(5);
  expect(fetcher).toHaveBeenCalledTimes(1);
  first.abort();
  expect(await a).toEqual({ kind: 'aborted' });
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(false);
  second.abort();
  expect(await b).toEqual({ kind: 'aborted' });
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  release(Response.json(response([points])));
  await vi.advanceTimersByTimeAsync(400);
  const fresh = provider.resolveRoute(leg, itineraryDay());
  await vi.advanceTimersByTimeAsync(5);
  expect(fetcher).toHaveBeenCalledTimes(2);
  release(Response.json(response([points])));
  expect((await fresh).kind).toBe('routed');
});

it('shares the 429 cooldown with discovery and leaves the fallback idle when it expires', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      new Response(null, { status: 429, headers: { 'Retry-After': '2' } }),
    );
  const provider = createGeoapifyDiscovery({ apiKey: 'mock-key', fetcher });
  const routed = provider.resolveRoute(leg, itineraryDay());
  await vi.advanceTimersByTimeAsync(1);
  expect(await routed).toEqual({ kind: 'rate-limited', retryAt: 2000 });
  expect(await provider.searchLocations('Brooklyn')).toEqual({
    kind: 'rate-limited',
    retryAt: 2000,
  });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
