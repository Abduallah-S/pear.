import type { TravelEstimate, Venue } from '../types/trip';
import { calculateDistanceMiles } from './haversine';

const STREET_GRID_FACTOR = 1.25;
const WALKING_SPEED_MILES_PER_HOUR = 3;

export function estimateWalkingTravel(from: Venue, to: Venue): TravelEstimate {
  const distanceMiles = calculateDistanceMiles(from, to) * STREET_GRID_FACTOR;
  const durationMinutes = Math.max(
    1,
    Math.ceil((distanceMiles / WALKING_SPEED_MILES_PER_HOUR) * 60),
  );

  return {
    distanceMiles: Number(distanceMiles.toFixed(1)),
    durationMinutes,
    mode: 'walking',
  };
}
