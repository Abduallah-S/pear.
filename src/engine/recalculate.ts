import type { DaySchedule, ScheduledStop, TripState } from '../types/trip';
import { calculateDayMetrics } from './metrics';
import { validateGeography } from './geography';
import { mealWalkingAttempts, STRICT_PLANNING_POLICY } from './planningPolicy';
import {
  scheduleOrderedStops,
  SchedulingError,
  validateSavedSchedule,
  type ScheduleOptions,
} from './scheduleConstraints';
export { formatTime } from './scheduleConstraints';

export function recalculateStops(
  stops: ScheduledStop[],
  startMinutes?: number,
  options: ScheduleOptions = {},
): ScheduledStop[] {
  const context = {
    ...options,
    startMinutes: startMinutes ?? options.startMinutes ?? 540,
  };
  const meals = stops.filter((stop) => stop.isMealSlot);
  if (!meals.length) {
    const result = scheduleOrderedStops(stops, context);
    if (context.validationMode !== 'manual')
      validateGeography(result, context.policy);
    return result;
  }
  if (!options.optionalMeals && meals.length !== 2)
    throw new SchedulingError('Both meal anchors are required.');
  const lunch =
    meals.find((stop) => stop.id.endsWith('-lunch')) ??
    (options.optionalMeals ? undefined : meals[0]);
  const dinner =
    meals.find((stop) => stop.id.endsWith('-dinner')) ??
    (options.optionalMeals ? undefined : meals[1]);
  if (
    options.optionalMeals &&
    Number(Boolean(lunch)) + Number(Boolean(dinner)) !== meals.length
  )
    throw new SchedulingError(
      'Assign at most one lunch and one dinner per day.',
    );
  const activities = stops.filter((stop) => !stop.isMealSlot);
  const failures = new Set<string>();
  // Keep meals chronological and retain the requested primary activity order.
  // Prefer the original meal distance before trying the approved fallback.
  const policies =
    context.validationMode === 'manual'
      ? [context.policy]
      : mealWalkingAttempts(context.policy).map((maxMealWalkingMiles) => ({
          ...(context.policy ?? STRICT_PLANNING_POLICY),
          maxMealWalkingMiles,
        }));
  for (const policy of policies) {
    for (let lunchIndex = activities.length; lunchIndex >= 0; lunchIndex--) {
      for (
        let dinnerIndex = activities.length;
        dinnerIndex >= lunchIndex;
        dinnerIndex--
      ) {
        const ordered = [
          ...activities.slice(0, lunchIndex),
          ...(lunch ? [lunch] : []),
          ...activities.slice(lunchIndex, dinnerIndex),
          ...(dinner ? [dinner] : []),
          ...activities.slice(dinnerIndex),
        ];
        try {
          const result = scheduleOrderedStops(ordered, context);
          if (context.validationMode !== 'manual')
            validateGeography(result, policy);
          return result;
        } catch (error) {
          if (!(error instanceof SchedulingError)) throw error;
          failures.add(error.message);
        }
      }
    }
  }
  if (context.validationMode === 'manual')
    throw new SchedulingError(
      `No arrangement preserves the requested activity order, protected meals and daily hours. Conflicts include: ${[...failures].slice(0, 2).join(' ')}`,
    );
  throw new SchedulingError(
    'This edit cannot satisfy meal windows, opening hours and geographic limits.',
  );
}
export function recalculateDaySchedule(
  day: DaySchedule,
  startMinutes?: number,
  options: ScheduleOptions = {},
): DaySchedule {
  const stops = recalculateStops(
    day.stops.map((stop) => ({ ...stop, dayNumber: day.dayNumber })),
    startMinutes,
    options,
  );
  const metrics = calculateDayMetrics(stops);
  return {
    ...day,
    stops,
    totalWalkingMiles: metrics.totalWalkingMiles,
    totalDwellHours: metrics.totalDwellHours,
  };
}

/** Validate a proposed edit completely before the caller commits any trip state. */
export function recalculateEditedDay(
  trip: Pick<TripState, 'days'>,
  dayNumber: number,
  nextStops: ScheduledStop[],
  options: ScheduleOptions = {},
): DaySchedule {
  const day = trip.days.find((candidate) => candidate.dayNumber === dayNumber);
  if (
    !day ||
    (options.validationMode !== 'manual' &&
      !validateSavedSchedule(day, options))
  )
    throw new SchedulingError(
      'Regenerate this saved itinerary before editing so meals, opening hours and geography can be protected.',
    );
  const meals = day.stops.filter((stop) => stop.isMealSlot);
  if (
    options.validationMode === 'manual' &&
    !options.optionalMeals &&
    meals.length !== 2
  )
    throw new SchedulingError(
      'Regenerate this itinerary to restore its protected lunch and dinner before editing.',
    );
  if (options.validationMode === 'manual') {
    const unavailable = nextStops.find(
      (stop) => options.manualAvailability?.[stop.venueId]?.status === 'closed',
    );
    if (unavailable)
      throw new SchedulingError(
        `${unavailable.venue.name}: ${options.manualAvailability![unavailable.venueId].message}`,
      );
  }
  const nextMeals = nextStops.filter((stop) => stop.isMealSlot);
  if (
    meals.length !== nextMeals.length ||
    meals.some((meal) => !nextMeals.some((stop) => stop.id === meal.id))
  )
    throw new SchedulingError(
      'Lunch and dinner are protected. Remove an activity instead.',
    );
  const allStops = [
    ...trip.days
      .filter((candidate) => candidate !== day)
      .flatMap((day) => day.stops),
    ...nextStops,
  ];
  if (new Set(allStops.map((stop) => stop.venueId)).size !== allStops.length)
    throw new SchedulingError('A venue cannot appear twice in one trip.');
  return recalculateDaySchedule(
    { ...day, stops: nextStops },
    undefined,
    options,
  );
}
