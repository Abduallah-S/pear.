import { describe, expect, it } from 'vitest';
import { generateTrip } from '../../src/engine/scheduler';
import {
  SchedulingError,
  parseTime,
  validateSavedDay,
} from '../../src/engine/scheduleConstraints';
import { calculateDistanceMiles } from '../../src/engine/haversine';
import { calculateDayMetrics } from '../../src/engine/metrics';
import { recalculateEditedDay } from '../../src/engine/recalculate';
import { firstVenue, thirdVenue } from './fixtures';
import type { TripDuration, Venue } from '../../src/types/trip';

const activity = (id: string, lat = 40.7484): Venue => ({
  ...firstVenue,
  id,
  lat,
  dwellTimeMinutes: 45,
});
const food = (id: string): Venue => ({
  ...thirdVenue,
  id,
  lat: 40.7484,
  lng: firstVenue.lng,
  openingHour: 0,
  closingHour: 24,
});
const meals = Array.from({ length: 8 }, (_, index) => food(`meal-${index}`));
const catalog = [
  ...Array.from({ length: 12 }, (_, index) =>
    activity(`a-${index.toString().padStart(2, '0')}`),
  ),
  ...meals,
];
describe('trip scheduler', () => {
  it('uses the same replaceable travel estimator and precise metric totals for generation and editing', () => {
    const options = {
      estimateTravel: () => ({
        mode: 'walking' as const,
        durationMinutes: 12,
        distanceMiles: 0.333,
      }),
    };
    const trip = generateTrip(catalog, 1, 'Packed', ['History'], options);
    const day = trip.days[0];
    const [first, second, ...rest] = day.stops;
    const edited = recalculateEditedDay(
      trip,
      1,
      [second, first, ...rest],
      options,
    );
    for (const result of [day, edited]) {
      expect(result.totalWalkingMiles).toBe(1.7);
      expect(result.totalDwellHours).toBe(5);
      expect(calculateDayMetrics(result.stops)).toMatchObject({
        totalWalkingMiles: 1.7,
        totalDwellHours: 5,
        travelMinutes: 60,
        bufferMinutes: 75,
        transitionMinutes: 135,
      });
      expect(
        result.stops.slice(1).every((stop) => stop.transitBufferMinutes === 27),
      ).toBe(true);
    }
  });
  it.each(['Relaxed', 'Moderate', 'Packed'] as const)(
    'preserves %s primary target plus meals across three days',
    (pacing) => {
      const trip = generateTrip(catalog, 3, pacing, ['History']);
      const target = { Relaxed: 2, Moderate: 3, Packed: 4 }[pacing];
      expect(trip.days).toHaveLength(3);
      expect(trip.days.every((day) => day.stops.length === target + 2)).toBe(
        true,
      );
      const stops = trip.days.flatMap((day) => day.stops);
      expect(new Set(stops.map((stop) => stop.venueId)).size).toBe(
        stops.length,
      );
      trip.days.forEach((day) => {
        expect(validateSavedDay(day.stops)).toBe(true);
        expect(
          day.stops
            .filter((stop) => !stop.isMealSlot)
            .every((stop) => stop.venue.category === 'History'),
        ).toBe(true);
      });
    },
  );
  it('keeps venues unique on a longer trip when the catalog can fill it', () => {
    const trip = generateTrip(catalog, 4, 'Moderate', ['History']);
    const stops = trip.days.flatMap((day) => day.stops);

    expect(trip.days).toHaveLength(4);
    expect(stops).toHaveLength(20);
    expect(new Set(stops.map((stop) => stop.venueId)).size).toBe(stops.length);
  });

  it('can revisit venues on separate days while favoring fresh activities', () => {
    const limited = [
      ...['a', 'b', 'c', 'd'].map((id) => activity(id)),
      ...meals.slice(0, 2),
    ];
    const trip = generateTrip(limited, 7, 'Relaxed', ['History']);

    expect(trip.days).toHaveLength(7);
    expect(
      new Set(
        trip.days
          .slice(0, 2)
          .flatMap((day) => day.stops.map((stop) => stop.venueId)),
      ).size,
    ).toBe(6);
    for (const day of trip.days) {
      expect(day.stops).toHaveLength(4);
      expect(new Set(day.stops.map((stop) => stop.venueId)).size).toBe(4);
      expect(validateSavedDay(day.stops)).toBe(true);
    }
    expect(
      generateTrip([...limited].reverse(), 7, 'Relaxed', ['History']),
    ).toEqual(trip);
  });

  it('rejects a trip above the seven-day limit', () => {
    expect(() =>
      generateTrip(catalog, 8 as TripDuration, 'Relaxed', ['History']),
    ).toThrow('Choose valid trip preferences');
  });

  it('is repeatable, input-order independent, and does not mutate its catalog', () => {
    const snapshot = JSON.stringify(catalog);
    const context = { tripId: 'fixed', timestamp: '2026-11-03T12:00:00.000Z' };
    expect(generateTrip(catalog, 2, 'Moderate', ['History'], context)).toEqual(
      generateTrip([...catalog].reverse(), 2, 'Moderate', ['History'], context),
    );
    expect(JSON.stringify(catalog)).toBe(snapshot);
  });
  it('prefers a nearby candidate to a more distant candidate', () => {
    const venues = [
      activity('a-anchor'),
      activity('b-far', 40.81),
      activity('z-near', 40.75),
      ...meals,
    ];
    const trip = generateTrip(venues, 1, 'Relaxed', ['History']);
    expect(
      trip.days[0].stops
        .filter((stop) => !stop.isMealSlot)
        .map((stop) => stop.venueId)
        .sort(),
    ).toEqual(['a-anchor', 'z-near']);
    expect(calculateDistanceMiles(venues[0], venues[1])).toBeGreaterThan(2);
  });
  it('uses deterministic outside-anchor fallback only across blocks', () => {
    const late = {
      ...activity('b-far', 40.79),
      openingHour: 18,
      closingHour: 21,
    };
    const nearbyDinner = { ...food('z-dinner'), lat: 40.79 };
    const trip = generateTrip(
      [activity('a-anchor'), late, ...meals, nearbyDinner],
      1,
      'Relaxed',
      ['History'],
    );
    expect(trip.days[0].stops.some((stop) => stop.venueId === 'b-far')).toBe(
      true,
    );
    expect(trip.days[0].stops.map((stop) => stop.venueId)).toEqual([
      'a-anchor',
      'meal-0',
      'b-far',
      'z-dinner',
    ]);
    expect(trip.days[0].stops[2].timeBlock).toBe('Evening');
    expect(trip).toEqual(
      generateTrip(
        [nearbyDinner, ...meals, late, activity('a-anchor')],
        1,
        'Relaxed',
        ['History'],
      ),
    );
  });
  it('fails instead of silently reducing the requested pacing target', () => {
    expect(() =>
      generateTrip([activity('a'), ...meals], 1, 'Packed', ['History']),
    ).toThrow('no compliant Packed plan');
  });
  it('fails explicitly for no matches, missing meals, and compressed hours', () => {
    expect(() => generateTrip(catalog, 1, 'Relaxed', [])).toThrow(
      SchedulingError,
    );
    expect(() => generateTrip(catalog, 1, 'Relaxed', ['Art'])).toThrow(
      SchedulingError,
    );
    expect(() =>
      generateTrip([activity('a')], 1, 'Relaxed', ['History']),
    ).toThrow(SchedulingError);
    expect(() =>
      generateTrip(catalog, 1, 'Relaxed', ['History'], { endMinutes: 1080 }),
    ).toThrow(SchedulingError);
  });
  it('reserves food for subsequent days even when Food is selected', () => {
    const trip = generateTrip(catalog, 3, 'Packed', ['History', 'Food']);
    expect(
      trip.days.every(
        (day) => day.stops.filter((stop) => stop.isMealSlot).length === 2,
      ),
    ).toBe(true);
  });
  it('rejects duplicate catalog IDs and never returns an empty requested day', () => {
    expect(() =>
      generateTrip([catalog[0], ...catalog], 1, 'Relaxed', ['History']),
    ).toThrow(SchedulingError);
    expect(() =>
      generateTrip([activity('a'), ...meals], 2, 'Relaxed', ['History']),
    ).toThrow(SchedulingError);
  });
  it('skips closed venues and calculates meal times from actual availability', () => {
    const trip = generateTrip(catalog, 1, 'Moderate', ['History'], {
      hoursByVenue: { 'a-00': [] },
    });
    expect(trip.days[0].stops.some((stop) => stop.venueId === 'a-00')).toBe(
      false,
    );
    const [lunch, dinner] = trip.days[0].stops.filter(
      (stop) => stop.isMealSlot,
    );
    expect(parseTime(lunch.arrivalTime)).toBeGreaterThanOrEqual(720);
    expect(parseTime(lunch.departureTime)).toBeLessThanOrEqual(840);
    expect(parseTime(dinner.arrivalTime)).toBeGreaterThanOrEqual(1110);
    expect(parseTime(dinner.departureTime)).toBeLessThanOrEqual(1260);
  });
  it('rejects meals outside the walking estimate limit even when straight-line distance is below 0.5', () => {
    // 0.006 degrees latitude is about 0.415 straight-line miles, but the
    // default 1.25 street factor estimates about 0.518 walking miles.
    const distantMeals = meals.map((venue) => ({ ...venue, lat: 40.7544 }));
    expect(() =>
      generateTrip(
        [activity('a'), activity('b'), ...distantMeals],
        1,
        'Relaxed',
        ['History'],
      ),
    ).toThrow('0.5 estimated walking miles');
  });
  it('independently checks opening hours, meal windows, dwell, and travel gaps', () => {
    const trip = generateTrip(catalog, 1, 'Packed', ['History']);
    // Independent parser, rather than the engine parser/validator.
    const minutes = (value: string) => {
      const [clock, period] = value.split(' ');
      const [hour, minute] = clock.split(':').map(Number);
      return (hour % 12) * 60 + minute + (period === 'PM' ? 720 : 0);
    };
    let previousDeparture = 540;
    let mealIndex = 0;
    for (const [index, stop] of trip.days[0].stops.entries()) {
      const arrival = minutes(stop.arrivalTime);
      const departure = minutes(stop.departureTime);
      expect(arrival).toBeGreaterThanOrEqual(stop.venue.openingHour * 60);
      expect(departure).toBeLessThanOrEqual(stop.venue.closingHour * 60);
      expect(departure - arrival).toBe(stop.venue.dwellTimeMinutes);
      expect(arrival).toBeGreaterThanOrEqual(
        previousDeparture + (index ? 16 : 0),
      );
      if (stop.isMealSlot) {
        expect(index).toBeGreaterThan(0);
        expect(departure - arrival).toBeGreaterThanOrEqual(60);
        expect(arrival).toBeGreaterThanOrEqual(mealIndex === 0 ? 720 : 1110);
        expect(departure).toBeLessThanOrEqual(mealIndex++ === 0 ? 840 : 1260);
        // Every fixture is colocated, so the independently known distance is 0.
        expect(stop.travelFromPrevious?.distanceMiles).toBe(0);
      }
      previousDeparture = departure;
    }
    expect(mealIndex).toBe(2);
  });
  it('reports a deterministic search limit without returning a partial plan', () => {
    const unreachableMeals = meals.map((venue) => ({ ...venue, lat: 40.77 }));
    const run = () =>
      generateTrip(
        [...catalog.filter((v) => v.category !== 'Food'), ...unreachableMeals],
        1,
        'Packed',
        ['History'],
      );
    expect(run).toThrow('deterministic search limit');
    expect(run).toThrow('deterministic search limit');
  });
  it('honors restricted restaurant service intervals and fails on a one-minute meal shortfall', () => {
    const hoursByVenue = Object.fromEntries(
      meals.map((venue) => [venue.id, [] as [number, number][]]),
    );
    hoursByVenue['meal-0'] = [[780, 840]];
    hoursByVenue['meal-1'] = [[1200, 1260]];
    const run = () =>
      generateTrip(catalog, 1, 'Relaxed', ['History'], { hoursByVenue });
    const result = run().days[0].stops.filter((stop) => stop.isMealSlot);
    expect(
      result.map((stop) => [stop.arrivalTime, stop.departureTime]),
    ).toEqual([
      ['1:00 PM', '2:00 PM'],
      ['8:00 PM', '9:00 PM'],
    ]);
    hoursByVenue['meal-0'] = [[781, 840]];
    expect(run).toThrow(SchedulingError);
  });
});
