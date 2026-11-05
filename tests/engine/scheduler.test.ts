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

  it('does not duplicate venues when fewer matches exist than daily stops', () => {
    const trip = generateTrip(venues, 2, 'Moderate', ['Food']);

    expect(trip.days[0].stops).toHaveLength(1);
    expect(trip.days[1].stops).toHaveLength(0);
    expect(
      trip.days[0].stops.every((stop) => stop.venue.category === 'Food'),
    ).toBe(true);
    expect(new Set(trip.days[0].stops.map((stop) => stop.venueId)).size).toBe(
      trip.days[0].stops.length,
    );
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
