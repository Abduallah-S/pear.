import type { Category, TripState } from '../../types/trip';

type TripPreferences = Pick<
  TripState,
  'durationDays' | 'pacing' | 'selectedCategories'
>;

const categories: Category[] = [
  'History',
  'Art',
  'Food',
  'Nature',
  'Architecture',
  'Nightlife',
];

/** Recover legacy preferences without changing saved stops or their times. */
export function restoreTripPreferences(
  trip: Partial<Omit<TripState, 'city'>>,
): TripPreferences {
  const selected = Array.isArray(trip.selectedCategories)
    ? trip.selectedCategories.filter((category) =>
        categories.includes(category),
      )
    : [];
  const inferred = (trip.days ?? []).flatMap((day) =>
    day.stops
      .filter((stop) => !stop.isMealSlot)
      .map((stop) => stop.venue.category)
      .filter((category) => categories.includes(category)),
  );
  const duration = trip.durationDays ?? trip.days?.length;
  const interests: Category[] = selected.length
    ? selected
    : inferred.length
      ? inferred
      : ['History', 'Food'];
  return {
    durationDays:
      duration === 1 || duration === 2 || duration === 3 ? duration : 2,
    pacing:
      trip.pacing === 'Relaxed' || trip.pacing === 'Packed'
        ? trip.pacing
        : 'Moderate',
    selectedCategories: [...new Set(interests)],
  };
}
