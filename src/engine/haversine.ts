import type { Venue } from '../types/trip';

const EARTH_RADIUS_MILES = 3958.8;

function toRadians(degrees: number) {
  return (degrees * Math.PI) / 180;
}

export function calculateDistanceMiles(
  first: Pick<Venue, 'lat' | 'lng'>,
  second: Pick<Venue, 'lat' | 'lng'>,
) {
  const latitudeDelta = toRadians(second.lat - first.lat);
  const longitudeDelta = toRadians(second.lng - first.lng);
  const firstLatitude = toRadians(first.lat);
  const secondLatitude = toRadians(second.lat);
  const rawHaversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(firstLatitude) *
      Math.cos(secondLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;

  const haversine = Math.min(1, Math.max(0, rawHaversine));
  return (
    2 *
    EARTH_RADIUS_MILES *
    Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
  );
}

export function calculateTotalRouteDistance(stops: Array<{ venue: Venue }>) {
  return stops.slice(1).reduce((total, stop, index) => {
    return total + calculateDistanceMiles(stops[index].venue, stop.venue);
  }, 0);
}
