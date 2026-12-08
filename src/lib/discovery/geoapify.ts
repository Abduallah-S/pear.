import { calculateDistanceMiles } from '../../engine/haversine';
import {
  createItineraryRouteResolver,
  parseRouteResponse,
  routeParameters,
  type RouteResult,
} from './itineraryRouting';
import { subscribeToLookup, type PendingLookup } from './pendingLookup';
import { GEOAPIFY_CATEGORIES, mapGeoapifyCategories } from './categories';
import { DISCOVERY_LANGUAGE } from './language';
import {
  commonsFile,
  readVenuePhotoReferences,
  type VenuePhotoReferences,
} from './venuePhotoEvidence';
import type { VenuePhotoIdentity } from './venuePhotoVerification';
import {
  readDiscoveryCache,
  writeDiscoveryCache,
  PHOTO_CACHE_PREFIX,
  type DiscoveryCacheEntry,
} from '../storage/dexieStorage';
import {
  areaCenter,
  geoapifyAreaFilter,
  isCoordinate,
  isValidNearbyArea,
  MAX_GENERATION_RADIUS_METERS,
} from './nearbyArea';
import type {
  DiscoveryLookup,
  DiscoveryPlace,
  NearbyArea,
  NearbyQuery,
  NearbyResult,
  PlaceDiscovery,
  PlaceHoursResult,
  LocationResult,
  LocationMetadata,
  LocationSuggestion,
} from './types';

const PAGE_SIZE = 20;
const REQUEST_SPACING_MS = 334;
const MAX_ROUTING_IN_FLIGHT = 2;
const TIMEOUT_MS = 8_000;
const PLACES_TIMEOUT_MS = 12_000;
const DETAILS_PATH = '/v2/place-details';
const COOLDOWN_MS = 60_000;
export const DISCOVERY_ATTRIBUTION = [
  { label: 'Powered by Geoapify', url: 'https://www.geoapify.com/' },
  {
    label: '© OpenStreetMap contributors',
    url: 'https://www.openstreetmap.org/copyright',
  },
];
const aborted = { kind: 'aborted' } as const;
const CACHE_ENTRIES = 256;
const MAX_CACHE_CHARS = 65_536;
const HOUR_MS = 3_600_000;
const SEARCH_CACHE_MS = HOUR_MS / 4;

interface PlacePhotoHints {
  references: VenuePhotoReferences;
  osm?: string;
  countryCode?: string;
}

interface GeoapifyOptions {
  apiKey?: string;
  fetcher?: typeof fetch;
}

type DispatchTurn =
  | { kind: 'start' | 'aborted' | 'budget-exhausted' }
  | { kind: 'rate-limited'; retryAt: number };
type RequestFailure =
  | { kind: 'aborted' | 'timed-out' | 'unauthorized' | 'unavailable' }
  | { kind: 'rate-limited'; retryAt: number };

interface QueuedRequest {
  routing: boolean;
  permit?: () => boolean;
  finish: (turn: DispatchTurn) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonempty(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

function shortDescription(value: unknown): string | undefined {
  const text = nonempty(value)?.replace(/\s+/g, ' ');
  if (!text) return;
  const characters = Array.from(text);
  return characters.length <= 280
    ? text
    : `${characters.slice(0, 277).join('').trimEnd()}…`;
}

function rawProperties(entry: Record<string, unknown>) {
  const datasource = isRecord(entry.datasource) ? entry.datasource : undefined;
  return datasource && isRecord(datasource.raw) ? datasource.raw : undefined;
}

function osmObject(properties: Record<string, unknown>) {
  const raw = rawProperties(properties);
  const type = raw?.osm_type;
  const id = raw?.osm_id;
  if (
    (type === 'n' || type === 'w' || type === 'r') &&
    (typeof id === 'number' || typeof id === 'string') &&
    /^[1-9]\d*$/.test(String(id))
  )
    return `${type}:${id}`;
}

function placePhotoHints(
  properties: Record<string, unknown>,
): PlacePhotoHints | undefined {
  const media = isRecord(properties.wiki_and_media)
    ? properties.wiki_and_media
    : undefined;
  const raw = rawProperties(properties);
  const wikidata = media?.wikidata ?? raw?.wikidata;
  const wikipedia = media?.wikipedia ?? raw?.wikipedia;
  const brandWikidata = raw?.['brand:wikidata'] ?? properties['brand:wikidata'];
  const brandWikipedia =
    raw?.['brand:wikipedia'] ?? properties['brand:wikipedia'];
  const references = readVenuePhotoReferences({
    wikidata,
    wikipedia,
    file:
      commonsFile(media?.wikimedia_commons ?? raw?.wikimedia_commons) ??
      commonsFile(media?.image ?? raw?.image),
  });
  if (!references) return;
  if (
    (raw?.wikidata && media?.wikidata && raw.wikidata !== media.wikidata) ||
    (raw?.wikipedia && media?.wikipedia && raw.wikipedia !== media.wikipedia) ||
    (references.wikidata && references.wikidata === brandWikidata) ||
    (references.wikipedia && references.wikipedia === brandWikipedia)
  )
    return;
  return {
    references,
    osm: osmObject(properties),
    countryCode: locationMetadata(properties).countryCode,
  };
}

function readPlacePhotoHints(payload: unknown, id: string, osm?: string) {
  return readMatchingPhotoHints(
    payload,
    (properties) =>
      properties.place_id === id ||
      Boolean(osm && osmObject(properties) === osm),
  );
}

function readMatchingPhotoHints(
  payload: unknown,
  matches: (properties: Record<string, unknown>) => boolean,
) {
  if (!isRecord(payload) || !Array.isArray(payload.features)) return;
  const matchesDetails: Record<string, unknown>[] = [];
  for (const feature of payload.features as unknown[]) {
    if (!isRecord(feature) || !isRecord(feature.properties)) continue;
    const properties = feature.properties;
    if (properties.feature_type === 'details' && matches(properties))
      matchesDetails.push(properties);
  }
  if (matchesDetails.length === 1) return placePhotoHints(matchesDetails[0]);
}

function comparableAddress(value: string | undefined) {
  return value
    ?.normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function matchesCoordinatePhotoVenue(
  properties: Record<string, unknown>,
  venue: VenuePhotoIdentity,
) {
  const address = comparableAddress(venue.address?.split(',')[0]);
  const street = nonempty(properties.street);
  const number = nonempty(properties.housenumber);
  const reported =
    street && number
      ? `${number} ${street}`
      : nonempty(properties.address_line1);
  return Boolean(
    address &&
    /^\d+[a-z]?\s/u.test(address) &&
    comparableAddress(reported) === address &&
    comparableAddress(nonempty(properties.name)) ===
      comparableAddress(venue.name),
  );
}

function originalName(
  entry: Record<string, unknown>,
  englishName: string,
): string | undefined {
  const raw = rawProperties(entry);
  const original =
    nonempty(entry['name:local']) ??
    nonempty(raw?.['name:local']) ??
    nonempty(raw?.name) ??
    nonempty(entry.name);
  return original && original !== englishName ? original : undefined;
}

function locationMetadata(entry: Record<string, unknown>): LocationMetadata {
  const city = nonempty(entry.city);
  const region = nonempty(entry.state);
  const country = nonempty(entry.country);
  const countryCode = nonempty(entry.country_code)?.toUpperCase();
  const reportedTimeZone = isRecord(entry.timezone)
    ? nonempty(entry.timezone.name)
    : undefined;
  let timeZone: string | undefined;
  if (reportedTimeZone && /^[A-Za-z]/.test(reportedTimeZone)) {
    try {
      timeZone = new Intl.DateTimeFormat('en', {
        timeZone: reportedTimeZone,
      }).resolvedOptions().timeZone;
    } catch {
      // The rest of the location is usable without a valid time zone.
    }
  }
  return {
    ...(city && { city }),
    ...(region && { region }),
    ...(country && { country }),
    ...(countryCode && /^[A-Z]{2}$/.test(countryCode) && { countryCode }),
    ...(timeZone && { timeZone }),
  };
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
  for (const feature of payload.features.slice(0, PAGE_SIZE)) {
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
      !isCoordinate(lat, lng) ||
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

    const raw = rawProperties(properties);
    const englishName =
      nonempty(properties['name:en']) ??
      nonempty(raw?.['name:en']) ??
      nonempty(name);
    if (!englishName) continue;
    const localName = originalName(properties, englishName);
    const openingHours =
      nonempty(properties.opening_hours) ?? nonempty(raw?.opening_hours);
    const description =
      shortDescription(properties.description) ??
      shortDescription(raw?.description);

    const id = `geoapify:${placeId.trim()}`;
    const existing = places.get(id);
    const metadata = locationMetadata(properties);
    if (existing) {
      Object.assign(existing, metadata);
      existing.openingHours ??= openingHours;
      existing.description ??= description;
      existing.categories = Array.from(
        new Set([...existing.categories, ...categories]),
      );
      continue;
    }
    places.set(id, {
      id,
      name: englishName,
      ...(localName && { originalName: localName }),
      ...(description && { description }),
      ...(openingHours && { openingHours }),
      ...(typeof formatted === 'string' && formatted.trim()
        ? { address: formatted.trim() }
        : {}),
      lat,
      lng,
      ...metadata,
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
  const entries = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.results)
      ? payload.results
      : undefined;
  if (!entries) return { kind: 'unavailable' };
  const suggestions = new Map<string, LocationSuggestion>();
  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    const { place_id, formatted, lat, lon } = entry;
    const id = nonempty(place_id);
    const label =
      nonempty(entry['formatted:en']) ??
      nonempty(rawProperties(entry)?.['formatted:en']) ??
      nonempty(formatted);
    if (
      !id ||
      !label ||
      typeof lat !== 'number' ||
      typeof lon !== 'number' ||
      !isCoordinate(lat, lon)
    )
      continue;
    const raw = rawProperties(entry);
    const originalLabel =
      nonempty(entry['formatted:local']) ??
      nonempty(raw?.['formatted:local']) ??
      nonempty(raw?.name) ??
      nonempty(entry.name);
    const resultType = nonempty(entry.result_type);
    suggestions.set(id, {
      id,
      ...(resultType && { resultType }),
      label,
      ...(originalLabel && originalLabel !== label && { originalLabel }),
      lat,
      lng: lon,
      ...locationMetadata(entry),
    });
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
  const description =
    shortDescription(properties.description) ??
    (isRecord(raw) ? shortDescription(raw.description) : undefined);
  return {
    kind: 'details',
    openingHours: typeof hours === 'string' ? hours : null,
    ...(description && { description }),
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

export function createGeoapifyDiscovery({
  apiKey = import.meta.env.VITE_GEOAPIFY_API_KEY,
  fetcher = fetch,
}: GeoapifyOptions = {}): PlaceDiscovery & {
  resolveRoute: ReturnType<typeof createItineraryRouteResolver>;
  readCachedVenuePhotoHints(
    id: string,
    signal: AbortSignal,
  ): Promise<PlacePhotoHints | undefined>;
  lookupVenuePhotoHints(
    venue: VenuePhotoIdentity,
    signal: AbortSignal,
    observe?: DiscoveryLookup,
  ): Promise<
    | { kind: 'details'; hints?: PlacePhotoHints }
    | {
        kind:
          | 'missing-key'
          | 'aborted'
          | 'timed-out'
          | 'unauthorized'
          | 'unavailable'
          | 'rate-limited';
      }
  >;
} {
  const key = apiKey?.trim();
  const cache = new Map<string, DiscoveryCacheEntry>();
  const nearby = new Map<string, PendingLookup<NearbyResult>>();
  const details = new Map<string, PendingLookup<PlaceHoursResult>>();
  const locations = new Map<string, PendingLookup<LocationResult>>();
  const photoHints = new Map<
    string,
    { expiresAt: number; hints: PlacePhotoHints }
  >();
  let nextStart = 0;
  let retryAt = 0;
  const queue: QueuedRequest[] = [];
  let dispatchTimer: ReturnType<typeof setTimeout> | undefined;
  let routingInFlight = 0;

  function queueDispatch() {
    if (dispatchTimer !== undefined || queue.length === 0) return;
    if (
      routingInFlight >= MAX_ROUTING_IN_FLIGHT &&
      queue.every(({ routing }) => routing)
    )
      return;
    dispatchTimer = setTimeout(dispatch, Math.max(0, nextStart - Date.now()));
  }

  function dispatch() {
    dispatchTimer = undefined;
    if (retryAt > Date.now()) {
      for (const entry of queue.splice(0))
        entry.finish({ kind: 'rate-limited', retryAt });
      return;
    }
    const primary = queue.findIndex(({ routing }) => !routing);
    if (primary < 0 && routingInFlight >= MAX_ROUTING_IN_FLIGHT) return;
    const [entry] = queue.splice(Math.max(0, primary), 1);
    if (!entry) return;
    if (entry.permit && !entry.permit()) {
      entry.finish({ kind: 'budget-exhausted' });
    } else {
      if (entry.routing) routingInFlight++;
      nextStart = Date.now() + REQUEST_SPACING_MS;
      entry.finish({ kind: 'start' });
    }
    queueDispatch();
  }

  function awaitDispatch(signal: AbortSignal, permit?: () => boolean) {
    return new Promise<DispatchTurn>((resolve) => {
      if (signal.aborted) return resolve({ kind: 'aborted' });
      if (retryAt > Date.now())
        return resolve({ kind: 'rate-limited', retryAt });
      const entry: QueuedRequest = {
        routing: Boolean(permit),
        permit,
        finish(turn) {
          signal.removeEventListener('abort', cancel);
          resolve(turn);
        },
      };
      function cancel() {
        const index = queue.indexOf(entry);
        if (index >= 0) queue.splice(index, 1);
        entry.finish({ kind: 'aborted' });
      }
      signal.addEventListener('abort', cancel, { once: true });
      queue.push(entry);
      if (!entry.routing && nextStart <= Date.now()) {
        clearTimeout(dispatchTimer);
        dispatch();
      } else queueDispatch();
    });
  }

  // Keep the discovery contract free of routing-only budget failures.
  function request<T>(
    path: string,
    params: URLSearchParams,
    parse: (json: unknown) => T,
    signal: AbortSignal,
    timeoutMs: number,
    observe: DiscoveryLookup | undefined,
    save: (result: T, json: unknown) => T,
  ): Promise<T | RequestFailure>;
  function request<T>(
    path: string,
    params: URLSearchParams,
    parse: (json: unknown) => T,
    signal: AbortSignal,
    timeoutMs: number,
    observe: DiscoveryLookup | undefined,
    save: (result: T, json: unknown) => T,
    permit: () => boolean,
  ): Promise<T | RequestFailure | { kind: 'budget-exhausted' }>;
  async function request<T>(
    path: string,
    params: URLSearchParams,
    parse: (json: unknown) => T,
    signal: AbortSignal,
    timeoutMs: number,
    observe: DiscoveryLookup | undefined,
    save: (result: T, json: unknown) => T,
    permit?: () => boolean,
  ): Promise<T | RequestFailure | { kind: 'budget-exhausted' }> {
    const turn = await awaitDispatch(signal, permit);
    if (turn.kind !== 'start')
      return turn.kind === 'rate-limited' ? turn : { kind: turn.kind };

    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), timeoutMs);
    const cancelRequest = () => timeout.abort();
    signal.addEventListener('abort', cancelRequest, { once: true });
    const url = new URL(path, 'https://api.geoapify.com');
    url.search = params.toString();
    url.searchParams.set('apiKey', key ?? '');

    try {
      if (signal.aborted) return { kind: 'aborted' };
      observe?.('dispatch');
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
      return save(parse(json), json);
    } catch {
      if (signal.aborted) return { kind: 'aborted' };
      if (timeout.signal.aborted) return { kind: 'timed-out' };
      return { kind: 'unavailable' };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancelRequest);
      if (permit) {
        routingInFlight--;
        queueDispatch();
      }
    }
  }

  function remember(entry: DiscoveryCacheEntry) {
    cache.delete(entry.key);
    cache.set(entry.key, entry);
    if (cache.size > CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
  }

  const lookupKey = (path: string, params: URLSearchParams) =>
    `${path}?${params}`;
  const detailsParams = (id: string) =>
    new URLSearchParams({ id, lang: DISCOVERY_LANGUAGE });
  // Derek's Details lookup in e04a69e uses the same cache as hours for live IDs.
  function photoDetailsParams(venue: VenuePhotoIdentity) {
    return venue.id.startsWith('geoapify:')
      ? venue.id.length > 9
        ? detailsParams(venue.id.slice(9))
        : undefined
      : isCoordinate(venue.lat, venue.lng) &&
          /^\s*\d+[a-z]?\s/iu.test(venue.address ?? '')
        ? new URLSearchParams({
            lat: String(venue.lat),
            lon: String(venue.lng),
            lang: DISCOVERY_LANGUAGE,
          })
        : undefined;
  }

  async function freshEntry(queryKey: string) {
    const stored = cache.get(queryKey);
    return stored && stored.expiresAt > Date.now()
      ? stored
      : readDiscoveryCache(queryKey);
  }

  function rememberPlacesMedia(
    json: unknown,
    places: DiscoveryPlace[],
    expiresAt: number,
  ) {
    if (!isRecord(json) || !Array.isArray(json.features)) return;
    const ids = new Set(places.map((place) => place.source.placeId));
    for (const feature of json.features.slice(0, PAGE_SIZE) as unknown[]) {
      if (!isRecord(feature) || !isRecord(feature.properties)) continue;
      const id = nonempty(feature.properties.place_id);
      if (!id || !ids.has(id) || photoHints.get(id)?.expiresAt === expiresAt)
        continue;
      const hints = placePhotoHints(feature.properties);
      if (!hints) continue;
      photoHints.delete(id);
      photoHints.set(id, { expiresAt, hints });
      const oldest = photoHints.keys().next().value;
      if (photoHints.size > CACHE_ENTRIES && oldest !== undefined)
        photoHints.delete(oldest);
      void writeDiscoveryCache({
        key: `${PHOTO_CACHE_PREFIX}places:${id}`,
        expiresAt,
        payload: hints,
      });
    }
  }

  function lookup<T extends NearbyResult | LocationResult | PlaceHoursResult>(
    pending: Map<
      string,
      PendingLookup<T | Exclude<LocationResult, { kind: 'results' }>>
    >,
    path: string,
    params: URLSearchParams,
    parse: (json: unknown) => T,
    signal?: AbortSignal,
    timeoutMs = TIMEOUT_MS,
    observe?: DiscoveryLookup,
    withExpiry: (result: T, expiresAt: number, payload: unknown) => T = (
      result,
    ) => result,
  ) {
    if (signal?.aborted) return Promise.resolve(aborted);
    const queryKey = lookupKey(path, params);
    const existing = pending.get(queryKey);
    if (existing) {
      observe?.('coalesced');
      return subscribeToLookup(existing, () => remove(existing), signal);
    }
    const controller = new AbortController();
    const remove = (
      search: PendingLookup<T | Exclude<LocationResult, { kind: 'results' }>>,
    ) => {
      if (pending.get(queryKey) === search) pending.delete(queryKey);
    };
    const result = (async () => {
      const entry = await freshEntry(queryKey);
      if (controller.signal.aborted) return aborted;
      if (entry) {
        remember(entry);
        observe?.('cache-hit');
        return withExpiry(parse(entry.payload), entry.expiresAt, entry.payload);
      }
      observe?.('cache-miss');
      return request(
        path,
        params,
        parse,
        controller.signal,
        timeoutMs,
        observe,
        (response, payload) => {
          if (response.kind !== 'results' && response.kind !== 'details')
            return response;
          const ttl =
            response.kind === 'details' && !response.openingHours
              ? 6 * HOUR_MS
              : path === '/v2/places'
                ? SEARCH_CACHE_MS
                : 24 * HOUR_MS;
          const entry = { key: queryKey, expiresAt: Date.now() + ttl, payload };
          if (JSON.stringify(payload).length <= MAX_CACHE_CHARS) {
            remember(entry);
            void writeDiscoveryCache(entry);
          }
          return withExpiry(response, entry.expiresAt, payload);
        },
      );
    })();
    // All three provider result unions share the transport failures.
    const search = {
      controller,
      result: result.finally(() => remove(search)),
      subscribers: 0,
    };
    pending.set(queryKey, search);
    return subscribeToLookup(search, () => remove(search), signal);
  }

  return {
    resolveRoute: createItineraryRouteResolver({
      configured: Boolean(key),
      request: (leg, signal, permit): Promise<RouteResult> =>
        request(
          '/v1/routing',
          routeParameters(leg),
          (json) => parseRouteResponse(json, leg),
          signal,
          TIMEOUT_MS,
          undefined,
          (result) => result,
          permit,
        ),
    }),
    async lookupVenuePhotoHints(venue, signal, observe) {
      if (!key) return { kind: 'missing-key' };
      const params = photoDetailsParams(venue);
      if (!params) return { kind: 'unavailable' };
      const result = await lookup(
        details,
        DETAILS_PATH,
        params,
        parsePlaceHours,
        signal,
        TIMEOUT_MS,
        observe,
      );
      if (result.kind !== 'details') return result;
      const entry = await freshEntry(lookupKey(DETAILS_PATH, params));
      if (signal.aborted) return { kind: 'aborted' };
      const id = params.get('id');
      return {
        kind: 'details',
        hints: id
          ? readPlacePhotoHints(entry?.payload, id)
          : readMatchingPhotoHints(entry?.payload, (properties) =>
              matchesCoordinatePhotoVenue(properties, venue),
            ),
      };
    },
    async readCachedVenuePhotoHints(id, signal) {
      if (signal.aborted) return;
      const memory = photoHints.get(id);
      const stored =
        memory && memory.expiresAt > Date.now()
          ? undefined
          : await readDiscoveryCache(`${PHOTO_CACHE_PREFIX}places:${id}`);
      const payload =
        stored && isRecord(stored.payload) ? stored.payload : undefined;
      const references = readVenuePhotoReferences(payload?.references);
      const places =
        memory && memory.expiresAt > Date.now()
          ? memory.hints
          : references && {
              references,
              osm: nonempty(payload?.osm),
              countryCode: nonempty(payload?.countryCode),
            };
      const entry = await freshEntry(
        lookupKey(DETAILS_PATH, detailsParams(id)),
      );
      if (signal.aborted) return;
      const details =
        entry && readPlacePhotoHints(entry.payload, id, places?.osm);
      if (!places || !details) return places || details;
      if (
        places.countryCode &&
        details.countryCode &&
        places.countryCode !== details.countryCode
      )
        return;
      for (const field of ['wikidata', 'wikipedia', 'file'] as const) {
        if (
          places.references[field] &&
          details.references[field] &&
          places.references[field] !== details.references[field]
        )
          return;
      }
      return {
        ...places,
        references: {
          wikidata: places.references.wikidata ?? details.references.wikidata,
          wikipedia:
            places.references.wikipedia ?? details.references.wikipedia,
          file: places.references.file ?? details.references.file,
        },
        countryCode: places.countryCode ?? details.countryCode,
      };
    },
    async readCachedPlaceHours(id, signal) {
      if (signal?.aborted) return;
      const entry = await new Promise<DiscoveryCacheEntry | undefined>(
        (resolve, reject) => {
          const cancel = () => resolve(undefined);
          signal?.addEventListener('abort', cancel, { once: true });
          void freshEntry(lookupKey(DETAILS_PATH, detailsParams(id)))
            .then(resolve, reject)
            .finally(() => signal?.removeEventListener('abort', cancel));
        },
      );
      if (!entry || entry.expiresAt <= Date.now() || signal?.aborted) return;
      const result = parsePlaceHours(entry.payload);
      if (result.kind !== 'details') return;
      remember(entry);
      return { ...result, hoursExpireAt: entry.expiresAt };
    },
    placeHours(id, signal, observe) {
      if (!key) return Promise.resolve({ kind: 'missing-key' });
      return lookup(
        details,
        DETAILS_PATH,
        detailsParams(id),
        parsePlaceHours,
        signal,
        TIMEOUT_MS,
        observe,
        (result, expiresAt) =>
          result.kind === 'details'
            ? { ...result, hoursExpireAt: expiresAt }
            : result,
      );
    },
    searchLocations(text, signal) {
      if (!key) return Promise.resolve({ kind: 'missing-key' });
      return lookup(
        locations,
        '/v1/geocode/autocomplete',
        new URLSearchParams({
          text,
          limit: '8',
          format: 'json',
          lang: DISCOVERY_LANGUAGE,
        }),
        parseLocations,
        signal,
      );
    },
    reverseLocation(point, signal) {
      if (!key) return Promise.resolve({ kind: 'missing-key' });
      if (!isCoordinate(point.lat, point.lng))
        return Promise.resolve({ kind: 'unavailable' });
      return lookup(
        locations,
        '/v1/geocode/reverse',
        new URLSearchParams({
          lat: String(point.lat),
          lon: String(point.lng),
          limit: '1',
          format: 'json',
          lang: DISCOVERY_LANGUAGE,
        }),
        (json) => {
          const result = parseLocations(json);
          if (result.kind !== 'results') return result;
          return {
            ...result,
            suggestions: result.suggestions.filter(
              (suggestion) =>
                calculateDistanceMiles(point, suggestion) * 1609.344 <= 2000,
            ),
          };
        },
        signal,
      );
    },
    async searchNearby(query, signal, observe) {
      if (signal?.aborted) return aborted;
      if (!key) return { kind: 'missing-key' };
      const { area, category, offset = 0 } = query;
      if (
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset > Number.MAX_SAFE_INTEGER - PAGE_SIZE ||
        !Object.hasOwn(GEOAPIFY_CATEGORIES, category) ||
        !isValidNearbyArea(
          area,
          query.purpose === 'generation'
            ? MAX_GENERATION_RADIUS_METERS
            : undefined,
        )
      )
        return { kind: 'invalid-query' };
      const params = new URLSearchParams({
        categories:
          query.restaurantsOnly && category === 'Food'
            ? 'catering.restaurant'
            : GEOAPIFY_CATEGORIES[category].join(','),
        filter: geoapifyAreaFilter(area),
        limit: String(PAGE_SIZE),
        offset: String(offset),
        lang: DISCOVERY_LANGUAGE,
      });
      if (query.purpose === 'generation') params.set('conditions', 'named');
      const center = areaCenter(area);
      params.set('bias', `proximity:${center.lng},${center.lat}`);

      return lookup(
        nearby,
        '/v2/places',
        params,
        (json) => parsePlaces(json, query),
        signal,
        PLACES_TIMEOUT_MS,
        observe,
        (page, expiresAt, payload) => {
          if (page.kind === 'results') {
            rememberPlacesMedia(payload, page.places, expiresAt);
            for (const place of page.places) {
              if (place.openingHours) place.hoursExpireAt = expiresAt;
            }
          }
          return page;
        },
      );
    },
  };
}

export const geoapifyDiscovery = createGeoapifyDiscovery();
