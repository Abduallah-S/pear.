import { describe, expect, it } from 'vitest';
import type { TripState, Venue } from '../../src/types/trip';
import {
  recalculateEditedDay,
  retainTransportation,
  transportLegKey,
} from '../../src/engine/recalculate';
import { calculateDayMetrics } from '../../src/engine/metrics';
import {
  scheduleOrderedStops,
  validateSavedSchedule,
  type ScheduleOptions,
} from '../../src/engine/scheduleConstraints';
import { createStop, firstVenue } from './fixtures';

const venue = (id: string, category: Venue['category'] = 'History'): Venue => ({
  ...firstVenue,
  id,
  category,
  openingHour: 0,
  closingHour: 24,
});
const estimateTravel = (from: Venue, to: Venue) => ({
  mode: 'walking' as const,
  durationMinutes:
    from.id === 'replacement' || to.id === 'replacement' ? 20 : 10,
  distanceMiles:
    from.id === 'replacement' || to.id === 'replacement' ? 0.4 : 0.2,
});
const options: ScheduleOptions = { estimateTravel };

function makeTrip(context = options): TripState {
  const stops = scheduleOrderedStops(
    [
      createStop(venue('a')),
      createStop(venue('b')),
      {
        ...createStop(venue('lunch', 'Food'), 1, 'day-1-lunch'),
        isMealSlot: true,
      },
      createStop(venue('c')),
      {
        ...createStop(venue('dinner', 'Food'), 1, 'day-1-dinner'),
        isMealSlot: true,
      },
    ],
    context,
  );
  const metrics = calculateDayMetrics(stops);
  return {
    id: 'saved',
    city: 'New York City',
    durationDays: 1,
    pacing: 'Moderate',
    selectedCategories: ['History'],
    createdAt: 'fixed',
    lastUpdated: 'fixed',
    days: [
      {
        dayNumber: 1,
        stops,
        totalWalkingMiles: metrics.totalWalkingMiles,
        totalDwellHours: metrics.totalDwellHours,
      },
    ],
  };
}

describe('atomic manual edits', () => {
  it('moves lunch to the requested adjacent position and keeps it there after another edit', () => {
    const context = { ...options, validationMode: 'manual' as const };
    const trip = makeTrip(context);
    const [a, b, lunch, c, dinner] = trip.days[0].stops;
    const day = recalculateEditedDay(
      trip,
      1,
      [a, lunch, b, c, dinner],
      context,
      'exact',
    );
    expect(day.stops.map((stop) => stop.id)).toEqual([
      a.id,
      lunch.id,
      b.id,
      c.id,
      dinner.id,
    ]);
    expect(day.stops[1].arrivalTime).toBe('12:00 PM');
    expect(day.stops[1].departureTime).toBe('1:00 PM');
    const surviving = transportLegKey(c.venue, dinner.venue, 1);
    const replaced = transportLegKey(b.venue, lunch.venue, 1);
    expect(
      retainTransportation([day], {
        [surviving]: { mode: 'bus', minutes: 8 },
        [replaced]: { mode: 'bike' },
      }),
    ).toEqual({ [surviving]: { mode: 'bus', minutes: 8 } });
    const reloaded: TripState = structuredClone({ ...trip, days: [day] });
    const edited = recalculateEditedDay(
      reloaded,
      1,
      day.stops.filter((stop) => stop.id !== c.id),
      context,
      'prefer',
    );
    expect(edited.stops.map((stop) => stop.id)).toEqual([
      a.id,
      lunch.id,
      b.id,
      dinner.id,
    ]);
    expect(() =>
      recalculateEditedDay(trip, 1, [a, b, c, lunch, dinner], context, 'exact'),
    ).toThrow('protected meal window');
  });

  it('rejects reordered daytime legs at the geographic limit', () => {
    const context = {
      estimateTravel: (from: Venue, to: Venue) => ({
        ...estimateTravel(from, to),
        distanceMiles: to.id === 'a' ? 1.25 : 0.2,
      }),
    };
    const trip = makeTrip(context);
    const [a, b, ...rest] = trip.days[0].stops;
    const snapshot = structuredClone(trip);
    expect(() =>
      recalculateEditedDay(trip, 1, [b, a, ...rest], context),
    ).toThrow('geographic');
    expect(trip).toEqual(snapshot);
  });
  it.each(['Move Up', 'Move Down'])(
    '%s recomputes downstream times and totals while retaining meals',
    () => {
      const trip = makeTrip();
      const [a, b, lunch, c, dinner] = trip.days[0].stops;
      const snapshot = structuredClone(trip);
      const day = recalculateEditedDay(
        trip,
        1,
        [b, a, lunch, c, dinner],
        options,
      );
      expect(
        day.stops.filter((s) => !s.isMealSlot).map((s) => s.venueId),
      ).toEqual(['b', 'a', 'c']);
      expect(day.stops[0].arrivalTime).toBe('9:00 AM');
      expect(day.stops[1].arrivalTime).toBe('10:25 AM');
      expect(day.stops[0].travelFromPrevious).toBeUndefined();
      expect(validateSavedSchedule(day, options)).toBe(true);
      expect(calculateDayMetrics(day.stops)).toMatchObject({
        travelMinutes: 40,
        bufferMinutes: 60,
      });
      expect(trip).toEqual(snapshot);
    },
  );

  it('removal recalculates the new leg and metrics without removing protected meals', () => {
    const trip = makeTrip();
    const day = recalculateEditedDay(
      trip,
      1,
      trip.days[0].stops.filter((s) => s.venueId !== 'b'),
      options,
    );
    expect(day.stops).toHaveLength(4);
    expect(day.totalWalkingMiles).toBe(0.6);
    expect(day.totalDwellHours).toBe(4);
    expect(calculateDayMetrics(day.stops).travelMinutes).toBe(30);
    expect(validateSavedSchedule(day, options)).toBe(true);
  });

  it.each([false, true])(
    'swaps an activity or meal (meal=%s), retaining stop identity and recalculating travel and dwell',
    (meal) => {
      const trip = makeTrip();
      const replacement = {
        ...venue('replacement', meal ? 'Food' : 'History'),
        dwellTimeMinutes: meal ? 45 : 90,
      };
      const index = meal ? 2 : 1;
      const next = trip.days[0].stops.map((s, i) =>
        i === index ? { ...s, venueId: replacement.id, venue: replacement } : s,
      );
      const day = recalculateEditedDay(trip, 1, next, options);
      const stop = day.stops.find((s) => s.venueId === 'replacement')!;
      expect(stop.id).toBe(next[index].id);
      expect(stop.venue.id).toBe(stop.venueId);
      expect(stop.isMealSlot).toBe(next[index].isMealSlot);
      expect(stop.venue.dwellTimeMinutes).toBe(meal ? 60 : 90);
      expect(day.totalWalkingMiles).toBe(1.2);
      expect(day.totalDwellHours).toBe(meal ? 5 : 5.5);
      expect(calculateDayMetrics(day.stops)).toMatchObject({
        travelMinutes: 60,
        bufferMinutes: 60,
      });
      expect(validateSavedSchedule(day, options)).toBe(true);
    },
  );

  it.each(['Move Up', 'Move Down'])(
    'rejects %s outside opening hours and leaves the original trip intact',
    () => {
      const context = {
        ...options,
        hoursByVenue: { a: [[540, 600]] as [number, number][] },
      };
      const trip = makeTrip(context);
      const [a, b, ...rest] = trip.days[0].stops;
      const snapshot = structuredClone(trip);
      expect(() =>
        recalculateEditedDay(trip, 1, [b, a, ...rest], context),
      ).toThrow();
      expect(trip).toEqual(snapshot);
    },
  );

  it('rejects removal of a necessary meal predecessor without partially changing the day', () => {
    const context = {
      estimateTravel: (from: Venue, to: Venue) => ({
        ...estimateTravel(from, to),
        distanceMiles: from.id !== 'b' && to.id === 'lunch' ? 0.6 : 0.2,
      }),
    };
    const trip = makeTrip(context);
    const snapshot = structuredClone(trip);
    expect(() =>
      recalculateEditedDay(
        trip,
        1,
        trip.days[0].stops.filter((s) => s.venueId !== 'b'),
        context,
      ),
    ).toThrow();
    expect(trip).toEqual(snapshot);
  });

  it.each(['geography', 'opening hours', 'dwell', 'identity'])(
    'rejects an invalid swap (%s) without mutating source state',
    (failure) => {
      const trip = makeTrip();
      const replacement = {
        ...venue('replacement'),
        ...(failure === 'geography' ? { lat: 41 } : {}),
        ...(failure === 'opening hours' ? { openingHour: 23 } : {}),
        ...(failure === 'dwell' ? { dwellTimeMinutes: 700 } : {}),
      };
      const next = trip.days[0].stops.map((s, i) =>
        i === 1
          ? {
              ...s,
              venueId: failure === 'identity' ? s.venueId : replacement.id,
              venue: replacement,
            }
          : s,
      );
      const snapshot = structuredClone(trip);
      const proposal = structuredClone(next);
      expect(() => recalculateEditedDay(trip, 1, next, options)).toThrow();
      expect(trip).toEqual(snapshot);
      expect(next).toEqual(proposal);
    },
  );

  it('rejects protected meal removal and duplicate venues across days', () => {
    const trip = makeTrip();
    expect(() =>
      recalculateEditedDay(
        trip,
        1,
        trip.days[0].stops.filter((s) => !s.isMealSlot),
        options,
      ),
    ).toThrow('protected');
    const other = createStop(venue('replacement'), 2);
    trip.days.push({
      dayNumber: 2,
      stops: [other],
      totalWalkingMiles: 0,
      totalDwellHours: 1,
    });
    const next = trip.days[0].stops.map((s, i) =>
      i === 1 ? { ...s, venueId: other.venueId, venue: other.venue } : s,
    );
    expect(() => recalculateEditedDay(trip, 1, next, options)).toThrow(
      'one trip',
    );
  });

  it('flags saved schedules with invalid geography without rewriting their times', () => {
    const context = {
      estimateTravel: () => ({
        mode: 'walking' as const,
        durationMinutes: 10,
        distanceMiles: 0.6,
      }),
    };
    const trip = makeTrip(context);
    const snapshot = structuredClone(trip);
    expect(validateSavedSchedule(trip.days[0], context)).toBe(false);
    expect(() =>
      recalculateEditedDay(trip, 1, trip.days[0].stops, context),
    ).toThrow('Regenerate');
    expect(trip).toEqual(snapshot);
  });
});
