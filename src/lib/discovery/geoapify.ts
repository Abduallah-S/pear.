import { calculateDistanceMiles } from '../../engine/haversine';
import { GEOAPIFY_CATEGORIES, mapGeoapifyCategories } from './categories';
import {
  isCoordinate,
  isInNewYorkCity,
  isValidNearbyArea,
  NYC_BOUNDARY_ATTRIBUTION,
} from './nycBoundary';
import type {
  DiscoveryPlace,
  NearbyArea,
  NearbyQuery,
  NearbyResult,
  PlaceDiscovery,
  PlaceHoursResult,
  LocationResult,
  LocationSuggestion,
} from './types';

const PAGE_SIZE = 20;
const REQUEST_SPACING_MS = 334;
const TIMEOUT_MS = 8_000;
const COOLDOWN_MS = 60_000;
export const DISCOVERY_ATTRIBUTION = [
  { label: 'Powered by Geoapify', url: 'https://www.geoapify.com/' },
  NYC_BOUNDARY_ATTRIBUTION,
];
const aborted: NearbyResult = { kind: 'aborted' };

interface GeoapifyOptions {
  apiKey?: string;
  fetcher?: typeof fetch;
}

interface PendingSearch {
  controller: AbortController;
  result: Promise<NearbyResult>;
  subscribers: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function areaFilter(area: NearbyArea): string {
  return area.kind === 'radius'
    ? `circle:${area.center.lng},${area.center.lat},${area.radiusMeters}`
    : `rect:${area.west},${area.south},${area.east},${area.north}`;
}

function areaContains(area: NearbyArea, lat: number, lng: number): boolean {
  if (area.kind === 'radius')
    return (
      calculateDistanceMiles(area.center, { lat, lng }) * 1609.344 <=
      area.radiusMeters
    );
  return (
    lat >= area.south &&
    lat <= area.north &&
    lng >= area.west &&
    lng <= area.east
  );
}

function parsePlaces(
  payload: unknown,
  { area, category, offset = 0 }: NearbyQuery,
): NearbyResult {
  if (
    !isRecord(payload) ||
    payload.type !== 'FeatureCollection' ||
    !Array.isArray(payload.features)
  )
    return { kind: 'invalid-response' };

  const places = new Map<string, DiscoveryPlace>();
  for (const feature of payload.features) {
    if (!isRecord(feature) || feature.type !== 'Feature') continue;
    const { geometry, properties } = feature;
    if (
      !isRecord(geometry) ||
      geometry.type !== 'Point' ||
      !Array.isArray(geometry.coordinates) ||
      !isRecord(properties)
    )
      continue;
    const [lng, lat] = geometry.coordinates;
    if (
      typeof lat !== 'number' ||
      typeof lng !== 'number' ||
      !isInNewYorkCity({ lat, lng }) ||
      !areaContains(area, lat, lng)
    )
      continue;

    const { place_id: placeId, name, formatted, categories: tags } = properties;
    if (
      typeof placeId !== 'string' ||
      !placeId.trim() ||
      typeof name !== 'string' ||
      !name.trim() ||
      !Array.isArray(tags)
    )
      continue;
    const categories = mapGeoapifyCategories(
      tags.filter((tag) => typeof tag === 'string'),
    );
    if (!categories.includes(category)) continue;

    const id = `geoapify:${placeId.trim()}`;
    const existing = places.get(id);
    if (existing) {
      existing.categories = Array.from(
        new Set([...existing.categories, ...categories]),
      );
      continue;
    }
    places.set(id, {
      id,
      name: name.trim(),
      ...(typeof formatted === 'string' && formatted.trim()
        ? { address: formatted.trim() }
        : {}),
      lat,
      lng,
      categories,
      source: { provider: 'geoapify', placeId: placeId.trim() },
    });
  }

  return {
    kind: 'results',
    places: [...places.values()],
    nextOffset:
      payload.features.length >= PAGE_SIZE ? offset + PAGE_SIZE : null,
    attribution: DISCOVERY_ATTRIBUTION,
  };
}

function parseLocations(payload: unknown): LocationResult {
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    if (!Array.isArray(payload)) return { kind: 'unavailable' };
  }
  const entries: unknown[] = Array.isArray(payload)
    ? payload
    : (payload as { results: unknown[] }).results;
  const suggestions = new Map<string, LocationSuggestion>();
  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    const { place_id: id, formatted: label, lat, lon } = entry;
    if (
      typeof id !== 'string' ||
      !id.trim() ||
      typeof label !== 'string' ||
      !label.trim() ||
      typeof lat !== 'number' ||
      typeof lon !== 'number' ||
      !isCoordinate(lat, lon) ||
      !isInNewYorkCity({ lat, lng: lon })
    )
      continue;
    suggestions.set(id, { id, label, lat, lng: lon });
  }
  return { kind: 'results', suggestions: [...suggestions.values()] };
}

function parsePlaceHours(payload: unknown): PlaceHoursResult {
  if (
    !isRecord(payload) ||
    payload.type !== 'FeatureCollection' ||
    !Array.isArray(payload.features)
  )
    return { kind: 'unavailable' };
  const feature: unknown = payload.features.find(
    (entry: unknown) =>
      isRecord(entry) &&
      isRecord(entry.properties) &&
      entry.properties.feature_type === 'details',
  );
  if (!isRecord(feature) || !isRecord(feature.properties))
    return { kind: 'unavailable' };
  const properties = feature.properties;
  const raw = isRecord(properties.datasource)
    ? properties.datasource.raw
    : undefined;
  const hours =
    properties.opening_hours ?? (isRecord(raw) ? raw.opening_hours : undefined);
  return {
    kind: 'details',
    openingHours: typeof hours === 'string' ? hours : null,
  };
}

function retryTime(value: string | null): number {
  const now = Date.now();
  if (value && /^\d+$/.test(value)) {
    const retryAt = now + Number(value) * 1000;
    if (Number.isFinite(retryAt)) return retryAt;
  }
  const absolute = value ? Date.parse(value) : NaN;
  return Number.isFinite(absolute)
    ? Math.max(now, absolute)
    : now + COOLDOWN_MS;
}

function sleep(delay: number, signal: AbortSignal): Promise<void> {
  if (delay <= 0 || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(finish, delay);
    signal.addEventListener('abort', finish, { once: true });

    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
  });
}

export function createGeoapifyDiscovery({
  apiKey = import.meta.env.VITE_GEOAPIFY_API_KEY,
  fetcher = fetch,
}: GeoapifyOptions = {}): PlaceDiscovery {
  const key = apiKey?.trim();
  const pending = new Map<string, PendingSearch>();
  let nextStart = 0;
  let retryAt = 0;
  let queue = Promise.resolve();

  async function request<
    T extends NearbyResult | LocationResult | PlaceHoursResult,
  >(
    path: string,
    params: URLSearchParams,
    parse: (json: unknown) => T,
    signal: AbortSignal,
  ): Promise<T | Exclude<LocationResult, { kind: 'results' }>> {
    const turn = queue.then(async () => {
      if (signal.aborted || retryAt > Date.now()) return;
      await sleep(nextStart - Date.now(), signal);
      if (!signal.aborted && retryAt <= Date.now())
        nextStart = Date.now() + REQUEST_SPACING_MS;
    });
    queue = turn;
    await turn;

    if (signal.aborted) return { kind: 'aborted' };
    if (retryAt > Date.now()) return { kind: 'rate-limited', retryAt };

    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), TIMEOUT_MS);
    const cancelRequest = () => timeout.abort();
    signal.addEventListener('abort', cancelRequest, { once: true });
    const url = new URL(path, 'https://api.geoapify.com');
    url.search = params.toString();
    url.searchParams.set('apiKey', key ?? '');

    try {
      const response = await fetcher(url, {
        signal: timeout.signal,
        redirect: 'error',
      });
      if (response.status === 401 || response.status === 403)
        return { kind: 'unauthorized' };
      if (response.status === 429) {
        retryAt = Math.max(
          retryAt,
          retryTime(response.headers.get('Retry-After')),
        );
        return { kind: 'rate-limited', retryAt };
      }
      if (!response.ok) return { kind: 'unavailable' };

      const json: unknown = await response.json().catch(() => null);
      if (signal.aborted) return { kind: 'aborted' };
      if (timeout.signal.aborted) return { kind: 'timed-out' };
      return parse(json);
    } catch {
      if (signal.aborted) return { kind: 'aborted' };
      if (timeout.signal.aborted) return { kind: 'timed-out' };
      return { kind: 'unavailable' };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancelRequest);
    }
  }

  function subscribe(
    search: PendingSearch,
    remove: () => void,
    signal?: AbortSignal,
  ): Promise<NearbyResult> {
    search.subscribers++;
    return new Promise((resolve) => {
      signal?.addEventListener('abort', cancel, { once: true });
      void search.result.then((result) => {
        signal?.removeEventListener('abort', cancel);
        if (!signal?.aborted) {
          search.subscribers--;
          resolve(result);
        }
      });

      function cancel() {
        search.subscribers--;
        if (search.subscribers === 0) {
          search.controller.abort();
          remove();
        }
        resolve(aborted);
      }
    });
  }

  return {
    placeHours(id, signal) {
      if (!key) return Promise.resolve({ kind: 'missing-key' });
      return request(
        '/v2/place-details',
        new URLSearchParams({ id }),
        parsePlaceHours,
        signal ?? new AbortController().signal,
      );
    },
    searchLocations(text, signal) {
      if (!key) return Promise.resolve({ kind: 'missing-key' });
      return request(
        '/v1/geocode/autocomplete',
        new URLSearchParams({
          text,
          filter: 'countrycode:us',
          bias: 'proximity:-73.95,40.71',
          limit: '8',
          format: 'json',
        }),
        parseLocations,
        signal ?? new AbortController().signal,
      );
    },
    async searchNearby(query, signal) {
      if (signal?.aborted) return aborted;
      if (!key) return { kind: 'missing-key' };
      const { area, category, offset = 0 } = query;
      if (
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset > Number.MAX_SAFE_INTEGER - PAGE_SIZE ||
        !Object.hasOwn(GEOAPIFY_CATEGORIES, category) ||
        !isValidNearbyArea(area)
      )
        return { kind: 'invalid-query' };
      if (retryAt > Date.now()) return { kind: 'rate-limited', retryAt };

      // Geoapify returned points for disjoint NYC and local shapes. Check the
      // NYC boundary locally on every page and send only the search shape.
      const params = new URLSearchParams({
        categories:
          query.restaurantsOnly && category === 'Food'
            ? 'catering.restaurant'
            : GEOAPIFY_CATEGORIES[category].join(','),
        filter: areaFilter(area),
        limit: String(PAGE_SIZE),
        offset: String(offset),
      });
      const center =
        area.kind === 'radius'
          ? area.center
          : {
              lng: (area.west + area.east) / 2,
              lat: (area.south + area.north) / 2,
            };
      params.set('bias', `proximity:${center.lng},${center.lat}`);

      const queryKey = params.toString();
      let search = pending.get(queryKey);
      if (!search) {
        const controller = new AbortController();
        const result = request(
          '/v2/places',
          params,
          (json) => parsePlaces(json, query),
          controller.signal,
        ).finally(() => {
          if (pending.get(queryKey)?.controller === controller)
            pending.delete(queryKey);
        });
        search = { controller, result, subscribers: 0 };
        pending.set(queryKey, search);
      }
      const subscribedSearch = search;
      return subscribe(
        subscribedSearch,
        () => {
          if (pending.get(queryKey) === subscribedSearch)
            pending.delete(queryKey);
        },
        signal,
      );
    },
  };
}

export const geoapifyDiscovery = createGeoapifyDiscovery();
