import type {
  DaySchedule,
  ScheduledStop,
  TimeBlock,
  Venue,
} from '../types/trip';
import { calculateDayMetrics } from './metrics';
import { validateGeography } from './geography';
import { SchedulingError } from './schedulingError';
import { estimateWalkingTravel, type TravelEstimator } from './travelTime';
import type { PlanningPolicy } from './planningPolicy';
import type { ManualVenueAvailability } from '../lib/venueFilters';

export { SchedulingError } from './schedulingError';

export type OpeningInterval = [number, number];
export const LUNCH_WINDOW: OpeningInterval = [720, 840];
export const DINNER_WINDOW: OpeningInterval = [1110, 1260];

export function fitsOpeningWindow(
  intervals: readonly OpeningInterval[],
  [earliest, latest]: OpeningInterval,
  dwell: number,
): boolean {
  return intervals.some(
    ([open, close]) =>
      Math.max(open, earliest) + dwell <= Math.min(close, latest),
  );
}
export interface ScheduleOptions {
  startMinutes?: number;
  endMinutes?: number;
  hoursByVenue?: Record<string, OpeningInterval[]>;
  estimateTravel?: TravelEstimator;
  policy?: PlanningPolicy;
  validationMode?: 'automatic' | 'manual';
  optionalMeals?: boolean;
  manualAvailability?: Record<string, ManualVenueAvailability>;
}
export function formatTime(totalMinutes: number) {
  const normalized = Math.max(0, Math.round(totalMinutes));
  const hour = Math.floor(normalized / 60) % 24;
  return `${hour % 12 || 12}:${(normalized % 60).toString().padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
}
export function parseTime(value: string): number {
  const match = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(value);
  if (!match || +match[1] < 1 || +match[1] > 12 || +match[2] > 59)
    throw new SchedulingError('Invalid saved stop time.');
  return (+match[1] % 12) * 60 + +match[2] + (match[3] === 'PM' ? 720 : 0);
}
export function timeBlockAt(minutes: number): TimeBlock {
  return minutes < 720 ? 'Morning' : minutes < 1080 ? 'Afternoon' : 'Evening';
}
export function venueIntervals(
  venue: Venue,
  options: ScheduleOptions,
): OpeningInterval[] {
  const manual =
    options.validationMode === 'manual'
      ? options.manualAvailability?.[venue.id]
      : undefined;
  const intervals: OpeningInterval[] = manual
    ? manual.status === 'closed'
      ? []
      : manual.intervals
    : (options.hoursByVenue?.[venue.id] ?? [
        [
          venue.openingHour * 60,
          (venue.closingHour < venue.openingHour
            ? venue.closingHour + 24
            : venue.closingHour) * 60,
        ],
      ]);
  // Include the previous day's overnight tail for early-morning custom boundaries.
  return [
    ...intervals.map(([start, end]): OpeningInterval => [
      start - 1440,
      end - 1440,
    ]),
    ...intervals,
  ].sort((a, b) => a[0] - b[0]);
}
export function scheduleOrderedStops(
  stops: ScheduledStop[],
  options: ScheduleOptions = {},
): ScheduledStop[] {
  const start = options.startMinutes ?? 540;
  const end = options.endMinutes ?? 1260;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > 1440 ||
    start >= end
  ) {
    throw new SchedulingError(
      'Daily hours must be within one day, with start before end.',
    );
  }
  const estimate = options.estimateTravel ?? estimateWalkingTravel;
  let next = start;
  let mealIndex = 0;
  const used = new Set<string>();
  return stops.map((stop, index) => {
    if (stop.venueId !== stop.venue.id)
      throw new SchedulingError(
        'Stop venue identity does not match its venue.',
      );
    if (used.has(stop.venueId))
      throw new SchedulingError('A venue cannot appear twice in one day.');
    used.add(stop.venueId);
    const travel = index
      ? estimate(stops[index - 1].venue, stop.venue)
      : undefined;
    if (
      travel &&
      (travel.mode !== 'walking' ||
        !Number.isFinite(travel.distanceMiles) ||
        travel.distanceMiles < 0 ||
        !Number.isInteger(travel.durationMinutes) ||
        travel.durationMinutes < 0)
    ) {
      throw new SchedulingError('Invalid travel estimate.');
    }
    const transition = travel ? travel.durationMinutes + 15 : 0;
    const dwell = stop.isMealSlot
      ? Math.max(60, stop.venue.dwellTimeMinutes)
      : stop.venue.dwellTimeMinutes;
    if (!Number.isInteger(dwell) || dwell <= 0)
      throw new SchedulingError(
        'Visit duration must be positive whole minutes.',
      );
    let earliest = next + transition;
    let latest = end;
    if (stop.isMealSlot) {
      if (stop.venue.category !== 'Food' || mealIndex > 1)
        throw new SchedulingError(
          options.validationMode === 'manual'
            ? `${stop.venue.name}: protected lunch and dinner replacements must be Food venues.`
            : 'Invalid meal anchors.',
        );
      const dinner = options.optionalMeals
        ? stop.id.endsWith('-dinner')
        : mealIndex === 1;
      mealIndex++;
      const window = dinner ? DINNER_WINDOW : LUNCH_WINDOW;
      earliest = Math.max(earliest, window[0]);
      latest = Math.min(latest, window[1]);
    }
    const intervals = venueIntervals(stop.venue, options);
    const interval = intervals.find(
      ([open, close]) =>
        Math.max(open, earliest) + dwell <= Math.min(close, latest),
    );
    if (!interval) {
      if (options.validationMode === 'manual') {
        const availability = options.manualAvailability?.[stop.venueId];
        if (availability?.status === 'closed')
          throw new SchedulingError(
            `${stop.venue.name}: ${availability.message}`,
          );
        throw new SchedulingError(
          `${stop.venue.name} needs ${dwell} uninterrupted minutes after ${formatTime(earliest)} and before ${formatTime(latest)}${stop.isMealSlot ? ' within its protected meal window' : ''}. ${availability?.status === 'provisional' ? 'Provisional planning bounds' : 'Known access windows'}: ${
            intervals
              .filter(([, close]) => close > 0)
              .map(
                ([open, close]) =>
                  `${formatTime(Math.max(0, open))}–${formatTime(close)}`,
              )
              .join(', ') || 'none'
          }. Travel buffers and the daily boundary must also fit.`,
        );
      }
      throw new SchedulingError(
        `${stop.venue.name} cannot fit within opening hours and the daily schedule.`,
      );
    }
    const arrival = Math.max(earliest, interval[0]);
    next = arrival + dwell;
    return {
      ...stop,
      venue: { ...stop.venue, dwellTimeMinutes: dwell },
      arrivalTime: formatTime(arrival),
      departureTime: formatTime(next),
      timeBlock: timeBlockAt(arrival),
      transitBufferMinutes: transition,
      travelFromPrevious: travel,
    };
  });
}
/** Validate persisted times without rewriting a saved itinerary. */
export function validateSavedDay(
  stops: ScheduledStop[],
  options: ScheduleOptions = {},
): boolean {
  if (!stops.length) return true;
  try {
    const meals = stops.filter((stop) => stop.isMealSlot);
    if (options.optionalMeals) {
      const roles = meals.map((stop) => stop.id.match(/-(lunch|dinner)$/)?.[1]);
      if (roles.includes(undefined) || new Set(roles).size !== meals.length)
        return false;
    } else if (meals.length !== 2) {
      return false;
    }
    const calculated = scheduleOrderedStops(stops, options);
    let previousDeparture = options.startMinutes ?? 540;
    let meal = 0;
    return stops.every((stop, index) => {
      const arrival = parseTime(stop.arrivalTime);
      const displayedDeparture = parseTime(stop.departureTime);
      const departure =
        displayedDeparture === 0 && arrival > 0 ? 1440 : displayedDeparture;
      const dinner =
        stop.isMealSlot &&
        (options.optionalMeals ? stop.id.endsWith('-dinner') : meal++ === 1);
      const valid =
        arrival >= previousDeparture + calculated[index].transitBufferMinutes &&
        stop.transitBufferMinutes === calculated[index].transitBufferMinutes &&
        (index === 0
          ? stop.travelFromPrevious === undefined
          : stop.travelFromPrevious?.mode === 'walking' &&
            stop.travelFromPrevious.durationMinutes ===
              calculated[index].travelFromPrevious?.durationMinutes &&
            Math.abs(
              stop.travelFromPrevious.distanceMiles -
                calculated[index].travelFromPrevious!.distanceMiles,
            ) < 1e-9) &&
        departure - arrival === calculated[index].venue.dwellTimeMinutes &&
        departure <= (options.endMinutes ?? 1260) &&
        stop.timeBlock === timeBlockAt(arrival) &&
        venueIntervals(stop.venue, options).some(
          ([open, close]) => arrival >= open && departure <= close,
        ) &&
        (!stop.isMealSlot ||
          (dinner
            ? arrival >= 1110 && departure <= 1260
            : arrival >= 720 && departure <= 840));
      previousDeparture = departure;
      return valid;
    });
  } catch {
    return false;
  }
}

export function validateSavedSchedule(
  day: DaySchedule,
  options: ScheduleOptions = {},
): boolean {
  try {
    if (options.validationMode !== 'manual')
      validateGeography(day.stops, options.policy);
  } catch {
    return false;
  }
  if (
    !validateSavedDay(day.stops, options) ||
    day.stops.some((stop) => stop.dayNumber !== day.dayNumber)
  )
    return false;
  const metrics = calculateDayMetrics(day.stops);
  return (
    day.totalWalkingMiles === metrics.totalWalkingMiles &&
    day.totalDwellHours === metrics.totalDwellHours
  );
}
