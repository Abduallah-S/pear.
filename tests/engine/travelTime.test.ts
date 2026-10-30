import { describe, expect, it } from 'vitest';
import { estimateWalkingTravel } from '../../src/engine/travelTime';
import { firstVenue, secondVenue } from './fixtures';

describe('walking travel estimates', () => {
  it('returns a walking estimate with distance and duration', () => {
    const estimate = estimateWalkingTravel(firstVenue, secondVenue);

    expect(estimate.mode).toBe('walking');
    expect(estimate.distanceMiles).toBeGreaterThan(0);
    expect(estimate.durationMinutes).toBeGreaterThan(0);
  });

  it('keeps a same-location leg to a minimum of one minute', () => {
    const estimate = estimateWalkingTravel(firstVenue, firstVenue);

    expect(estimate.distanceMiles).toBe(0);
    expect(estimate.durationMinutes).toBe(1);
  });
});
