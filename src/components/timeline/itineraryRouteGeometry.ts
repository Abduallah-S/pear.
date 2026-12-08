import type { LatLngTuple } from 'leaflet';
import type { RouteGeometry } from '../../lib/discovery/itineraryRouting';
import { mapLongitude } from '../maps/mapCoordinates';

export function projectRoute(
  geometry: RouteGeometry,
  shifted: boolean,
): LatLngTuple[][] {
  const west = shifted ? 0 : -180;
  const east = west + 360;
  const paths: LatLngTuple[][] = [];
  for (const [first, ...rest] of geometry) {
    let previous: LatLngTuple = [first.lat, mapLongitude(first.lng, shifted)];
    let path = [previous];
    for (const { lat, lng } of rest) {
      const next: LatLngTuple = [lat, mapLongitude(lng, shifted)];
      const delta = next[1] - previous[1];
      if (Math.abs(delta) > 180) {
        const exitsWest = delta > 0;
        const boundary = exitsWest ? west : east;
        const opposite = exitsWest ? east : west;
        const wrappedDelta = delta + (exitsWest ? -360 : 360);
        const fraction = (boundary - previous[1]) / wrappedDelta;
        const crossing = previous[0] + fraction * (lat - previous[0]);
        path.push([crossing, boundary]);
        paths.push(path);
        path = [[crossing, opposite]];
      }
      path.push(next);
      previous = next;
    }
    paths.push(path);
  }
  return paths;
}
