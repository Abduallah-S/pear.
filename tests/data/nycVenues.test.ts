import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  commonWeeklyHours,
  loadVenueCatalog,
  validateCatalog,
} from '../../src/data/nycVenues';
import { generateTrip } from '../../src/engine/scheduler';
import { SchedulingError } from '../../src/engine/scheduleConstraints';
import { estimateWalkingTravel } from '../../src/engine/travelTime';
const venues = JSON.parse(
  readFileSync(
    new URL('../../public/data/nyc_venues.json', import.meta.url),
    'utf8',
  ),
);
const details = JSON.parse(
  readFileSync(
    new URL('../../public/data/nyc_venue_details.json', import.meta.url),
    'utf8',
  ),
);
describe('NYC catalog', () => {
  it('validates exactly 40 unique venues, required category counts and matching source records', () => {
    const catalog = validateCatalog(venues, details);
    expect(catalog.venues).toHaveLength(40);
    // Deliberate regression snapshot of the checked-in catalog, not a rule.
    expect(catalog.eligibleVenues).toHaveLength(25);
    expect(catalog.eligibleVenues.some((venue) => venue.id === 'met')).toBe(
      false,
    );
    expect(
      catalog.eligibleVenues.some((venue) => venue.id === 'jazz-standard'),
    ).toBe(false);
    expect(catalog.hoursByVenue['central-park']).toEqual([[360, 1500]]);
  });
  it('intersects split hours and excludes closed weekdays', () => {
    expect(
      commonWeeklyHours([
        [
          [600, 900],
          [1000, 1200],
        ],
        ...Array.from({ length: 6 }, () => [[650, 1100]] as [number, number][]),
      ]),
    ).toEqual([
      [650, 900],
      [1000, 1100],
    ]);
    expect(
      commonWeeklyHours([
        [],
        ...Array.from({ length: 6 }, () => [[600, 1000]] as [number, number][]),
      ]),
    ).toEqual([]);
  });
  it('rejects bad counts, duplicate IDs, invalid fields and incomplete metadata', () => {
    expect(() => validateCatalog(venues.slice(1), details)).toThrow();
    expect(() =>
      validateCatalog([venues[0], ...venues.slice(0, 39)], details),
    ).toThrow();
    expect(() =>
      validateCatalog(
        venues.map((venue: object, index: number) =>
          index ? venue : { ...venue, lat: NaN },
        ),
        details,
      ),
    ).toThrow();
    expect(() => validateCatalog(venues, {})).toThrow();
    expect(() =>
      validateCatalog(venues, {
        ...details,
        met: { ...details.met, weeklyHours: [[[900, 600]]] },
      }),
    ).toThrow();
  });
  it('loads both local files and handles failed or malformed responses', async () => {
    const requests: string[] = [];
    const loaded = await loadVenueCatalog(async (input) => {
      requests.push(String(input));
      return new Response(
        JSON.stringify(
          String(input).endsWith('nyc_venues.json') ? venues : details,
        ),
      );
    });
    expect(loaded.venues).toHaveLength(40);
    expect(requests).toEqual([
      '/data/nyc_venues.json',
      '/data/nyc_venue_details.json',
    ]);
    await expect(
      loadVenueCatalog(async () => new Response('', { status: 503 })),
    ).rejects.toThrow();
    await expect(
      loadVenueCatalog(async () => new Response('{broken')),
    ).rejects.toThrow();
  });
  it.each([1, 2, 3] as const)(
    'rejects a %i-day default plan whose restaurants have no nearby predecessors',
    (duration) => {
      const catalog = validateCatalog(venues, details);
      expect(() =>
        generateTrip(
          catalog.eligibleVenues,
          duration,
          'Moderate',
          ['History', 'Food'],
          { hoursByVenue: catalog.hoursByVenue },
        ),
      ).toThrow(SchedulingError);
    },
  );
  it('still generates a compliant real-catalog Nature itinerary', () => {
    const catalog = validateCatalog(venues, details);
    const trip = generateTrip(
      catalog.eligibleVenues,
      1,
      'Relaxed',
      ['Nature'],
      {
        hoursByVenue: catalog.hoursByVenue,
      },
    );
    expect(trip.days[0].stops.filter((s) => !s.isMealSlot)).toHaveLength(2);
    for (const [index, stop] of trip.days[0].stops.entries()) {
      if (stop.isMealSlot) {
        expect(index).toBeGreaterThan(0);
        expect(stop.travelFromPrevious!.distanceMiles).toBeLessThanOrEqual(0.5);
      }
    }
  });
  it('has insufficient reachable distinct meal venues for any two-day interest combination', () => {
    const catalog = validateCatalog(venues, details);
    const reachable = catalog.eligibleVenues.filter(
      (meal) =>
        meal.category === 'Food' &&
        catalog.eligibleVenues.some(
          (previous) =>
            previous.id !== meal.id &&
            estimateWalkingTravel(previous, meal).distanceMiles <= 0.5,
        ),
    );
    expect(reachable.map((meal) => meal.id).sort()).toEqual([
      'johns-bleecker',
      'los-tacos-chelsea',
    ]);
    expect(reachable.length).toBeLessThan(2 * 2);
    expect(() =>
      generateTrip(
        catalog.eligibleVenues,
        2,
        'Moderate',
        ['History', 'Art', 'Food', 'Nature', 'Architecture', 'Nightlife'],
        { hoursByVenue: catalog.hoursByVenue },
      ),
    ).toThrow(SchedulingError);
  });
  it('cannot fix the default two-day plan merely by removing catalog eligibility restrictions', () => {
    const catalog = validateCatalog(venues, details);
    const candidates = catalog.venues.filter((venue) =>
      ['History', 'Food'].includes(venue.category),
    );
    const reachable = candidates.filter(
      (meal) =>
        meal.category === 'Food' &&
        candidates.some(
          (previous) =>
            previous.id !== meal.id &&
            estimateWalkingTravel(previous, meal).distanceMiles <= 0.5,
        ),
    );
    // Even this deliberately over-permissive pool has fewer than four distinct meals.
    expect(reachable.map((meal) => meal.id).sort()).toEqual([
      'chelsea-market',
      'katz-deli',
      'los-tacos-chelsea',
    ]);
  });
  it('excludes date-dependent and closed-day venues even with display hours', () => {
    const catalog = validateCatalog(venues, details);
    expect(catalog.hoursByVenue['chelsea-market']).toEqual([]);
    expect(catalog.hoursByVenue.met).toEqual([]);
    const changed = structuredClone(details);
    changed.moma.requiresDate = true;
    expect(
      validateCatalog(venues, changed).eligibleVenues.some(
        (v) => v.id === 'moma',
      ),
    ).toBe(false);
  });
  it('rounds common hours inward and requires enough time for the entire dwell', () => {
    const changed = structuredClone(details);
    changed.moma.weeklyHours = Array.from({ length: 7 }, () => [[601, 779]]);
    const catalog = validateCatalog(venues, changed);
    expect(catalog.hoursByVenue.moma).toEqual([[660, 720]]);
    expect(catalog.eligibleVenues.some((v) => v.id === 'moma')).toBe(false);
    changed.moma.weeklyHours = Array.from({ length: 7 }, () => [[600, 720]]);
    expect(
      validateCatalog(venues, changed).eligibleVenues.some(
        (v) => v.id === 'moma',
      ),
    ).toBe(true);
  });
});
