import type { Coordinates, NearbyArea } from './types';

const METERS_PER_DEGREE = 111_195;
export const SEARCH_RADII = [500, 1000, 2000] as const;
export const MAX_GENERATION_RADIUS_METERS = 5000;
type Viewport = Extract<NearbyArea, { kind: 'viewport' }>;

function normalizeLongitude(lng: number): number {
  return lng >= -180 && lng <= 180
    ? lng
    : ((((lng + 180) % 360) + 360) % 360) - 180;
}

export function isCoordinate(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function areaCenter(area: NearbyArea): Coordinates {
  return area.kind === 'radius'
    ? area.center
    : { lat: (area.south + area.north) / 2, lng: (area.west + area.east) / 2 };
}

export function geoapifyAreaFilter(area: NearbyArea): string {
  return area.kind === 'radius'
    ? `circle:${area.center.lng},${area.center.lat},${area.radiusMeters}`
    : `rect:${area.west},${area.south},${area.east},${area.north}`;
}

function isBoundedViewport({ west, east, south, north }: Viewport): boolean {
  const longitudeSpan = east - west;
  const closestToEquator = Math.max(south, -north, 0);
  return (
    [west, east, south, north].every(Number.isFinite) &&
    longitudeSpan > 0 &&
    longitudeSpan < 180 &&
    south >= -90 &&
    north <= 90 &&
    south < north &&
    (north - south) * METERS_PER_DEGREE <= 10_000 &&
    longitudeSpan *
      METERS_PER_DEGREE *
      Math.cos((closestToEquator * Math.PI) / 180) <=
      10_000
  );
}

export function isValidNearbyArea(
  area: NearbyArea,
  maxRadius: number = SEARCH_RADII[2],
): boolean {
  return area.kind === 'radius'
    ? isCoordinate(area.center.lat, area.center.lng) &&
        Number.isSafeInteger(area.radiusMeters) &&
        area.radiusMeters > 0 &&
        area.radiusMeters <= maxRadius
    : isBoundedViewport(area) && area.west >= -180 && area.east <= 180;
}

export function viewportSearchArea(
  bounds: Viewport,
  radiusMeters: number,
): NearbyArea | null {
  if (!isBoundedViewport(bounds)) return null;
  const west = normalizeLongitude(bounds.west);
  const east = west + (bounds.east - bounds.west);
  if (east <= 180) return { ...bounds, west, east };

  const center = areaCenter(bounds);
  return {
    kind: 'radius',
    center: { ...center, lng: normalizeLongitude(center.lng) },
    radiusMeters,
  };
}
