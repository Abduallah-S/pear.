import { afterEach, describe, expect, it, vi } from 'vitest';
import { restoreTripPreferences } from '../../src/lib/storage/tripPreferences';
import {
  ACTIVE_TRIP_KEY,
  loadTrip,
  saveTrip,
} from '../../src/lib/storage/dexieStorage';
import { generateTrip } from '../../src/engine/scheduler';
import { createStop, firstVenue } from '../engine/fixtures';
import type { PacingStyle, TripState } from '../../src/types/trip';

const venues = [
  ...Array.from({ length: 12 }, (_, i) => ({
    ...firstVenue,
    id: `activity-${i}`,
    category: 'Nature' as const,
    dwellTimeMinutes: 30,
    openingHour: 0,
    closingHour: 24,
  })),
  ...Array.from({ length: 6 }, (_, i) => ({
    ...firstVenue,
    id: `food-${i}`,
    category: 'Food' as const,
    openingHour: 0,
    closingHour: 24,
  })),
];

afterEach(() => vi.unstubAllGlobals());

function mockLocalTripStorage() {
  const entries = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: {
      setItem: (key: string, value: string) => entries.set(key, value),
      getItem: (key: string) => entries.get(key) ?? null,
    },
  });
  return entries;
}

describe('saved-trip regeneration preferences', () => {
  it.each([
    [1, 'Relaxed'],
    [2, 'Packed'],
    [3, 'Moderate'],
  ] as [1 | 2 | 3, PacingStyle][])(
    'restores %i days and %s pace after storage reload for regeneration',
    async (duration, pacing) => {
      const entries = mockLocalTripStorage();
      const original = generateTrip(venues, duration, pacing, ['Nature']);
      await saveTrip(original);
      const loaded = (await loadTrip())!;
      const preferences = restoreTripPreferences(loaded);
      const regenerated = generateTrip(
        venues,
        preferences.durationDays,
        preferences.pacing,
        preferences.selectedCategories,
      );
      expect(regenerated.durationDays).toBe(duration);
      expect(regenerated.pacing).toBe(pacing);
      expect(regenerated.selectedCategories).toEqual(['Nature']);
      expect(
        regenerated.days.map((d) => d.stops.map((s) => s.venueId)),
      ).toEqual(original.days.map((d) => d.stops.map((s) => s.venueId)));
      expect(entries.has(ACTIVE_TRIP_KEY)).toBe(true);
    },
  );

  it('preserves a seven-day trip and its start date after saving locally', async () => {
    mockLocalTripStorage();
    const trip: TripState = {
      ...generateTrip(venues, 1, 'Relaxed', ['Nature']),
      durationDays: 7,
      startDate: '2028-02-27',
      days: Array.from({ length: 7 }, (_, index) => ({
        dayNumber: index + 1,
        stops: [],
        totalWalkingMiles: 0,
        totalDwellHours: 0,
      })),
    };

    await saveTrip(trip);
    const loaded = await loadTrip();

    expect(loaded).toEqual(trip);
    expect(restoreTripPreferences(loaded!).durationDays).toBe(7);
  });

  it('recovers missing legacy fields from saved days and non-meal interests, with a safe pace fallback', () => {
    const legacy: Partial<TripState> = {
      days: [1, 2, 3].map((dayNumber) => ({
        dayNumber,
        stops: [
          createStop({ ...firstVenue, category: 'Nature' }, dayNumber),
          {
            ...createStop({ ...firstVenue, category: 'Food' }, dayNumber),
            isMealSlot: true,
          },
        ],
        totalWalkingMiles: 0,
        totalDwellHours: 2,
      })),
    };
    const snapshot = structuredClone(legacy);
    expect(restoreTripPreferences(legacy)).toEqual({
      durationDays: 3,
      pacing: 'Moderate',
      selectedCategories: ['Nature'],
    });
    expect(legacy).toEqual(snapshot);
  });

  it('handles absent or invalid legacy preferences without sending invalid values to generation', () => {
    expect(restoreTripPreferences({})).toEqual({
      durationDays: 2,
      pacing: 'Moderate',
      selectedCategories: ['History', 'Food'],
    });
    expect(
      restoreTripPreferences(
        JSON.parse(
          '{"durationDays":99,"pacing":"Fast","selectedCategories":["Unknown","Art","Art"]}',
        ),
      ),
    ).toEqual({
      durationDays: 2,
      pacing: 'Moderate',
      selectedCategories: ['Art'],
    });
    expect(
      restoreTripPreferences({
        durationDays: 1,
        pacing: 'Relaxed',
        selectedCategories: [],
        days: [],
      }).selectedCategories,
    ).toEqual(['History', 'Food']);
  });
});
