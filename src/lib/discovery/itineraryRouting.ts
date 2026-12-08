import { calculateDistanceMiles } from '../../engine/haversine';
import {
  ROUTE_CACHE_PREFIX,
  readDiscoveryCache,
  writeDiscoveryCache,
  type DiscoveryCacheEntry,
} from '../storage/dexieStorage';
import { isCoordinate } from './nearbyArea';
import { subscribeToLookup, type PendingLookup } from './pendingLookup';
import type { Coordinates } from './types';

export type RouteProfile = 'walk' | 'bicycle' | 'drive';
export type RouteGeometry = Coordinates[][];

export interface RouteLeg {
  origin: Coordinates;
  destination: Coordinates;
  profile: RouteProfile;
}

export type RouteResult =
  | { kind: 'routed'; geometry: RouteGeometry }
  | {
      kind:
        | 'unavailable'
        | 'aborted'
        | 'timed-out'
        | 'unauthorized'
        | 'budget-exhausted';
    }
  | { kind: 'rate-limited'; retryAt: number };

// Geoapify permits caching subject to attribution. The seven-day expiry
// limits how long Pear reuses geometry as the road and path network changes.
const CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
const FAILURE_TTL = 60_000;
const MAX_ENTRIES = 128;
const MAX_GEOMETRY_SIZE = 65_536;
const DAY_LIMIT = 12;
const TAB_LIMIT = 30;
const SESSION_KEY = 'pear-itinerary-route-dispatches';
const METERS_PER_MILE = 1609.344;
// The 5 km generation search radius gives a 10 km diameter. Allow another
// 10 km for manual additions while avoiding intercity route requests.
const MAX_LEG_METERS = 20_000;
const MAX_ENDPOINT_OFFSET_METERS = 500;

export function routeKey({ origin, destination, profile }: RouteLeg) {
  return `${ROUTE_CACHE_PREFIX}v1:${JSON.stringify([
    origin.lat,
    origin.lng,
    destination.lat,
    destination.lng,
    profile,
  ])}`;
}

export function routeParameters({ origin, destination, profile }: RouteLeg) {
  return new URLSearchParams({
    waypoints: `${origin.lat},${origin.lng}|${destination.lat},${destination.lng}`,
    mode: profile,
    format: 'geojson',
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseRouteGeometry(
  payload: unknown,
  leg: RouteLeg,
): RouteGeometry | undefined {
  if (!Array.isArray(payload) || !payload.length) return;
  const geometry: RouteGeometry = [];
  for (const part of payload) {
    if (!Array.isArray(part) || part.length < 2) return;
    const points: Coordinates[] = [];
    for (const position of part) {
      if (!Array.isArray(position)) return;
      const [lng, lat] = position;
      if (
        typeof lat !== 'number' ||
        typeof lng !== 'number' ||
        !isCoordinate(lat, lng)
      )
        return;
      points.push({ lat, lng });
    }
    geometry.push(points);
  }

  const first = geometry[0][0];
  const last = geometry.at(-1)?.at(-1);
  if (
    !last ||
    !geometry.some((part) =>
      part.some((point) => point.lat !== first.lat || point.lng !== first.lng),
    )
  )
    return;
  const startOffset = calculateDistanceMiles(first, leg.origin);
  const endOffset = calculateDistanceMiles(last, leg.destination);
  const reversedOffset =
    calculateDistanceMiles(first, leg.destination) +
    calculateDistanceMiles(last, leg.origin);
  if (
    Math.max(startOffset, endOffset) * METERS_PER_MILE >
      MAX_ENDPOINT_OFFSET_METERS ||
    startOffset + endOffset > reversedOffset
  )
    return;
  return geometry;
}

export function parseRouteResponse(
  payload: unknown,
  leg: RouteLeg,
): RouteResult {
  if (
    !isRecord(payload) ||
    payload.type !== 'FeatureCollection' ||
    !Array.isArray(payload.features)
  )
    return { kind: 'unavailable' };
  const feature: unknown = payload.features[0];
  if (
    !isRecord(feature) ||
    feature.type !== 'Feature' ||
    !isRecord(feature.geometry)
  )
    return { kind: 'unavailable' };
  const { geometry } = feature;
  const parts =
    geometry.type === 'MultiLineString'
      ? geometry.coordinates
      : geometry.type === 'LineString'
        ? [geometry.coordinates]
        : undefined;
  const parsed = parseRouteGeometry(parts, leg);
  return parsed
    ? { kind: 'routed', geometry: parsed }
    : { kind: 'unavailable' };
}

function storedDispatches(): string[] {
  try {
    const stored: unknown = JSON.parse(
      sessionStorage.getItem(SESSION_KEY) ?? '[]',
    );
    if (Array.isArray(stored))
      return stored
        .filter((scope): scope is string => typeof scope === 'string')
        .slice(0, TAB_LIMIT);
  } catch {
    // Keep the dispatch limit in memory when session storage is unavailable.
  }
  return [];
}

interface RouteResolverOptions {
  configured: boolean;
  request: (
    leg: RouteLeg,
    signal: AbortSignal,
    permit: () => boolean,
  ) => Promise<RouteResult>;
  readCache?: typeof readDiscoveryCache;
  writeCache?: typeof writeDiscoveryCache;
}

export function createItineraryRouteResolver({
  configured,
  request,
  readCache = readDiscoveryCache,
  writeCache = writeDiscoveryCache,
}: RouteResolverOptions) {
  const memory = new Map<string, DiscoveryCacheEntry>();
  const failures = new Map<string, number>();
  const pending = new Map<string, PendingLookup<RouteResult>>();
  const dispatches = storedDispatches();

  function remember<T>(cache: Map<string, T>, key: string, value: T) {
    cache.delete(key);
    cache.set(key, value);
    const oldest = cache.keys().next().value;
    if (cache.size > MAX_ENTRIES && oldest !== undefined) cache.delete(oldest);
  }

  function permit(dayScope: string) {
    if (
      dispatches.length >= TAB_LIMIT ||
      dispatches.filter((scope) => scope === dayScope).length >= DAY_LIMIT
    )
      return false;
    dispatches.push(dayScope);
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(dispatches));
    } catch {
      // The in-memory limit still applies.
    }
    return true;
  }

  return async function resolveRoute(
    leg: RouteLeg,
    {
      dayScope,
      offline,
      signal,
    }: { dayScope: string; offline: boolean; signal: AbortSignal },
  ): Promise<RouteResult> {
    if (signal.aborted) return { kind: 'aborted' };
    const { origin, destination } = leg;
    if (
      !isCoordinate(origin.lat, origin.lng) ||
      !isCoordinate(destination.lat, destination.lng)
    )
      return { kind: 'unavailable' };
    const distance =
      calculateDistanceMiles(origin, destination) * METERS_PER_MILE;
    if (distance < 0.001 || distance > MAX_LEG_METERS)
      return { kind: 'unavailable' };

    const key = routeKey(leg);
    const cached = memory.get(key);
    const entry =
      cached && cached.expiresAt > Date.now() ? cached : await readCache(key);
    if (signal.aborted) return { kind: 'aborted' };
    if (entry && entry.expiresAt > Date.now()) {
      const geometry = parseRouteGeometry(entry.payload, leg);
      if (geometry) {
        remember(memory, key, entry);
        return { kind: 'routed', geometry };
      }
    }
    if (offline || !configured || (failures.get(key) ?? 0) > Date.now())
      return { kind: 'unavailable' };

    const existing = pending.get(key);
    if (existing)
      return subscribeToLookup(existing, () => remove(existing), signal);
    const controller = new AbortController();
    function remove(lookup: PendingLookup<RouteResult>) {
      if (pending.get(key) === lookup) pending.delete(key);
    }
    const result = request(leg, controller.signal, () => permit(dayScope)).then(
      (response) => {
        if (controller.signal.aborted) return { kind: 'aborted' } as const;
        if (response.kind === 'routed') {
          const payload = response.geometry.map((part) =>
            part.map(({ lng, lat }) => [lng, lat]),
          );
          if (JSON.stringify(payload).length <= MAX_GEOMETRY_SIZE) {
            const entry = { key, payload, expiresAt: Date.now() + CACHE_TTL };
            remember(memory, key, entry);
            void writeCache(entry);
          }
        } else if (
          response.kind === 'unavailable' ||
          response.kind === 'timed-out' ||
          response.kind === 'unauthorized'
        ) {
          remember(failures, key, Date.now() + FAILURE_TTL);
        }
        return response;
      },
    );
    const lookup = {
      controller,
      result: result.finally(() => remove(lookup)),
      subscribers: 0,
    };
    pending.set(key, lookup);
    return subscribeToLookup(lookup, () => remove(lookup), signal);
  };
}
