import { describe, expect, it } from 'vitest';
import {
  calculateDistanceMiles,
  calculateTotalRouteDistance,
} from '../../src/engine/haversine';
import { createStop, firstVenue, secondVenue, thirdVenue } from './fixtures';

describe('haversine distance calculations', () => {
  it('is symmetric, zero at the same point, and finite at antipodes', () => {
    expect(calculateDistanceMiles(firstVenue, firstVenue)).toBe(0);
    expect(calculateDistanceMiles(firstVenue, secondVenue)).toBeCloseTo(
      calculateDistanceMiles(secondVenue, firstVenue),
      10,
    );
    expect(
      calculateDistanceMiles(
        { ...firstVenue, lat: 0, lng: 0 },
        { ...firstVenue, lat: 0, lng: 180 },
      ),
    ).toBeCloseTo(12436.94, 0);
  });
  it('calculates a short route in statute miles', () => {
    const distance = calculateDistanceMiles(firstVenue, secondVenue);

    expect(distance).toBeGreaterThan(0.5);
    expect(distance).toBeLessThan(1);
  });

  it('sums the distance between consecutive stops', () => {
    const total = calculateTotalRouteDistance([
      createStop(firstVenue),
      createStop(secondVenue),
      createStop(thirdVenue),
    ]);

    expect(total).toBeGreaterThan(
      calculateDistanceMiles(firstVenue, secondVenue),
    );
    expect(total).toBeCloseTo(
      calculateDistanceMiles(firstVenue, secondVenue) +
        calculateDistanceMiles(secondVenue, thirdVenue),
      8,
    );
  });

  it('returns zero for a route with fewer than two stops', () => {
    expect(calculateTotalRouteDistance([])).toBe(0);
    expect(calculateTotalRouteDistance([createStop(firstVenue)])).toBe(0);
  });
});
