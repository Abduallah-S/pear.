import type {
  DaySchedule,
  ScheduledStop,
  TravelEstimate,
  TripState,
  Venue,
} from '../types/trip';
import { calculateDayMetrics } from './metrics';
import { validateGeography } from './geography';
import { mealWalkingAttempts, STRICT_PLANNING_POLICY } from './planningPolicy';
import { estimateWalkingTravel } from './travelTime';
import { permitsVenueRevisits } from './scheduler';
import {
  parseTime,
  scheduleOrderedStops,
  SchedulingError,
  validateSavedSchedule,
  venueIntervals,
  type OpeningInterval,
  type ScheduleOptions,
} from './scheduleConstraints';
export { formatTime } from './scheduleConstraints';

const transportProfiles = {
  walk: null,
  subway: { milesPerHour: 18, extraMinutes: 10 },
  bus: { milesPerHour: 8, extraMinutes: 6 },
  bike: { milesPerHour: 10, extraMinutes: 3 },
  drive: { milesPerHour: 12, extraMinutes: 5 },
};

export interface TransportChoice {
  mode: keyof typeof transportProfiles;
  minutes?: number;
}

type Transportation = Record<string, TransportChoice>;

export type TripWithTransportation<Trip = TripState> = Trip & {
  transportation?: Transportation;
};

type TripEditContext = Pick<TripState, 'days' | 'pacing' | 'durationDays'>;

export function venueDuplicateScope(
  trip: Pick<TripEditContext, 'pacing' | 'durationDays'>,
  options: Pick<ScheduleOptions, 'optionalMeals'>,
): 'day' | 'trip' {
  return !options.optionalMeals &&
    permitsVenueRevisits(trip.pacing, trip.durationDays)
    ? 'day'
    : 'trip';
}

export function transportLegKey(
  from: Venue,
  to: Venue,
  dayNumber?: number,
): string {
  return JSON.stringify(
    dayNumber === undefined ? [from.id, to.id] : [dayNumber, from.id, to.id],
  );
}

function validTransportChoice(
  choice?: TransportChoice,
): TransportChoice | undefined {
  if (
    !choice ||
    !Object.hasOwn(transportProfiles, choice.mode) ||
    (choice.minutes !== undefined &&
      (!Number.isInteger(choice.minutes) ||
        choice.minutes < 0 ||
        choice.minutes > 1440))
  )
    return undefined;
  return choice;
}

export function transportChoiceFor(
  transportation: Transportation | undefined,
  from: Venue,
  to: Venue,
  dayNumber?: number,
): TransportChoice | undefined {
  const choice = validTransportChoice(
    transportation?.[transportLegKey(from, to, dayNumber)],
  );
  if (choice || dayNumber === undefined) return choice;
  // Saved trips from before calendar support used unscoped leg keys.
  return validTransportChoice(transportation?.[transportLegKey(from, to)]);
}

function estimateModeMinutes(
  walking: TravelEstimate,
  mode: TransportChoice['mode'],
): number {
  const profile = transportProfiles[mode];
  if (!profile) return walking.durationMinutes;
  return (
    profile.extraMinutes +
    Math.ceil((walking.distanceMiles / profile.milesPerHour) * 60)
  );
}

export function estimateTransportMinutes(
  from: Venue,
  to: Venue,
  mode: TransportChoice['mode'],
): number {
  return estimateModeMinutes(estimateWalkingTravel(from, to), mode);
}

export function transportScheduleOptions(
  options: ScheduleOptions,
  transportation: Transportation | undefined,
  dayNumber?: number,
): ScheduleOptions {
  if (!transportation) return options;
  const estimateTravel = options.estimateTravel ?? estimateWalkingTravel;
  return {
    ...options,
    estimateTravel(from, to) {
      const walking = estimateTravel(from, to);
      const choice = transportChoiceFor(transportation, from, to, dayNumber);
      if (!choice) return walking;
      // The shared estimate stores schedule minutes and walking distance.
      // The selected mode is stored with the itinerary's transport choices.
      return {
        ...walking,
        distanceMiles: choice.mode === 'walk' ? walking.distanceMiles : 0,
        durationMinutes:
          choice.minutes ?? estimateModeMinutes(walking, choice.mode),
      };
    },
  };
}

export function retainTransportation(
  days: DaySchedule[],
  transportation: Transportation | undefined,
): Transportation | undefined {
  if (!transportation) return undefined;
  const retained: Transportation = {};
  for (const day of days) {
    for (const [index, stop] of day.stops.slice(1).entries()) {
      const from = day.stops[index].venue;
      const keys = [
        transportLegKey(from, stop.venue),
        transportLegKey(from, stop.venue, day.dayNumber),
      ];
      for (const key of keys) {
        const choice = validTransportChoice(transportation[key]);
        if (choice) retained[key] = choice;
      }
    }
  }
  return Object.keys(retained).length ? retained : undefined;
}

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
  return withDayMetrics(day, stops);
}

export function recalculateTransportationDay(
  day: DaySchedule,
  transportation: Transportation | undefined,
  options: ScheduleOptions,
  firstChangedStopIndex = 0,
): DaySchedule {
  const hoursByVenue = { ...options.hoursByVenue };
  const manualAvailability = { ...options.manualAvailability };
  // Keep earlier visits at their saved times, including any available slack.
  for (const stop of day.stops.slice(0, firstChangedStopIndex)) {
    const arrival = parseTime(stop.arrivalTime);
    const departure = parseTime(stop.departureTime);
    if (
      !venueIntervals(stop.venue, options).some(
        ([open, close]) => arrival >= open && departure <= close,
      )
    )
      throw new SchedulingError(
        `${stop.venue.name} no longer fits at its saved time.`,
      );
    const intervals: OpeningInterval[] = [[arrival, departure]];
    hoursByVenue[stop.venueId] = intervals;
    const existing = manualAvailability[stop.venueId];
    if (existing) manualAvailability[stop.venueId] = { ...existing, intervals };
  }
  const stops = scheduleOrderedStops(
    day.stops,
    transportScheduleOptions(
      { ...options, hoursByVenue, manualAvailability },
      transportation,
      day.dayNumber,
    ),
  );
  return withDayMetrics(day, stops);
}

function withDayMetrics(day: DaySchedule, stops: ScheduledStop[]): DaySchedule {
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
  trip: TripEditContext,
  dayNumber: number,
  nextStops: ScheduledStop[],
  options: ScheduleOptions = {},
  order?: 'exact' | 'prefer',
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
  if (meals.some((meal, index) => nextMeals[index]?.id !== meal.id))
    throw new SchedulingError('Lunch must stay before dinner.');
  const duplicateScope = venueDuplicateScope(trip, options);
  const stopsToCheck =
    duplicateScope === 'day'
      ? nextStops
      : [
          ...trip.days
            .filter((candidate) => candidate !== day)
            .flatMap((day) => day.stops),
          ...nextStops,
        ];
  if (
    new Set(stopsToCheck.map((stop) => stop.venueId)).size !==
    stopsToCheck.length
  )
    throw new SchedulingError(
      `A venue cannot appear twice in one ${duplicateScope}.`,
    );
  if (order && options.validationMode === 'manual') {
    try {
      return withDayMetrics(day, scheduleOrderedStops(nextStops, options));
    } catch (error) {
      if (order === 'exact' || !(error instanceof SchedulingError)) throw error;
    }
  }
  return recalculateDaySchedule(
    { ...day, stops: nextStops },
    undefined,
    options,
  );
}
