import { describe, expect, it } from 'vitest';
import { validateGeography } from '../../src/engine/geography';
import { createStop, firstVenue } from './fixtures';
import type { ScheduledStop, TimeBlock } from '../../src/types/trip';

// Meridian arc with a known radius; no production distance helper in assertions.
function stop(
  id: string,
  miles: number,
  block: TimeBlock = 'Morning',
): ScheduledStop {
  return {
    ...createStop({
      ...firstVenue,
      id,
      lat: ((miles / 3958.8) * 180) / Math.PI,
      lng: 0,
    }),
    timeBlock: block,
    travelFromPrevious: {
      mode: 'walking',
      distanceMiles: 0.1,
      durationMinutes: 2,
    },
  };
}

describe('geographic limits', () => {
  it('accepts the two-mile radius boundary and rejects a larger block radius', () => {
    expect(() => validateGeography([stop('a', 0), stop('b', 2)])).not.toThrow();
    expect(() => validateGeography([stop('a', 0), stop('b', 2.001)])).toThrow(
      'two-mile',
    );
    expect(() =>
      validateGeography([stop('a', 0), stop('b', 1.5), stop('c', 3)]),
    ).toThrow('two-mile');
  });
  it('allows cross-city fallback only when the time block changes', () => {
    expect(() =>
      validateGeography([stop('a', 0), stop('b', 4, 'Evening')]),
    ).not.toThrow();
    expect(() =>
      validateGeography([stop('a', 0, 'Evening'), stop('b', 4, 'Evening')]),
    ).toThrow('block transition');
  });
  it('uses walking estimates, with an inclusive meal limit and strict daytime leg limit', () => {
    const a = stop('a', 0);
    const b = stop('b', 0);
    b.isMealSlot = true;
    b.travelFromPrevious!.distanceMiles = 0.5;
    expect(() => validateGeography([a, b])).not.toThrow();
    b.travelFromPrevious!.distanceMiles = 0.501;
    expect(() => validateGeography([a, b])).toThrow('0.5');
    b.isMealSlot = false;
    b.travelFromPrevious!.distanceMiles = 1.249;
    expect(() => validateGeography([a, b])).not.toThrow();
    b.travelFromPrevious!.distanceMiles = 1.25;
    expect(() => validateGeography([a, b])).toThrow('1.25');
  });
  it('rejects meals without a preceding stop', () => {
    expect(() =>
      validateGeography([{ ...stop('meal', 0), isMealSlot: true }]),
    ).toThrow('preceding');
  });
});
