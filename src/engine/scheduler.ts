import type {
  Category,
  DaySchedule,
  PacingStyle,
  ScheduledStop,
  TripDuration,
  TripState,
  Venue,
} from '../types/trip';
import { isTripDuration } from '../types/trip';
import { calculateDistanceMiles } from './haversine';
import { calculateDayMetrics } from './metrics';
import { validateGeography } from './geography';
import { estimateWalkingTravel } from './travelTime';
import {
  activityTargets,
  mealWalkingLimit,
  mealWalkingAttempts,
  PACE_ACTIVITY_TARGETS,
  PREFERRED_MEAL_WALKING_MILES,
  STRICT_PLANNING_POLICY,
} from './planningPolicy';
import {
  scheduleOrderedStops,
  SchedulingError,
  type ScheduleOptions,
} from './scheduleConstraints';

export interface GenerationContext extends ScheduleOptions {
  tripId?: string;
  timestamp?: string;
  onNotice?: (message: string) => void;
}
function compareIds(first: Venue, second: Venue) {
  return first.id < second.id ? -1 : first.id > second.id ? 1 : 0;
}
function stopFor(
  venue: Venue,
  dayNumber: number,
  meal?: 'lunch' | 'dinner',
): ScheduledStop {
  return {
    id: `${venue.id}-day-${dayNumber}-${meal ?? 'activity'}`,
    venueId: venue.id,
    venue: {
      ...venue,
      dwellTimeMinutes: meal
        ? Math.max(60, venue.dwellTimeMinutes)
        : venue.dwellTimeMinutes,
    },
    dayNumber,
    timeBlock: 'Morning',
    arrivalTime: '',
    departureTime: '',
    transitBufferMinutes: 0,
    ...(meal ? { isMealSlot: true } : {}),
  };
}
function attempt(
  stops: ScheduledStop[],
  context: ScheduleOptions,
): ScheduledStop[] | undefined {
  try {
    const result = scheduleOrderedStops(stops, context);
    return result;
  } catch (error) {
    if (!(error instanceof SchedulingError)) throw error;
    return undefined;
  }
}
/** Deterministic bounded search; failures do not prove that no arrangement exists. */
function generateAtTarget(
  venues: Venue[],
  durationDays: TripDuration,
  pacing: PacingStyle,
  selectedCategories: Category[],
  context: GenerationContext,
  target: number,
  allowRevisits: boolean,
): TripState {
  if (
    !selectedCategories.length ||
    !isTripDuration(durationDays) ||
    !PACE_ACTIVITY_TARGETS[pacing]
  )
    throw new SchedulingError('Choose valid trip preferences.');
  if (new Set(venues.map((venue) => venue.id)).size !== venues.length)
    throw new SchedulingError('Catalog venue IDs must be unique.');
  const sorted = [...venues].sort(compareIds);
  const primary = sorted.filter((venue) =>
    selectedCategories.includes(venue.category),
  );
  const food = sorted.filter((venue) => venue.category === 'Food');
  const visits = new Map<string, number>();
  const available = (venue: Venue) => allowRevisits || !visits.has(venue.id);
  const compareVisits = (a: Venue, b: Venue) =>
    (visits.get(a.id) ?? 0) - (visits.get(b.id) ?? 0);
  const days: DaySchedule[] = [];
  const maxMealWalkingMiles = mealWalkingLimit(context.policy);
  const hasCapacity = (assigned: Set<string>, remainingDays: number) => {
    const remainingFood = food.filter(
      (venue) => !visits.has(venue.id) && !assigned.has(venue.id),
    ).length;
    const remainingPrimary = primary.filter(
      (venue) => !visits.has(venue.id) && !assigned.has(venue.id),
    );
    const foodActivities = remainingPrimary.filter(
      (venue) => venue.category === 'Food',
    ).length;
    // Future meal venues cannot also be counted as future primary activities.
    return (
      remainingFood >= remainingDays * 2 &&
      remainingPrimary.length -
        foodActivities +
        Math.min(foodActivities, remainingFood - remainingDays * 2) >=
        remainingDays * target
    );
  };
  if (
    !allowRevisits &&
    durationDays > 3 &&
    !hasCapacity(new Set(), durationDays)
  )
    throw new SchedulingError(
      'The catalog cannot fill this trip with unique venues.',
    );

  for (let day = 1; day <= durationDays; day++) {
    const leavesFutureCapacity = (assigned: Set<string>) =>
      allowRevisits || hasCapacity(assigned, durationDays - day);
    let attempts = 0;
    const visited = new Set<string>();
    const completeDay = (
      ordered: ScheduledStop[],
      anchor: Venue,
    ): ScheduledStop[] | undefined => {
      const key = ordered.map((stop) => stop.id).join('|');
      if (visited.has(key)) return undefined;
      visited.add(key);
      if (++attempts > 20000)
        throw new SchedulingError(
          `Day ${day}: deterministic search limit reached without a compliant ${pacing} plan. Try fewer days or more interests.`,
        );
      const result = attempt(ordered, context);
      if (!result) return undefined;
      const activities = result.filter((stop) => !stop.isMealSlot);
      if (activities.length === target) {
        try {
          validateGeography(result, context.policy);
          return result;
        } catch (error) {
          if (!(error instanceof SchedulingError)) throw error;
          return undefined;
        }
      }
      const assigned = new Set(result.map((stop) => stop.venueId));
      const previous = activities.at(-1)!.venue;
      const ranked = primary
        .filter(
          (venue) =>
            available(venue) &&
            !assigned.has(venue.id) &&
            leavesFutureCapacity(new Set([...assigned, venue.id])),
        )
        .sort((a, b) => {
          const da = calculateDistanceMiles(anchor, a);
          const db = calculateDistanceMiles(anchor, b);
          return (
            Number(da > 2) - Number(db > 2) ||
            (da > 2 ? da - db : 0) ||
            compareVisits(a, b) ||
            calculateDistanceMiles(previous, a) -
              calculateDistanceMiles(previous, b) ||
            compareIds(a, b)
          );
        });
      for (const venue of ranked) {
        for (let index = 0; index <= result.length; index++) {
          const completed = completeDay(
            [
              ...result.slice(0, index),
              stopFor(venue, day),
              ...result.slice(index),
            ],
            anchor,
          );
          if (completed) return completed;
        }
      }
    };
    let stops: ScheduledStop[] | undefined;
    for (const candidate of primary.filter(available).sort(compareVisits)) {
      // Enumerate every eligible meal pair. Acceptance uses each meal's actual
      // predecessor after timing/insertion, never its distance from the anchor.
      const estimate = context.estimateTravel ?? estimateWalkingTravel;
      const meals = food
        .filter(
          (venue) =>
            available(venue) &&
            venue.id !== candidate.id &&
            [...primary, ...food].some(
              (previous) =>
                previous.id !== venue.id &&
                available(previous) &&
                estimate(previous, venue).distanceMiles <= maxMealWalkingMiles,
            ),
        )
        .sort(compareVisits);
      for (const lunch of meals) {
        for (const dinner of meals) {
          if (
            lunch.id === dinner.id ||
            !leavesFutureCapacity(new Set([candidate.id, lunch.id, dinner.id]))
          )
            continue;
          const base = [
            stopFor(lunch, day, 'lunch'),
            stopFor(dinner, day, 'dinner'),
          ];
          for (let index = 0; index <= base.length; index++) {
            stops = completeDay(
              [
                ...base.slice(0, index),
                stopFor(candidate, day),
                ...base.slice(index),
              ],
              candidate,
            );
            if (stops) break;
          }
          if (stops) break;
        }
        if (stops) break;
      }
      if (stops) break;
    }
    if (!stops)
      throw new SchedulingError(
        `Day ${day}: no compliant ${pacing} plan found under the deterministic search policy. Required: ${target} matching activities, two distinct meals within ${maxMealWalkingMiles} estimated walking miles of their preceding stops, opening hours, meal windows, and block/leg limits. Try fewer days or more interests.`,
      );
    stops.forEach((stop) => {
      visits.set(stop.venueId, (visits.get(stop.venueId) ?? 0) + 1);
    });
    const metrics = calculateDayMetrics(stops);
    days.push({
      dayNumber: day,
      stops,
      totalWalkingMiles: metrics.totalWalkingMiles,
      totalDwellHours: metrics.totalDwellHours,
    });
  }
  const timestamp = context.timestamp ?? '1970-01-01T00:00:00.000Z';
  return {
    id: context.tripId ?? 'trip-deterministic',
    city: 'New York City',
    durationDays,
    pacing,
    selectedCategories: [...selectedCategories],
    days,
    createdAt: timestamp,
    lastUpdated: timestamp,
  };
}

/** Try the requested pace first. Fallback is opt-in and never returns a partial trip. */
export function generateTrip(
  venues: Venue[],
  durationDays: TripDuration,
  pacing: PacingStyle,
  selectedCategories: Category[],
  context: GenerationContext = {},
): TripState {
  if (!PACE_ACTIVITY_TARGETS[pacing])
    throw new SchedulingError('Choose valid trip preferences.');
  const policy = context.policy ?? STRICT_PLANNING_POLICY;
  const maxMealWalkingMiles = mealWalkingLimit(policy);
  const limits = mealWalkingAttempts(policy);
  const targets = activityTargets(pacing, policy);
  const revisitAttempts = durationDays > 3 ? [false, true] : [false];
  let lastFailure: SchedulingError | undefined;
  for (const allowRevisits of revisitAttempts) {
    for (const target of targets) {
      for (const limit of limits) {
        let trip: TripState;
        try {
          trip = generateAtTarget(
            venues,
            durationDays,
            pacing,
            selectedCategories,
            { ...context, policy: { ...policy, maxMealWalkingMiles: limit } },
            target,
            allowRevisits,
          );
        } catch (error) {
          if (!(error instanceof SchedulingError)) throw error;
          lastFailure = error;
          continue;
        }
        if (target < PACE_ACTIVITY_TARGETS[pacing])
          context.onNotice?.(
            `${pacing} fallback: ${target} matching activities per day instead of ${PACE_ACTIVITY_TARGETS[pacing]} so the complete trip fits.`,
          );
        if (
          trip.days.some((day) =>
            day.stops.some(
              (stop) =>
                stop.isMealSlot &&
                (stop.travelFromPrevious?.distanceMiles ?? 0) >
                  PREFERRED_MEAL_WALKING_MILES,
            ),
          )
        )
          context.onNotice?.(
            `Meal-distance fallback: some meal walks exceed the preferred 0.5 miles, with a ${maxMealWalkingMiles}-mile maximum. Review the planning adjustments below.`,
          );
        return trip;
      }
    }
  }
  throw lastFailure!;
}
