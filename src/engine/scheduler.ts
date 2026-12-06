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
  DINNER_WINDOW,
  fitsOpeningWindow,
  LUNCH_WINDOW,
  scheduleOrderedStops,
  venueIntervals,
  SchedulingError,
  type ScheduleOptions,
} from './scheduleConstraints';

export interface GenerationContext extends ScheduleOptions {
  hoursByDay?: Record<number, NonNullable<ScheduleOptions['hoursByVenue']>>;
  allowRevisits?: boolean | 'only';
  preferInterestVariety?: boolean;
  tripId?: string;
  timestamp?: string;
  onNotice?: (message: string) => void;
}
const DAY_SEARCH_LIMIT = 20_000;

export function permitsVenueRevisits(
  pacing: PacingStyle,
  duration: TripDuration,
) {
  return duration > 3 || (pacing === 'Packed' && duration > 1);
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

function fitsGeography(
  stops: ScheduledStop[],
  options: ScheduleOptions,
): boolean {
  try {
    validateGeography(stops, options.policy);
    return true;
  } catch (error) {
    if (!(error instanceof SchedulingError)) throw error;
    return false;
  }
}

interface PackedSearch {
  day: number;
  target: number;
  primary: Venue[];
  lunch: Venue[];
  dinner: Venue[];
  options: ScheduleOptions;
  leavesFutureCapacity: (assigned: Set<string>) => boolean;
  compareVisits: (a: Venue, b: Venue) => number;
  compareActivities: (stops: ScheduledStop[], a: Venue, b: Venue) => number;
}

function findPackedDay({
  day,
  target,
  primary,
  lunch,
  dinner,
  options,
  leavesFutureCapacity,
  compareVisits,
  compareActivities,
}: PackedSearch) {
  let attempts = 0;
  function search(
    prefix: ScheduledStop[],
    activities: number,
    meals: number,
  ): ScheduledStop[] | undefined {
    if (activities === target && meals === 2) return prefix;
    if (attempts >= DAY_SEARCH_LIMIT) return undefined;

    const previous = prefix.at(-1)?.venue;
    const used = new Set(prefix.map((stop) => stop.venueId));
    const compareRoute = (a: Venue, b: Venue) =>
      previous
        ? calculateDistanceMiles(previous, a) -
          calculateDistanceMiles(previous, b)
        : a.lng - b.lng;

    function append(candidates: Venue[], meal?: 'lunch' | 'dinner') {
      const ranked = candidates
        .filter((venue) => !used.has(venue.id))
        .sort(
          (a, b) =>
            (meal ? 0 : compareActivities(prefix, a, b)) ||
            compareVisits(a, b) ||
            compareRoute(a, b) ||
            compareIds(a, b),
        );
      for (const venue of ranked) {
        if (attempts >= DAY_SEARCH_LIMIT) break;
        if (!leavesFutureCapacity(new Set([...used, venue.id]))) continue;
        attempts++;
        const stops = attempt([...prefix, stopFor(venue, day, meal)], options);
        // Appending leaves earlier arrival times and legs fixed. An invalid
        // prefix therefore cannot become valid by adding later stops.
        if (!stops || !fitsGeography(stops, options)) continue;
        const completed = search(
          stops,
          activities + Number(!meal),
          meals + Number(!!meal),
        );
        if (completed) return completed;
      }
    }

    if (previous && meals < 2) {
      const completed = append(
        meals === 0 ? lunch : dinner,
        meals === 0 ? 'lunch' : 'dinner',
      );
      if (completed) return completed;
    }
    return activities < target ? append(primary) : undefined;
  }

  const stops = search([], 0, 0);
  return { stops, exhausted: attempts >= DAY_SEARCH_LIMIT };
}

function repeatPackedDay(previous: DaySchedule, day: number): ScheduledStop[] {
  return previous.stops.map((stop) => {
    const meal = stop.isMealSlot
      ? stop.id.endsWith('-lunch')
        ? 'lunch'
        : 'dinner'
      : undefined;
    return { ...stop, dayNumber: day, id: stopFor(stop.venue, day, meal).id };
  });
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
  const activityCounts = new Map<Category, number>();
  const compareActivities = (stops: ScheduledStop[], a: Venue, b: Venue) => {
    if (!context.preferInterestVariety || a.category === b.category) return 0;
    const score = (category: Category) =>
      (activityCounts.get(category) ?? 0) +
      stops.filter(
        (stop) => !stop.isMealSlot && stop.venue.category === category,
      ).length;
    return (
      score(a.category) - score(b.category) ||
      Number(a.category === 'Food') - Number(b.category === 'Food')
    );
  };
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
    permitsVenueRevisits(pacing, durationDays) &&
    !hasCapacity(new Set(), durationDays)
  )
    throw new SchedulingError(
      'The catalog cannot fill this trip with unique venues.',
    );

  const datedDays =
    context.hoursByDay &&
    Array.from({ length: durationDays }, (_, index) => {
      const options = {
        ...context,
        hoursByVenue: context.hoursByDay?.[index + 1],
      };
      const eligible = (
        venues: Venue[],
        window: [number, number],
        meal = false,
      ) =>
        venues.filter((venue) =>
          fitsOpeningWindow(
            venueIntervals(venue, options),
            window,
            meal
              ? Math.max(60, venue.dwellTimeMinutes)
              : venue.dwellTimeMinutes,
          ),
        );
      return {
        options,
        activities: eligible(primary, [
          context.startMinutes ?? 540,
          context.endMinutes ?? 1260,
        ]),
        lunch: eligible(food, LUNCH_WINDOW, true),
        dinner: eligible(food, DINNER_WINDOW, true),
      };
    });

  for (let day = 1; day <= durationDays; day++) {
    const datedDay = datedDays?.[day - 1];
    const dayOptions = datedDay?.options ?? context;
    const dayActivities = datedDay?.activities ?? primary;
    const dayLunch = datedDay?.lunch ?? food;
    const dayDinner = datedDay?.dinner ?? food;
    const futureUses = new Map<string, number>();
    for (const future of datedDays?.slice(day) ?? []) {
      for (const venue of new Set([
        ...future.activities,
        ...future.lunch,
        ...future.dinner,
      ])) {
        futureUses.set(venue.id, (futureUses.get(venue.id) ?? 0) + 1);
      }
    }
    const compareDay = (a: Venue, b: Venue) =>
      compareVisits(a, b) ||
      (futureUses.get(a.id) ?? 0) - (futureUses.get(b.id) ?? 0);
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
      if (++attempts > DAY_SEARCH_LIMIT)
        throw new SchedulingError(
          `Day ${day}: deterministic search limit reached without a compliant ${pacing} plan. Try fewer days or more interests.`,
          'search-limit',
        );
      const result = attempt(ordered, dayOptions);
      if (!result) return undefined;
      const activities = result.filter((stop) => !stop.isMealSlot);
      if (activities.length === target) {
        return fitsGeography(result, dayOptions) ? result : undefined;
      }
      const assigned = new Set(result.map((stop) => stop.venueId));
      const previous = activities.at(-1)!.venue;
      const ranked = dayActivities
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
            compareActivities(result, a, b) ||
            (da > 2 ? da - db : 0) ||
            compareDay(a, b) ||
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
    const availableActivities = dayActivities.filter(available);
    const previousDay = days.at(-1);
    let stops: ScheduledStop[] | undefined;
    let packedExhausted = false;
    if (pacing === 'Packed') {
      const packed = findPackedDay({
        day,
        target,
        primary: availableActivities,
        lunch: dayLunch.filter(available),
        dinner: dayDinner.filter(available),
        options: dayOptions,
        leavesFutureCapacity,
        compareVisits: compareDay,
        compareActivities,
      });
      stops = packed.stops;
      packedExhausted = packed.exhausted;
      if (!stops && allowRevisits && previousDay) {
        const repeated = repeatPackedDay(previousDay, day);
        const adjusted = datedDay ? attempt(repeated, dayOptions) : repeated;
        if (adjusted && fitsGeography(adjusted, dayOptions)) stops = adjusted;
      }
    }
    const estimate = dayOptions.estimateTravel ?? estimateWalkingTravel;
    const possiblePredecessors = [
      ...dayActivities,
      ...dayLunch,
      ...dayDinner,
    ].filter(available);
    const eligibleMeals = (venues: Venue[]) =>
      venues
        .filter(
          (venue) =>
            available(venue) &&
            possiblePredecessors.some(
              (previous) =>
                previous.id !== venue.id &&
                estimate(previous, venue).distanceMiles <= maxMealWalkingMiles,
            ),
        )
        .sort(compareDay);
    const lunches = stops ? [] : eligibleMeals(dayLunch);
    const dinners = dayLunch === dayDinner ? lunches : eligibleMeals(dayDinner);
    for (const candidate of stops
      ? []
      : availableActivities.sort(
          (a, b) => compareActivities([], a, b) || compareDay(a, b),
        )) {
      for (const lunch of lunches) {
        if (lunch.id === candidate.id) continue;
        for (const dinner of dinners) {
          if (dinner.id === candidate.id) continue;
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
        packedExhausted ? 'search-limit' : undefined,
      );
    stops.forEach((stop) => {
      visits.set(stop.venueId, (visits.get(stop.venueId) ?? 0) + 1);
      if (!stop.isMealSlot && context.preferInterestVariety) {
        const { category } = stop.venue;
        activityCounts.set(category, (activityCounts.get(category) ?? 0) + 1);
      }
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
  const revisitAttempts =
    context.allowRevisits !== false &&
    permitsVenueRevisits(pacing, durationDays)
      ? context.allowRevisits === 'only'
        ? [true]
        : [false, true]
      : [false];
  let lastFailure: SchedulingError | undefined;
  for (const allowRevisits of revisitAttempts) {
    for (const target of targets) {
      let selected: TripState | undefined;
      let mostDistinctVenues = 0;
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
          if (
            lastFailure?.reason !== 'search-limit' ||
            error.reason === 'search-limit'
          )
            lastFailure = error;
          continue;
        }
        if (!allowRevisits || pacing !== 'Packed') {
          selected = trip;
          break;
        }
        // Prefer shorter meal walks when both limits offer the same variety.
        const distinctVenues = new Set(
          trip.days.flatMap((day) => day.stops.map((stop) => stop.venueId)),
        ).size;
        if (distinctVenues > mostDistinctVenues) {
          mostDistinctVenues = distinctVenues;
          selected = trip;
        }
      }
      if (!selected) continue;
      if (target < PACE_ACTIVITY_TARGETS[pacing])
        context.onNotice?.(
          `${pacing} fallback: ${target} matching activities per day instead of ${PACE_ACTIVITY_TARGETS[pacing]} so the complete trip fits.`,
        );
      if (
        selected.days.some((day) =>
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
      return selected;
    }
  }
  throw lastFailure!;
}
