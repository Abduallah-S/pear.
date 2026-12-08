import { readFile } from 'node:fs/promises';
import { validateCatalog } from '../../src/data/nycVenues';
import { calculateDistanceMiles } from '../../src/engine/haversine';
import { calculateDayMetrics } from '../../src/engine/metrics';
import { ACTIVE_PLANNING_POLICY } from '../../src/engine/planningPolicy';
import {
  SchedulingError,
  scheduleOrderedStops,
  validateSavedSchedule,
} from '../../src/engine/scheduleConstraints';
import {
  generateTrip,
  type GenerationContext,
} from '../../src/engine/scheduler';
import type { ScheduledStop, TripState } from '../../src/types/trip';

const sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);
const round = (value: number) => Number(value.toFixed(3));

function travel(stops: ScheduledStop[]) {
  const legs = stops.map((stop) => stop.travelFromPrevious);
  const miles = legs.map((leg) => leg?.distanceMiles ?? 0);
  return {
    miles: sum(miles),
    minutes: sum(legs.map((leg) => leg?.durationMinutes ?? 0)),
    longest: Math.max(0, ...miles),
    haversine: sum(
      stops
        .slice(1)
        .map((stop, index) =>
          calculateDistanceMiles(stops[index].venue, stop.venue),
        ),
    ),
  };
}

function shortestOpenPath(
  stops: ScheduledStop[],
  previous?: ScheduledStop,
): number {
  if (!stops.length) return 0;
  return Math.min(
    ...stops.map(
      (stop, index) =>
        (previous ? calculateDistanceMiles(previous.venue, stop.venue) : 0) +
        shortestOpenPath(
          stops.filter((_, candidate) => candidate !== index),
          stop,
        ),
    ),
  );
}

function dayOptions(context: GenerationContext, day: number) {
  return {
    ...context,
    hoursByVenue: context.hoursByDay?.[day] ?? context.hoursByVenue,
  };
}

function trial(trip: TripState, context: GenerationContext): TripState {
  return {
    ...trip,
    days: trip.days.map((day) => {
      const travelBefore = travel(day.stops);
      const options = dayOptions(context, day.dayNumber);
      const activities = day.stops.flatMap((stop, index) =>
        stop.isMealSlot ? [] : [index],
      );
      let best = day.stops;
      let bestMiles = travelBefore.miles;
      for (const [offset, first] of activities.entries()) {
        for (const second of activities.slice(offset + 1)) {
          const ordered = [...day.stops];
          [ordered[first], ordered[second]] = [ordered[second], ordered[first]];
          try {
            const stops = scheduleOrderedStops(ordered, options);
            const candidate = travel(stops);
            if (
              candidate.miles < bestMiles &&
              candidate.minutes <= travelBefore.minutes &&
              candidate.longest <= travelBefore.longest &&
              candidate.haversine <= travelBefore.haversine &&
              validateSavedSchedule(
                { ...day, stops, ...calculateDayMetrics(stops) },
                options,
              )
            ) {
              best = stops;
              bestMiles = candidate.miles;
            }
          } catch (error) {
            if (!(error instanceof SchedulingError)) throw error;
          }
        }
      }
      return { ...day, stops: best, ...calculateDayMetrics(best) };
    }),
  };
}

function summarize(trip: TripState, context: GenerationContext) {
  const visited = new Set<string>();
  let repeats = 0;
  const days = trip.days.map((day) => {
    const stats = travel(day.stops);
    for (const stop of day.stops) {
      if (visited.has(stop.venueId)) repeats++;
      visited.add(stop.venueId);
    }
    return {
      miles: round(stats.miles),
      minutes: stats.minutes,
      longest: round(stats.longest),
      backtracking: round(stats.haversine - shortestOpenPath(day.stops)),
      activities: day.stops
        .filter(({ isMealSlot }) => !isMealSlot)
        .map(({ venue }) => venue.category),
      meals: day.stops.filter(({ isMealSlot }) => isMealSlot).length,
      valid: validateSavedSchedule(day, dayOptions(context, day.dayNumber)),
    };
  });
  return { days, repeats };
}

function measure(
  name: string,
  build: () => TripState,
  context: GenerationContext,
) {
  const baseline = build();
  const tested = trial(baseline, context);
  const baselineMs: number[] = [];
  const trialMs: number[] = [];
  for (let sample = 0; sample < 16; sample++) {
    const start = performance.now();
    const trip = build();
    const found = performance.now();
    trial(trip, context);
    baselineMs.push(found - start);
    trialMs.push(performance.now() - found);
  }
  const median = (sample: number[]) =>
    round(sample.sort((a, b) => a - b)[sample.length / 2]);
  return {
    name,
    baseline: summarize(baseline, context),
    trial: summarize(tested, context),
    medianScheduleMs: median(baselineMs),
    medianAddedMs: median(trialMs),
  };
}

export async function replayOrderQuality(
  paris: Parameters<typeof generateTrip>[0],
  interests: TripState['selectedCategories'],
  parisContext: GenerationContext,
) {
  const read = async (filename: string) =>
    JSON.parse(await readFile(filename, 'utf8')) as unknown;
  const catalog = validateCatalog(
    await read('public/data/nyc_venues.json'),
    await read('public/data/nyc_venue_details.json'),
  );
  const nyc = {
    hoursByVenue: catalog.planningHoursByVenue,
    policy: ACTIVE_PLANNING_POLICY,
  };
  const packed = { ...parisContext, allowRevisits: 'only' as const };
  return [
    measure(
      'NYC Relaxed',
      () => generateTrip(catalog.venues, 1, 'Relaxed', ['Food'], nyc),
      nyc,
    ),
    measure(
      'Paris Moderate',
      () => generateTrip(paris, 1, 'Moderate', interests, parisContext),
      parisContext,
    ),
    measure(
      'Paris 7-day Packed',
      () => generateTrip(paris, 7, 'Packed', interests, packed),
      packed,
    ),
  ];
}
