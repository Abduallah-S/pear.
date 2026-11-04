import type { ScheduledStop, Venue } from '../types/trip';
import { calculateDistanceMiles } from './haversine';
import { SchedulingError } from './scheduleConstraints';

/** Radius is straight-line; leg limits use the supplied walking estimate.
 * The default street-grid estimate is not a verified pedestrian route.
 */
export function validateGeography(stops: ScheduledStop[]): void {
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
      if (!previous || !travel || travel.distanceMiles > 0.5)
        throw new SchedulingError(
          'Meals require a preceding stop within 0.5 estimated walking miles.',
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
