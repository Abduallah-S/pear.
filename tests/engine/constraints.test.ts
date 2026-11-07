import { describe, expect, it } from 'vitest';
import {
  recalculateDaySchedule,
  recalculateStops,
} from '../../src/engine/recalculate';
import { calculateDayMetrics } from '../../src/engine/metrics';
import {
  formatTime,
  parseTime,
  scheduleOrderedStops,
  SchedulingError,
  timeBlockAt,
  validateSavedDay,
  validateSavedSchedule,
} from '../../src/engine/scheduleConstraints';
import { createStop, firstVenue, secondVenue, thirdVenue } from './fixtures';
const lunch = {
  ...createStop(
    {
      ...thirdVenue,
      id: 'lunch',
      lat: firstVenue.lat,
      lng: firstVenue.lng,
      dwellTimeMinutes: 45,
    },
    1,
    'day-1-lunch',
  ),
  isMealSlot: true,
};
const dinner = {
  ...createStop(
    { ...thirdVenue, id: 'dinner', lat: firstVenue.lat, lng: firstVenue.lng },
    1,
    'day-1-dinner',
  ),
  isMealSlot: true,
};
const fixedTravel = () => ({
  mode: 'walking' as const,
  durationMinutes: 10,
  distanceMiles: 0.333,
});
describe('time constraints', () => {
  it('validates a custom day ending exactly at midnight', () => {
    const night = createStop({
      ...firstVenue,
      id: 'night',
      openingHour: 22,
      closingHour: 2,
      dwellTimeMinutes: 120,
    });
    const options = { endMinutes: 1440, estimateTravel: fixedTravel };
    const stops = scheduleOrderedStops([lunch, dinner, night], options);
    expect(stops[2].departureTime).toBe('12:00 AM');
    expect(validateSavedDay(stops, options)).toBe(true);
  });
  it('honors custom context hours and the legacy numeric-start override', () => {
    expect(
      recalculateStops([createStop(firstVenue)], undefined, {
        startMinutes: 600,
      })[0].arrivalTime,
    ).toBe('10:00 AM');
    expect(
      recalculateStops([createStop(firstVenue)], 660, { startMinutes: 600 })[0]
        .arrivalTime,
    ).toBe('11:00 AM');
  });
  it('flags stale saved totals and travel metadata', () => {
    const day = recalculateDaySchedule({
      dayNumber: 1,
      stops: [createStop(firstVenue), lunch, dinner],
      totalWalkingMiles: 0,
      totalDwellHours: 0,
    });
    expect(validateSavedSchedule(day)).toBe(true);
    expect(validateSavedSchedule({ ...day, totalDwellHours: 99 })).toBe(false);
    expect(
      validateSavedSchedule({
        ...day,
        stops: day.stops.map((stop) => ({ ...stop, transitBufferMinutes: 0 })),
      }),
    ).toBe(false);
  });
  it('waits for opening and accepts departure exactly at closing', () => {
    const stop = createStop({
      ...firstVenue,
      openingHour: 10,
      closingHour: 11,
    });
    const [result] = scheduleOrderedStops([stop]);
    expect(result.arrivalTime).toBe('10:00 AM');
    expect(result.departureTime).toBe('11:00 AM');
    expect(() =>
      scheduleOrderedStops([
        { ...stop, venue: { ...stop.venue, dwellTimeMinutes: 61 } },
      ]),
    ).toThrow(SchedulingError);
  });
  it('requires complete meals, respects exact latest starts, and keeps source dwell intact', () => {
    const results = scheduleOrderedStops([lunch, dinner], {
      hoursByVenue: { lunch: [[780, 840]], dinner: [[1200, 1260]] },
    });
    expect(results[0].arrivalTime).toBe('1:00 PM');
    expect(results[1].arrivalTime).toBe('8:00 PM');
    expect(results[0].venue.dwellTimeMinutes).toBe(60);
    expect(lunch.venue.dwellTimeMinutes).toBe(45);
    expect(() =>
      scheduleOrderedStops([lunch, dinner], {
        hoursByVenue: { lunch: [[781, 900]] },
      }),
    ).toThrow(SchedulingError);
  });
  it('normalizes overnight hours and the previous night tail', () => {
    const night = createStop({
      ...firstVenue,
      openingHour: 18,
      closingHour: 2,
    });
    expect(
      scheduleOrderedStops([night], { startMinutes: 1140 })[0].arrivalTime,
    ).toBe('7:00 PM');
    expect(
      scheduleOrderedStops([night], { startMinutes: 60, endMinutes: 180 })[0]
        .departureTime,
    ).toBe('2:00 AM');
    expect(() =>
      scheduleOrderedStops([night], { startMinutes: 120, endMinutes: 180 }),
    ).toThrow();
  });
  it('includes travel plus buffer without overlapping visits', () => {
    const results = scheduleOrderedStops(
      [createStop(firstVenue), createStop(secondVenue)],
      { estimateTravel: fixedTravel },
    );
    expect(
      parseTime(results[1].arrivalTime) - parseTime(results[0].departureTime),
    ).toBe(25);
    expect(results[0].transitBufferMinutes).toBe(0);
    expect(results[1].transitBufferMinutes).toBe(25);
    expect(results[1].travelFromPrevious?.durationMinutes).toBe(10);
  });
  it('rejects impossible daily boundaries, closed venues, and invalid travel estimates', () => {
    expect(() =>
      scheduleOrderedStops([], { startMinutes: 1260, endMinutes: 540 }),
    ).toThrow();
    expect(() =>
      scheduleOrderedStops([createStop(firstVenue)], {
        hoursByVenue: { first: [] },
      }),
    ).toThrow();
    expect(() =>
      scheduleOrderedStops([createStop(firstVenue), createStop(secondVenue)], {
        estimateTravel: () => ({
          mode: 'walking',
          durationMinutes: -1,
          distanceMiles: 0,
        }),
      }),
    ).toThrow();
  });
  it('derives blocks at noon and 6 PM and round-trips formatted times', () => {
    expect([719, 720, 1079, 1080].map(timeBlockAt)).toEqual([
      'Morning',
      'Afternoon',
      'Afternoon',
      'Evening',
    ]);
    expect(parseTime(formatTime(0))).toBe(0);
    expect(parseTime(formatTime(1260))).toBe(1260);
    expect(() => parseTime('13:00 PM')).toThrow();
  });
  it('moves activities across meals while preserving their requested relative order', () => {
    const late = createStop({
      ...secondVenue,
      openingHour: 11,
      closingHour: 18,
    });
    const results = recalculateStops(
      [lunch, late, createStop(firstVenue), dinner],
      540,
      { estimateTravel: fixedTravel },
    );
    expect(
      results.filter((stop) => !stop.isMealSlot).map((stop) => stop.venueId),
    ).toEqual(['second', 'first']);
    expect(
      results.filter((stop) => stop.isMealSlot).map((stop) => stop.venueId),
    ).toEqual(['lunch', 'dinner']);
    expect(validateSavedDay(results, { estimateTravel: fixedTravel })).toBe(
      true,
    );
  });
  it('pulls activities forward after removal without shifting lunch before noon', () => {
    const results = recalculateStops(
      [createStop(firstVenue), createStop(secondVenue), lunch, dinner],
      540,
      { estimateTravel: fixedTravel },
    );
    const shortened = recalculateStops(
      results.filter((stop) => stop.venueId !== 'first'),
      540,
      { estimateTravel: fixedTravel },
    );
    expect(shortened[0].arrivalTime).toBe('9:00 AM');
    expect(
      parseTime(
        shortened.find((stop) => stop.venueId === 'lunch')!.arrivalTime,
      ),
    ).toBeGreaterThanOrEqual(720);
  });
  it('rejects a missing meal anchor, impossible edits, and preserves empty days', () => {
    expect(() => recalculateStops([lunch])).toThrow();
    expect(() =>
      recalculateStops([
        createStop({ ...firstVenue, dwellTimeMinutes: 700 }),
        lunch,
        dinner,
      ]),
    ).toThrow();
    expect(
      recalculateDaySchedule({
        dayNumber: 2,
        stops: [],
        totalWalkingMiles: 9,
        totalDwellHours: 9,
      }),
    ).toEqual({
      dayNumber: 2,
      stops: [],
      totalWalkingMiles: 0,
      totalDwellHours: 0,
    });
  });
  it('aggregates precise legs, meal dwell and transit components after edits', () => {
    const day = recalculateDaySchedule(
      {
        dayNumber: 2,
        stops: [createStop(firstVenue), lunch, dinner],
        totalWalkingMiles: 0,
        totalDwellHours: 0,
      },
      540,
      { estimateTravel: fixedTravel },
    );
    expect(calculateDayMetrics(day.stops)).toEqual({
      totalWalkingMiles: 0.7,
      totalDwellHours: 3,
      travelMinutes: 20,
      bufferMinutes: 30,
      transitionMinutes: 50,
    });
    expect(day.stops.every((stop) => stop.dayNumber === 2)).toBe(true);
  });
  it('flags legacy or overlapping saved schedules without modifying them', () => {
    expect(validateSavedDay([createStop(firstVenue)])).toBe(false);
    const results = scheduleOrderedStops(
      [createStop(firstVenue), lunch, dinner],
      { estimateTravel: fixedTravel },
    );
    const snapshot = JSON.stringify(results);
    expect(validateSavedDay(results, { estimateTravel: fixedTravel })).toBe(
      true,
    );
    expect(JSON.stringify(results)).toBe(snapshot);
    expect(
      validateSavedDay(
        results.map((stop) => ({ ...stop, arrivalTime: '9:00 AM' })),
      ),
    ).toBe(false);
  });
});
