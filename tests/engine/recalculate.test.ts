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
    expect(stops[1].transitBufferMinutes).toBe(firstToSecond.durationMinutes);
    expect(stops[1].travelFromPrevious).toEqual(firstToSecond);
    expect(stops[2].transitBufferMinutes).toBe(secondToThird.durationMinutes);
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
});
