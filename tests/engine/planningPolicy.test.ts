import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { validateCatalog } from '../../src/data/nycVenues';
import { PlanningAdjustments } from '../../src/components/summary/PlanningAdjustments';
import { validateGeography } from '../../src/engine/geography';
import {
  ACTIVE_PLANNING_POLICY,
  MANHATTAN_MVP_POLICY,
  STRICT_PLANNING_POLICY,
} from '../../src/engine/planningPolicy';
import { recalculateEditedDay } from '../../src/engine/recalculate';
import {
  SchedulingError,
  validateSavedSchedule,
} from '../../src/engine/scheduleConstraints';
import { generateTrip } from '../../src/engine/scheduler';
import {
  TRIP_DURATIONS,
  type Category,
  type Venue,
} from '../../src/types/trip';
import { createStop, firstVenue } from './fixtures';

const read = (name: string) =>
  JSON.parse(
    readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'),
  );
const catalog = validateCatalog(
  read('nyc_venues.json'),
  read('nyc_venue_details.json'),
);
const options = {
  policy: ACTIVE_PLANNING_POLICY,
  hoursByVenue: catalog.hoursByVenue,
};
const defaultTrip = () =>
  generateTrip(
    catalog.eligibleVenues,
    2,
    'Moderate',
    ['History', 'Food'],
    options,
  );
const minutes = (time: string) => {
  const [clock, period] = time.split(' ');
  const [hour, minute] = clock.split(':').map(Number);
  return (hour % 12) * 60 + minute + (period === 'PM' ? 720 : 0);
};
const localVenues: Venue[] = [
  ...Array.from({ length: 8 }, (_, i) => ({
    ...firstVenue,
    id: `activity-${i}`,
  })),
  ...Array.from({ length: 8 }, (_, i): Venue => ({
    ...firstVenue,
    id: `food-${i}`,
    category: 'Food',
    openingHour: 0,
    closingHour: 24,
  })),
];

describe('configurable Manhattan MVP fallback', () => {
  it.each(TRIP_DURATIONS)(
    'fills a %i-day Packed trip from the offline catalog',
    (durationDays) => {
      const interests: Category[] = [
        'History',
        'Art',
        'Food',
        'Nature',
        'Architecture',
        'Nightlife',
      ];
      const offlineOptions = {
        ...options,
        hoursByVenue: catalog.planningHoursByVenue,
      };
      const trip = generateTrip(
        catalog.venues,
        durationDays,
        'Packed',
        interests,
        offlineOptions,
      );

      expect(trip.days).toHaveLength(durationDays);
      if (durationDays <= 3) {
        const ids = trip.days.flatMap((day) =>
          day.stops.map((stop) => stop.venueId),
        );
        expect(new Set(ids).size).toBe(ids.length);
      }
      for (const day of trip.days) {
        const activities = day.stops.filter((stop) => !stop.isMealSlot);
        expect(activities).toHaveLength(4);
        expect(
          activities.every((stop) => interests.includes(stop.venue.category)),
        ).toBe(true);
        expect(day.stops.filter((stop) => stop.isMealSlot)).toHaveLength(2);
        expect(new Set(day.stops.map((stop) => stop.venueId)).size).toBe(
          day.stops.length,
        );
        expect(validateSavedSchedule(day, offlineOptions)).toBe(true);
      }
    },
  );

  it('keeps a seven-day Packed trip varied with only History and Food selected', () => {
    const offlineOptions = {
      ...options,
      hoursByVenue: catalog.planningHoursByVenue,
    };
    const trip = generateTrip(
      catalog.venues,
      7,
      'Packed',
      ['History', 'Food'],
      offlineOptions,
    );
    const ids = trip.days.flatMap((day) =>
      day.stops.map((stop) => stop.venueId),
    );

    expect(trip.days).toHaveLength(7);
    expect(new Set(ids).size).toBeGreaterThan(6);
    for (const day of trip.days) {
      expect(day.stops.filter((stop) => !stop.isMealSlot)).toHaveLength(4);
      expect(day.stops.filter((stop) => stop.isMealSlot)).toHaveLength(2);
      expect(validateSavedSchedule(day, offlineOptions)).toBe(true);
    }
  });

  it('fills seven days from the offline catalog with the default preferences', () => {
    const offlineOptions = {
      ...options,
      hoursByVenue: catalog.planningHoursByVenue,
    };
    const trip = generateTrip(
      catalog.venues,
      7,
      'Moderate',
      ['History', 'Food'],
      offlineOptions,
    );

    expect(trip.days.map((day) => day.dayNumber)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    for (const day of trip.days) {
      expect(day.stops.filter((stop) => stop.isMealSlot)).toHaveLength(2);
      expect(new Set(day.stops.map((stop) => stop.venueId)).size).toBe(
        day.stops.length,
      );
      expect(validateSavedSchedule(day, offlineOptions)).toBe(true);
    }
  });

  it('generates the unchanged two-day default with all hard constraints and consistent metrics', () => {
    const trip = defaultTrip();
    expect(trip).toMatchObject({
      durationDays: 2,
      pacing: 'Moderate',
      selectedCategories: ['History', 'Food'],
    });
    const allStops = trip.days.flatMap((day) => day.stops);
    expect(allStops).toHaveLength(8);
    expect(new Set(allStops.map((stop) => stop.venueId)).size).toBe(8);
    expect(
      allStops.every((stop) =>
        ['History', 'Food'].includes(stop.venue.category),
      ),
    ).toBe(true);
    for (const day of trip.days) {
      expect(day.stops.filter((stop) => !stop.isMealSlot)).toHaveLength(2);
      expect(day.stops.filter((stop) => stop.isMealSlot)).toHaveLength(2);
      let previousDeparture = 540;
      let meal = 0;
      let totalMiles = 0;
      let dwell = 0;
      for (const stop of day.stops) {
        const arrival = minutes(stop.arrivalTime);
        const departure = minutes(stop.departureTime);
        expect(arrival).toBeGreaterThanOrEqual(
          previousDeparture + stop.transitBufferMinutes,
        );
        expect(departure).toBeLessThanOrEqual(1260);
        expect(departure - arrival).toBe(stop.venue.dwellTimeMinutes);
        // Check raw weekday metadata independently of the generation validator.
        expect(
          catalog.details[stop.venueId].weeklyHours!.every((intervals) =>
            intervals.some(
              ([open, close]) => arrival >= open && departure <= close,
            ),
          ),
        ).toBe(true);
        if (stop.isMealSlot) {
          const [start, end] = meal++ === 0 ? [720, 840] : [1110, 1260];
          expect(arrival).toBeGreaterThanOrEqual(start);
          expect(departure).toBeLessThanOrEqual(end);
          expect(departure - arrival).toBeGreaterThanOrEqual(60);
          expect(stop.travelFromPrevious!.distanceMiles).toBeLessThanOrEqual(2);
        }
        if (stop.travelFromPrevious)
          expect(stop.transitBufferMinutes).toBe(
            stop.travelFromPrevious.durationMinutes + 15,
          );
        totalMiles += stop.travelFromPrevious?.distanceMiles ?? 0;
        dwell += departure - arrival;
        previousDeparture = departure;
      }
      expect(day.totalWalkingMiles).toBe(Number(totalMiles.toFixed(1)));
      expect(day.totalDwellHours).toBe(Number((dwell / 60).toFixed(1)));
      expect(validateSavedSchedule(day, options)).toBe(true);
    }
  });

  it('keeps strict behavior available and makes the meal cap configurable', () => {
    for (const policy of [
      undefined,
      STRICT_PLANNING_POLICY,
      { ...MANHATTAN_MVP_POLICY, maxMealWalkingMiles: 1.5 },
    ])
      expect(() =>
        generateTrip(
          catalog.eligibleVenues,
          2,
          'Moderate',
          ['History', 'Food'],
          { ...options, policy },
        ),
      ).toThrow(SchedulingError);
    expect(defaultTrip().days).toHaveLength(2);
  });

  it('preserves a feasible strict Nature plan exactly without reporting fallback', () => {
    const notices: string[] = [];
    const strict = generateTrip(
      catalog.eligibleVenues,
      1,
      'Relaxed',
      ['Nature'],
      { hoursByVenue: catalog.hoursByVenue },
    );
    expect(
      generateTrip(catalog.eligibleVenues, 1, 'Relaxed', ['Nature'], {
        ...options,
        onNotice: (notice) => notices.push(notice),
      }),
    ).toEqual(strict);
    expect(notices).toEqual([]);
    expect(
      renderToStaticMarkup(
        createElement(PlanningAdjustments, { trip: strict }),
      ),
    ).toBe('');
  });

  it('retains the requested Moderate activity count when the full trip fits', () => {
    const notices: string[] = [];
    const trip = generateTrip(localVenues, 2, 'Moderate', ['History'], {
      policy: MANHATTAN_MVP_POLICY,
      onNotice: (notice) => notices.push(notice),
    });
    expect(
      trip.days.every(
        (day) => day.stops.filter((stop) => !stop.isMealSlot).length === 3,
      ),
    ).toBe(true);
    expect(notices).toEqual([]);
  });

  it('reports accepted fallback and derives disclosures from persisted stops', () => {
    const notices: string[] = [];
    const trip = generateTrip(
      catalog.eligibleVenues,
      2,
      'Moderate',
      ['History', 'Food'],
      { ...options, onNotice: (notice) => notices.push(notice) },
    );
    expect(notices).toHaveLength(2);
    expect(notices.join(' ')).toContain(
      '2 matching activities per day instead of 3',
    );
    expect(notices.join(' ')).toContain('2-mile maximum');
    const markup = renderToStaticMarkup(
      createElement(PlanningAdjustments, {
        trip: JSON.parse(JSON.stringify(trip)),
      }),
    );
    expect(markup).toContain('Planning adjustments');
    expect(markup).toContain('Moderate normally targets 3');
    expect(markup).toContain('Balthazar');
    expect(markup).toContain('1.9 mi');
  });

  it('is deterministic and leaves catalog, policy, and failed input unchanged', () => {
    const before = JSON.stringify({ catalog, policy: MANHATTAN_MVP_POLICY });
    const trip = defaultTrip();
    expect(
      generateTrip(
        [...catalog.eligibleVenues].reverse(),
        2,
        'Moderate',
        ['History', 'Food'],
        options,
      ),
    ).toEqual(trip);
    expect(JSON.stringify({ catalog, policy: MANHATTAN_MVP_POLICY })).toBe(
      before,
    );
  });

  it('uses the same fallback limits for accepted edits, validation, and metrics', () => {
    const trip = defaultTrip();
    const before = structuredClone(trip);
    const day = recalculateEditedDay(
      trip,
      1,
      trip.days[0].stops.slice(1),
      options,
    );
    expect(day.stops).toHaveLength(3);
    expect(day.stops.filter((stop) => stop.isMealSlot)).toHaveLength(2);
    expect(validateSavedSchedule(day, options)).toBe(true);
    expect(
      validateSavedSchedule(day, { hoursByVenue: catalog.hoursByVenue }),
    ).toBe(false);
    expect(trip).toEqual(before);
    expect(day.totalDwellHours).toBe(3.8);
  });

  it('prefers meal placements within 0.5 miles when editing can still satisfy that limit', () => {
    const trip = generateTrip(
      catalog.eligibleVenues,
      1,
      'Relaxed',
      ['Nature'],
      options,
    );
    const day = recalculateEditedDay(trip, 1, trip.days[0].stops, options);
    expect(day).toEqual(trip.days[0]);
    expect(
      validateSavedSchedule(day, { hoursByVenue: catalog.hoursByVenue }),
    ).toBe(true);
  });

  it('does not relax opening hours, protected meals, or trip-wide duplicate validation', () => {
    const trip = defaultTrip();
    const before = structuredClone(trip);
    const next = trip.days[0].stops.map((stop, index) =>
      index
        ? stop
        : { ...stop, venue: { ...stop.venue, dwellTimeMinutes: 900 } },
    );
    expect(() => recalculateEditedDay(trip, 1, next, options)).toThrow(
      SchedulingError,
    );
    expect(() =>
      recalculateEditedDay(
        trip,
        1,
        trip.days[0].stops.filter((stop) => !stop.isMealSlot),
        options,
      ),
    ).toThrow('protected');
    expect(() =>
      recalculateEditedDay(
        trip,
        1,
        [...trip.days[0].stops, trip.days[1].stops[0]],
        options,
      ),
    ).toThrow('one trip');
    expect(trip).toEqual(before);
    expect(() =>
      generateTrip(catalog.eligibleVenues, 2, 'Moderate', ['History', 'Food'], {
        ...options,
        endMinutes: 1080,
      }),
    ).toThrow(SchedulingError);
  });

  it('enforces the inclusive meal cap without relaxing daytime leg limits', () => {
    const first = createStop(firstVenue);
    const meal = {
      ...createStop({ ...firstVenue, id: 'meal', category: 'Food' }),
      isMealSlot: true,
      timeBlock: 'Afternoon' as const,
      travelFromPrevious: {
        mode: 'walking' as const,
        durationMinutes: 40,
        distanceMiles: 2,
      },
    };
    expect(() =>
      validateGeography([first, meal], MANHATTAN_MVP_POLICY),
    ).not.toThrow();
    expect(() =>
      validateGeography(
        [
          first,
          {
            ...meal,
            travelFromPrevious: {
              ...meal.travelFromPrevious,
              distanceMiles: 2.001,
            },
          },
        ],
        MANHATTAN_MVP_POLICY,
      ),
    ).toThrow('within 2');
    expect(() =>
      validateGeography(
        [first, { ...meal, timeBlock: 'Morning' }],
        MANHATTAN_MVP_POLICY,
      ),
    ).toThrow('1.25');
    expect(() => validateGeography([meal], MANHATTAN_MVP_POLICY)).toThrow(
      'preceding',
    );
  });

  it.each([NaN, Infinity, -1, 0.49])(
    'rejects an invalid meal cap (%s)',
    (maxMealWalkingMiles) => {
      expect(() =>
        generateTrip(localVenues, 1, 'Moderate', ['History'], {
          policy: { ...MANHATTAN_MVP_POLICY, maxMealWalkingMiles },
        }),
      ).toThrow('meal walking limit');
    },
  );

  it.each([0, 2.5, 4])(
    'rejects an invalid Moderate minimum (%s)',
    (minimum) => {
      expect(() =>
        generateTrip(localVenues, 1, 'Moderate', ['History'], {
          policy: {
            ...MANHATTAN_MVP_POLICY,
            minimumActivities: { Moderate: minimum },
          },
        }),
      ).toThrow('activity count');
    },
  );

  it('does not reduce Packed or return a partial trip when approved fallback is insufficient', () => {
    expect(() =>
      generateTrip(
        [
          ...localVenues.filter((v) => v.category === 'Food'),
          ...localVenues.filter((v) => v.category === 'History').slice(0, 2),
        ],
        1,
        'Packed',
        ['History'],
        { policy: MANHATTAN_MVP_POLICY },
      ),
    ).toThrow('4 matching activities');
    const notices: string[] = [];
    expect(() =>
      generateTrip(catalog.eligibleVenues, 3, 'Moderate', ['History', 'Food'], {
        ...options,
        onNotice: (notice) => notices.push(notice),
      }),
    ).toThrow(SchedulingError);
    expect(notices).toEqual([]);
  });
});
