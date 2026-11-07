import type { TravelEstimate, Venue } from '../types/trip';
import { calculateDistanceMiles } from './haversine';

const STREET_GRID_FACTOR = 1.25;
const WALKING_SPEED_MILES_PER_HOUR = 3;

export type TravelEstimator = (from: Venue, to: Venue) => TravelEstimate;

export function estimateWalkingTravel(from: Venue, to: Venue): TravelEstimate {
  const distanceMiles = calculateDistanceMiles(from, to) * STREET_GRID_FACTOR;
  const durationMinutes = Math.max(
    1,
    Math.ceil((distanceMiles / WALKING_SPEED_MILES_PER_HOUR) * 60),
  );

  return {
    // Street-grid approximation, not a measured route. Round daily totals only.
    distanceMiles,
    durationMinutes,
    mode: 'walking',
  };
}
