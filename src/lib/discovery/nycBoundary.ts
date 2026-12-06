import manhattan from './manhattanBoundary.json';
import boundary from './nycBoundary.json';
import type { Coordinates, NearbyArea } from './types';

export const NYC_BOUNDARY_ATTRIBUTION = {
  label: boundary.properties.attribution,
  url: boundary.properties.license,
};

const polygons = boundary.geometry.coordinates;
const vertices = polygons.flat(2);
const west = Math.min(...vertices.map(([lng]) => lng));
const east = Math.max(...vertices.map(([lng]) => lng));
const south = Math.min(...vertices.map(([, lat]) => lat));
const north = Math.max(...vertices.map(([, lat]) => lat));

export function isCoordinate(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    lat >= -90 &&
    lat <= 90 &&
    typeof lng === 'number' &&
    lng >= -180 &&
    lng <= 180
  );
}

function inRing({ lat, lng }: Coordinates, ring: number[][]): boolean {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [aLng, aLat] = ring[i - 1];
    const [bLng, bLat] = ring[i];
    if (
      lng >= Math.min(aLng, bLng) &&
      lng <= Math.max(aLng, bLng) &&
      lat >= Math.min(aLat, bLat) &&
      lat <= Math.max(aLat, bLat) &&
      Math.abs((lng - aLng) * (bLat - aLat) - (lat - aLat) * (bLng - aLng)) <
        1e-12
    )
      return true;
    if (
      aLat > lat !== bLat > lat &&
      lng < aLng + ((lat - aLat) * (bLng - aLng)) / (bLat - aLat)
    )
      inside = !inside;
  }
  return inside;
}

export function isInManhattan(point: Coordinates): boolean {
  return (
    isInNewYorkCity(point) &&
    manhattan.geometry.coordinates.some(
      ([outline, ...holes]) =>
        inRing(point, outline) && !holes.some((hole) => inRing(point, hole)),
    )
  );
}

export function isInNewYorkCity(point: Coordinates): boolean {
  return (
    point.lng >= west &&
    point.lng <= east &&
    point.lat >= south &&
    point.lat <= north &&
    polygons.some(
      ([outline, ...holes]) =>
        inRing(point, outline) && !holes.some((hole) => inRing(point, hole)),
    )
  );
}

export function isValidNearbyArea(area: NearbyArea): boolean {
  if (area.kind === 'radius') {
    return (
      Number.isSafeInteger(area.radiusMeters) &&
      area.radiusMeters > 0 &&
      isInNewYorkCity(area.center)
    );
  }
  return (
    area.west < area.east &&
    area.south < area.north &&
    isCoordinate(area.south, area.west) &&
    isCoordinate(area.north, area.east) &&
    area.west < east &&
    area.east > west &&
    area.south < north &&
    area.north > south
  );
}
