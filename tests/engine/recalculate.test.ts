import { describe, expect, it } from 'vitest';
import {
  formatTime,
  recalculateDaySchedule,
  recalculateStops,
} from '../../src/engine/recalculate';
import { createStop, firstVenue, secondVenue, thirdVenue } from './fixtures';
import { estimateWalkingTravel } from '../../src/engine/travelTime';

describe('schedule recalculation', () => {
  it('formats times in 12-hour notation', () => {
    expect(formatTime(9 * 60)).toBe('9:00 AM');
    expect(formatTime(13 * 60 + 5)).toBe('1:05 PM');
  });

  it('propagates travel and dwell time through consecutive stops', () => {
    const stops = recalculateStops([
      createStop(firstVenue),
      createStop(secondVenue),
      createStop(thirdVenue),
    ]);
    const firstToSecond = estimateWalkingTravel(firstVenue, secondVenue);
    const secondToThird = estimateWalkingTravel(secondVenue, thirdVenue);

    expect(stops[0].arrivalTime).toBe('9:00 AM');
    expect(stops[0].departureTime).toBe('10:00 AM');
    expect(stops[1].transitBufferMinutes).toBe(
      firstToSecond.durationMinutes + 15,
    );
    expect(stops[1].travelFromPrevious).toEqual(firstToSecond);
    expect(stops[2].transitBufferMinutes).toBe(
      secondToThird.durationMinutes + 15,
    );
    expect(stops[2].arrivalTime).not.toBe(stops[1].departureTime);
  });

  it('recalculates totals after a stop is removed or reordered', () => {
    const day = recalculateDaySchedule({
      dayNumber: 1,
      stops: [
        createStop(firstVenue),
        createStop(thirdVenue),
        createStop(secondVenue),
      ],
      totalWalkingMiles: 0,
      totalDwellHours: 0,
    });
    const shortened = recalculateDaySchedule({
      ...day,
      stops: [day.stops[0], day.stops[2]],
    });

    expect(shortened.stops).toHaveLength(2);
    expect(shortened.totalDwellHours).toBe(2.5);
    expect(shortened.totalWalkingMiles).toBeGreaterThan(0);
    expect(shortened.stops[1].arrivalTime).toContain('AM');
  });
  it('recomputes directed legs, exact times and totals after both reorder and removal', () => {
    const legs: Record<string, [number, number]> = {
      'first-second': [10, 0.2],
      'second-third': [20, 0.3],
      'third-first': [30, 0.4],
      'first-third': [40, 0.6],
    };
    const options = {
      estimateTravel: (from: typeof firstVenue, to: typeof firstVenue) => {
        const [durationMinutes, distanceMiles] = legs[`${from.id}-${to.id}`];
        return { mode: 'walking' as const, durationMinutes, distanceMiles };
      },
    };
    const original = recalculateDaySchedule(
      {
        dayNumber: 1,
        stops: [
          createStop(firstVenue),
          createStop(secondVenue),
          createStop(thirdVenue),
        ],
        totalWalkingMiles: 0,
        totalDwellHours: 0,
      },
      undefined,
      options,
    );
    const snapshot = JSON.stringify(original);
    const reordered = recalculateDaySchedule(
      {
        ...original,
        stops: [original.stops[2], original.stops[0], original.stops[1]],
      },
      undefined,
      options,
    );
    expect(
      reordered.stops.map((s) => [s.arrivalTime, s.departureTime]),
    ).toEqual([
      ['9:00 AM', '9:45 AM'],
      ['10:30 AM', '11:30 AM'],
      ['11:55 AM', '1:25 PM'],
    ]);
    expect(reordered.stops[0].travelFromPrevious).toBeUndefined();
    expect(reordered.stops.map((s) => s.transitBufferMinutes)).toEqual([
      0, 45, 25,
    ]);
    expect(reordered.totalWalkingMiles).toBe(0.6);
    expect(reordered.totalDwellHours).toBe(3.3);
    const removed = recalculateDaySchedule(
      {
        ...original,
        stops: [original.stops[0], original.stops[2]],
      },
      undefined,
      options,
    );
    expect(removed.stops[1].arrivalTime).toBe('10:55 AM');
    expect(removed.stops[1].departureTime).toBe('11:40 AM');
    expect(removed.stops[1].travelFromPrevious).toEqual({
      mode: 'walking',
      durationMinutes: 40,
      distanceMiles: 0.6,
    });
    expect(removed.totalWalkingMiles).toBe(0.6);
    expect(removed.totalDwellHours).toBe(1.8);
    expect(JSON.stringify(original)).toBe(snapshot);
  });
});
