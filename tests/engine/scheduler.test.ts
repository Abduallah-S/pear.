import { describe, expect, it } from 'vitest';
import { generateTrip } from '../../src/engine/scheduler';
import { firstVenue, secondVenue, thirdVenue } from './fixtures';

const venues = [firstVenue, secondVenue, thirdVenue];

describe('trip scheduler', () => {
  it('generates the requested number of days and pace-based stops', () => {
    const trip = generateTrip(venues, 2, 'Relaxed', ['History']);

    expect(trip.days).toHaveLength(2);
    expect(trip.days.every((day) => day.stops)).toBe(true);
    expect(trip.days[0].stops).toHaveLength(2);
    expect(
      trip.days[0].stops.every((stop) => stop.venue.category === 'History'),
    ).toBe(true);
  });

  it('preserves selected categories when cycling through the catalog', () => {
    const trip = generateTrip(venues, 1, 'Packed', ['Food']);

    expect(trip.days[0].stops).toHaveLength(4);
    expect(
      trip.days[0].stops.every((stop) => stop.venue.category === 'Food'),
    ).toBe(true);
  });

  it('starts each generated day at 9:00 AM with calculated travel metadata', () => {
    const trip = generateTrip(venues, 1, 'Moderate', ['History']);
    const [firstStop, secondStop] = trip.days[0].stops;

    expect(firstStop.arrivalTime).toBe('9:00 AM');
    expect(firstStop.travelFromPrevious).toBeUndefined();
    expect(secondStop.travelFromPrevious?.mode).toBe('walking');
    expect(secondStop.transitBufferMinutes).toBeGreaterThan(0);
  });
});
