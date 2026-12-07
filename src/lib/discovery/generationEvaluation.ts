import { calculateDayMetrics } from '../../engine/metrics';
import type { Category, TripState } from '../../types/trip';

export function coversSlots(choices: readonly string[][]) {
  const assigned = new Map<string, number>();
  function assign(slot: number, visited: Set<string>): boolean {
    for (const id of choices[slot]) {
      if (visited.has(id)) continue;
      visited.add(id);
      const previous = assigned.get(id);
      if (previous === undefined || assign(previous, visited)) {
        assigned.set(id, slot);
        return true;
      }
    }
    return false;
  }
  return choices.every((_, slot) => assign(slot, new Set()));
}

export function coversDailySlots(
  choices: readonly string[][],
  perDay: number,
  count = perDay,
) {
  for (let index = 0; index < choices.length; index += perDay) {
    if (!coversSlots(choices.slice(index, index + count))) return false;
  }
  return true;
}

export function itineraryQuality(trip: TripState, interests: Category[]) {
  const visited = new Set<string>();
  const represented = new Set<Category>();
  let activityRevisits = 0;
  let mealRevisits = 0;
  let walkingMinutes = 0;
  for (const { stops } of trip.days) {
    walkingMinutes += calculateDayMetrics(stops).travelMinutes;
    for (const { venueId, venue, isMealSlot } of stops) {
      if (visited.has(venueId)) {
        if (isMealSlot) mealRevisits++;
        else activityRevisits++;
      }
      if (!isMealSlot) represented.add(venue.category);
      visited.add(venueId);
    }
  }
  return {
    distinctVenues: visited.size,
    activityRevisits,
    mealRevisits,
    unrepresentedInterests: interests.filter(
      (category) => !represented.has(category),
    ),
    walkingMinutes,
  };
}

export function compareItineraryQuality(
  candidate: ReturnType<typeof itineraryQuality>,
  incumbent: ReturnType<typeof itineraryQuality>,
) {
  return (
    incumbent.distinctVenues - candidate.distinctVenues ||
    candidate.activityRevisits - incumbent.activityRevisits ||
    candidate.mealRevisits - incumbent.mealRevisits ||
    candidate.unrepresentedInterests.length -
      incumbent.unrepresentedInterests.length ||
    candidate.walkingMinutes - incumbent.walkingMinutes
  );
}
