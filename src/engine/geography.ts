import type { ScheduledStop, Venue } from '../types/trip';
import { calculateDistanceMiles } from './haversine';
import { SchedulingError } from './schedulingError';
import { mealWalkingLimit, type PlanningPolicy } from './planningPolicy';

/** Radius is straight-line; leg limits use the supplied walking estimate.
 * The default street-grid estimate is not a verified pedestrian route.
 */
export function validateGeography(
  stops: ScheduledStop[],
  policy?: PlanningPolicy,
): void {
  const maxMealWalkingMiles = mealWalkingLimit(policy);
  const anchors = new Map<string, Venue>();
  for (const [index, stop] of stops.entries()) {
    const previous = stops[index - 1];
    const travel = stop.travelFromPrevious;
    const anchor = anchors.get(stop.timeBlock);
    if (stop.timeBlock !== 'Evening') {
      if (anchor && calculateDistanceMiles(anchor, stop.venue) > 2)
        throw new SchedulingError(
          'A daytime block exceeds its two-mile radius.',
        );
      if (!anchor) anchors.set(stop.timeBlock, stop.venue);
    }
    if (stop.isMealSlot) {
      if (!previous || !travel || travel.distanceMiles > maxMealWalkingMiles)
        throw new SchedulingError(
          `Meals require a preceding stop within ${maxMealWalkingMiles} estimated walking miles.`,
        );
    }
    if (previous?.timeBlock === stop.timeBlock) {
      if (calculateDistanceMiles(previous.venue, stop.venue) > 2)
        throw new SchedulingError(
          'Cross-city travel requires a block transition.',
        );
      if (
        stop.timeBlock !== 'Evening' &&
        (!travel || travel.distanceMiles >= 1.25)
      )
        throw new SchedulingError(
          'Daytime legs must be under 1.25 estimated walking miles.',
        );
    }
  }
}

/** Advisory diagnostics for user-customized routes; never changes the stops. */
export function manualGeographyWarnings(stops: ScheduledStop[]): string[] {
  const warnings = new Set<string>();
  const anchors = new Map<string, Venue>();
  for (const [index, stop] of stops.entries()) {
    const previous = stops[index - 1];
    const anchor = anchors.get(stop.timeBlock);
    if (stop.timeBlock !== 'Evening') {
      if (anchor && calculateDistanceMiles(anchor, stop.venue) > 2)
        warnings.add(
          `${stop.timeBlock} stops extend beyond the recommended two-mile cluster.`,
        );
      if (!anchor) anchors.set(stop.timeBlock, stop.venue);
    }
    if (previous?.timeBlock === stop.timeBlock) {
      if (calculateDistanceMiles(previous.venue, stop.venue) > 2)
        warnings.add(
          `Cross-city travel within ${stop.timeBlock.toLowerCase()}; consider reordering stops.`,
        );
      if (
        stop.timeBlock !== 'Evening' &&
        (stop.travelFromPrevious?.distanceMiles ?? 0) >= 1.25
      )
        warnings.add(
          `Long daytime walk to ${stop.venue.name}: ${stop.travelFromPrevious!.distanceMiles.toFixed(1)} mi.`,
        );
    }
  }
  return [...warnings];
}
