import type { Category } from '../../types/trip';

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface LocationMetadata {
  city?: string;
  region?: string;
  country?: string;
  countryCode?: string;
  timeZone?: string;
}

export type NearbyArea =
  | { kind: 'radius'; center: Coordinates; radiusMeters: number }
  | {
      kind: 'viewport';
      west: number;
      south: number;
      east: number;
      north: number;
    };

export interface NearbyQuery {
  area: NearbyArea;
  category: Category;
  offset?: number;
  restaurantsOnly?: boolean;
  purpose?: 'generation';
}

export interface DiscoveryPlace extends Coordinates, LocationMetadata {
  id: string;
  name: string;
  originalName?: string;
  address?: string;
  categories: Category[];
  source: { provider: 'geoapify'; placeId: string };
}

export interface DiscoveryAttribution {
  label: string;
  url: string;
}

export type NearbyResult =
  | {
      kind: 'results';
      places: DiscoveryPlace[];
      nextOffset: number | null;
      attribution: readonly DiscoveryAttribution[];
    }
  | { kind: 'rate-limited'; retryAt: number }
  | {
      kind:
        | 'missing-key'
        | 'unauthorized'
        | 'invalid-query'
        | 'aborted'
        | 'timed-out'
        | 'unavailable'
        | 'invalid-response';
    };

export interface PlaceDiscovery {
  searchNearby(query: NearbyQuery, signal?: AbortSignal): Promise<NearbyResult>;
  placeHours(id: string, signal?: AbortSignal): Promise<PlaceHoursResult>;
  searchLocations(text: string, signal?: AbortSignal): Promise<LocationResult>;
  reverseLocation(
    point: Coordinates,
    signal?: AbortSignal,
  ): Promise<LocationResult>;
}

export interface LocationSuggestion extends Coordinates, LocationMetadata {
  id: string;
  label: string;
  originalLabel?: string;
}

export type LocationResult =
  | { kind: 'results'; suggestions: LocationSuggestion[] }
  | { kind: 'rate-limited'; retryAt: number }
  | {
      kind:
        | 'missing-key'
        | 'unauthorized'
        | 'aborted'
        | 'timed-out'
        | 'unavailable';
    };

export type PlaceHoursResult =
  | { kind: 'details'; openingHours: string | null }
  | Exclude<LocationResult, { kind: 'results' }>;
