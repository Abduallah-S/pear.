import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { validateCatalog, type VenueDetails } from '../../src/data/nycVenues';
import { generateTrip } from '../../src/engine/scheduler';
import { ACTIVE_PLANNING_POLICY } from '../../src/engine/planningPolicy';
import { recalculateEditedDay } from '../../src/engine/recalculate';
import {
  manualGeographyWarnings,
  validateGeography,
} from '../../src/engine/geography';
import { calculateDayMetrics } from '../../src/engine/metrics';
import {
  scheduleOrderedStops,
  validateSavedSchedule,
  SchedulingError,
  type ScheduleOptions,
} from '../../src/engine/scheduleConstraints';
import {
  buildManualAvailability,
  getManualVenueAvailability,
  isVenueOpen,
} from '../../src/lib/venueFilters';
import { PlanningAdjustments } from '../../src/components/summary/PlanningAdjustments';
import { VenueModal } from '../../src/components/venues/VenueModal';
import type { ScheduledStop } from '../../src/types/trip';

const read = (name: string) =>
  JSON.parse(
    readFileSync(new URL(`../../public/data/${name}`, import.meta.url), 'utf8'),
  );
const venues = read('nyc_venues.json');
const details = read('nyc_venue_details.json');
const catalog = validateCatalog(venues, details);
const availability = buildManualAvailability(catalog.venues, catalog.details);
const automatic: ScheduleOptions = {
  policy: ACTIVE_PLANNING_POLICY,
  hoursByVenue: catalog.hoursByVenue,
};
const manual: ScheduleOptions = {
  ...automatic,
  validationMode: 'manual',
  manualAvailability: availability,
};
const makeTrip = () =>
  generateTrip(
    catalog.eligibleVenues,
    2,
    'Moderate',
    ['History', 'Food'],
    automatic,
  );
const stopFor = (id: string, dayNumber = 1): ScheduledStop => {
  const venue = catalog.venues.find((venue) => venue.id === id)!;
  return {
    id: `manual-${id}`,
    venueId: id,
    venue,
    dayNumber,
    timeBlock: 'Morning',
    arrivalTime: '',
    departureTime: '',
    transitBufferMinutes: 0,
  };
};

describe('manual customization with automatic generation preserved', () => {
  it('keeps the same default automatic plan and eligible catalog', () => {
    expect(catalog.venues).toHaveLength(40);
    expect(catalog.eligibleVenues).toHaveLength(25);
    expect(
      makeTrip().days.map((day) => day.stops.map((stop) => stop.venueId)),
    ).toEqual([
      ['castle-clinton', 'american-indian', 'balthazar', 'johns-bleecker'],
      ['intrepid', 'los-tacos-chelsea', 'veselka', 'katz-deli'],
    ]);
  });

  it('accepts an out-of-cluster addition with recalculated metrics and advisory geography', () => {
    const trip = makeTrip();
    const before = structuredClone(trip);
    const next = [...trip.days[0].stops, stopFor('tick-tock-diner')];
    expect(() => recalculateEditedDay(trip, 1, next, automatic)).toThrow();
    const day = recalculateEditedDay(trip, 1, next, manual);
    expect(day.stops).toHaveLength(5);
    expect(
      day.stops.filter((stop) => !stop.isMealSlot).map((stop) => stop.venueId),
    ).toEqual(['castle-clinton', 'american-indian', 'tick-tock-diner']);
    expect(manualGeographyWarnings(day.stops).join(' ')).toContain(
      'two-mile cluster',
    );
    expect(day.totalWalkingMiles).toBe(
      calculateDayMetrics(day.stops).totalWalkingMiles,
    );
    expect(day.totalDwellHours).toBe(
      calculateDayMetrics(day.stops).totalDwellHours,
    );
    expect(validateSavedSchedule(day, manual)).toBe(true);
    expect(validateSavedSchedule(day, automatic)).toBe(false);
    expect(trip).toEqual(before);
  });

  it('allows cross-category activity swapping without replacing other selected venues', () => {
    const trip = makeTrip();
    const [first, ...rest] = trip.days[0].stops;
    const replacement = stopFor('brooklyn-bridge');
    const day = recalculateEditedDay(
      trip,
      1,
      [
        { ...first, venueId: replacement.venueId, venue: replacement.venue },
        ...rest,
      ],
      manual,
    );
    expect(day.stops.find((stop) => stop.id === first.id)?.venue.category).toBe(
      'Architecture',
    );
    expect(day.stops.map((stop) => stop.venueId).sort()).toEqual(
      ['brooklyn-bridge', ...rest.map((stop) => stop.venueId)].sort(),
    );
    expect(trip.selectedCategories).toEqual(['History', 'Food']);
    expect(validateSavedSchedule(day, manual)).toBe(true);
  });

  it('allows unverified hours provisionally and retains warnings through serialization', () => {
    const trip = makeTrip();
    expect(
      catalog.eligibleVenues.some((venue) => venue.id === 'empire-state'),
    ).toBe(false);
    const day = recalculateEditedDay(
      trip,
      1,
      [...trip.days[0].stops, stopFor('empire-state')],
      manual,
    );
    const persisted = JSON.parse(
      JSON.stringify({ ...trip, days: [day, trip.days[1]] }),
    );
    expect(validateSavedSchedule(persisted.days[0], manual)).toBe(true);
    expect(() =>
      recalculateEditedDay(persisted, 1, persisted.days[0].stops, manual),
    ).not.toThrow();
    const markup = renderToStaticMarkup(
      createElement(PlanningAdjustments, {
        trip: persisted,
        availabilityByVenue: availability,
      }),
    );
    expect(markup).toContain('Empire State Building');
    expect(markup).toContain('Hours unverified');
    expect(markup).toContain('provisional');
    const modal = renderToStaticMarkup(
      createElement(VenueModal, {
        stop: day.stops.find((stop) => stop.venueId === 'empire-state')!,
        availability: availability['empire-state'],
        onClose: () => {},
      }),
    );
    expect(modal).toContain('Availability unverified');
    expect(modal).not.toContain('Within catalog hours now');
    expect(modal).not.toContain('12:00 AM–12:00 AM');
  });

  it('keeps geographically customized schedules editable after refresh', () => {
    const trip = makeTrip();
    const day = recalculateEditedDay(
      trip,
      1,
      [...trip.days[0].stops, stopFor('tick-tock-diner')],
      manual,
    );
    const reloaded = JSON.parse(
      JSON.stringify({ ...trip, days: [day, trip.days[1]] }),
    );
    const next = recalculateEditedDay(
      reloaded,
      1,
      reloaded.days[0].stops.filter(
        (stop: ScheduledStop) => stop.venueId !== 'castle-clinton',
      ),
      manual,
    );
    expect(next.stops.some((stop) => stop.venueId === 'tick-tock-diner')).toBe(
      true,
    );
    expect(next.stops.filter((stop) => stop.isMealSlot)).toHaveLength(2);
    expect(validateSavedSchedule(next, manual)).toBe(true);
  });

  it('permits Move and Remove despite geography while preserving the requested activity order', () => {
    const trip = makeTrip();
    // A small, always-open fixture isolates geography from real closing times.
    const base = trip.days[0].stops.map((stop, i) => ({
      ...stop,
      venue: {
        ...stop.venue,
        lat: 40.7 + i * 0.02,
        openingHour: 0,
        closingHour: 24,
        dwellTimeMinutes: 30,
      },
    }));
    const context: ScheduleOptions = {
      validationMode: 'manual',
      estimateTravel: () => ({
        mode: 'walking',
        durationMinutes: 5,
        distanceMiles: 3,
      }),
    };
    const initial = scheduleOrderedStops(base, context);
    const metrics = calculateDayMetrics(initial);
    const fixture = {
      ...trip,
      days: [
        {
          dayNumber: 1,
          stops: initial,
          totalWalkingMiles: metrics.totalWalkingMiles,
          totalDwellHours: metrics.totalDwellHours,
        },
      ],
    };
    const [a, b, ...rest] = initial;
    const moved = recalculateEditedDay(fixture, 1, [b, a, ...rest], context);
    expect(
      moved.stops
        .filter((stop) => !stop.isMealSlot)
        .map((stop) => stop.venueId),
    ).toEqual([b.venueId, a.venueId]);
    expect(() => validateGeography(moved.stops)).toThrow();
    const removed = recalculateEditedDay(
      { ...fixture, days: [moved] },
      1,
      moved.stops.filter((stop) => stop.venueId !== a.venueId),
      context,
    );
    expect(removed.stops).toHaveLength(3);
    expect(validateSavedSchedule(removed, context)).toBe(true);
  });

  it('rejects actual time conflicts atomically with specific hours and dwell feedback', () => {
    const trip = makeTrip();
    const before = structuredClone(trip);
    const next = [...trip.days[1].stops, stopFor('moma', 2)];
    const proposal = structuredClone(next);
    expect(() => recalculateEditedDay(trip, 2, next, manual)).toThrow(
      /Museum of Modern Art needs 120 uninterrupted minutes/,
    );
    expect(() => recalculateEditedDay(trip, 2, next, manual)).toThrow(
      'Known access windows',
    );
    expect(trip).toEqual(before);
    expect(next).toEqual(proposal);
  });

  it('respects known closures, duplicate venues and protected meal identities', () => {
    const trip = makeTrip();
    const before = structuredClone(trip);
    expect(() =>
      recalculateEditedDay(
        trip,
        1,
        [...trip.days[0].stops, stopFor('neue-galerie')],
        manual,
      ),
    ).toThrow('temporary gallery closure');
    expect(() =>
      recalculateEditedDay(
        trip,
        1,
        [...trip.days[0].stops, trip.days[1].stops[0]],
        manual,
      ),
    ).toThrow('twice');
    expect(() =>
      recalculateEditedDay(
        trip,
        1,
        trip.days[0].stops.filter((stop) => !stop.isMealSlot),
        manual,
      ),
    ).toThrow('protected');
    const next = trip.days[0].stops.map((stop) =>
      stop.isMealSlot
        ? {
            ...stop,
            venueId: 'grand-central',
            venue: stopFor('grand-central').venue,
          }
        : stop,
    );
    expect(() => recalculateEditedDay(trip, 1, next, manual)).toThrow(
      SchedulingError,
    );
    expect(trip).toEqual(before);
  });

  it('allows provisional Food replacements but still enforces meal duration and windows', () => {
    const trip = makeTrip();
    const [activity, second, lunch, dinner] = trip.days[0].stops;
    const replacement = stopFor('chelsea-market');
    const day = recalculateEditedDay(
      trip,
      1,
      [
        activity,
        second,
        { ...lunch, venueId: replacement.venueId, venue: replacement.venue },
        dinner,
      ],
      manual,
    );
    const meal = day.stops.find((stop) => stop.id === lunch.id)!;
    expect(meal.isMealSlot).toBe(true);
    expect(meal.venueId).toBe('chelsea-market');
    expect(meal.venue.dwellTimeMinutes).toBeGreaterThanOrEqual(60);
    expect(validateSavedSchedule(day, manual)).toBe(true);
    expect(availability[meal.venueId].status).toBe('provisional');
  });

  it('rejects a saved temporal overlap even though geography is advisory', () => {
    const trip = makeTrip();
    const day = structuredClone(trip.days[0]);
    day.stops[1].arrivalTime = day.stops[0].arrivalTime;
    expect(validateSavedSchedule(day, manual)).toBe(false);
  });
});

describe('manual availability from the companion catalog', () => {
  it('distinguishes recurring hours, weekday dependence, unknown hours and closure', () => {
    expect(availability['castle-clinton'].status).toBe('published');
    expect(availability.met.status).toBe('provisional');
    expect(availability.met.message).toContain('Closed Wednesdays');
    expect(availability['empire-state'].status).toBe('provisional');
    expect(availability['neue-galerie'].status).toBe('closed');
    expect(availability['neue-galerie'].intervals).toEqual([]);
  });

  it('does not turn a closed weekday into an all-day opening', () => {
    expect(availability.met.intervals).toEqual([[600, 1020]]);
    const detail: VenueDetails = {
      ...catalog.details.met,
      weeklyHours: Array.from({ length: 7 }, () => []),
    };
    expect(
      getManualVenueAvailability(stopFor('met').venue, detail).status,
    ).toBe('closed');
  });

  it('keeps known door-time restrictions when closing times are unknown', () => {
    const [stop] = scheduleOrderedStops([stopFor('jazz-standard')], manual);
    expect(stop.arrivalTime).toBe('6:00 PM');
    expect(availability['jazz-standard'].status).toBe('provisional');
    expect(() =>
      scheduleOrderedStops([stopFor('jazz-standard')], {
        ...manual,
        endMinutes: 1079,
      }),
    ).toThrow();
  });

  it('uses the provided published intervals for the clock instead of a broader display envelope', () => {
    expect(
      isVenueOpen(
        stopFor('castle-clinton').venue,
        new Date('2026-01-15T15:00:00Z'),
        [[660, 720]],
      ),
    ).toBe(false);
    expect(
      isVenueOpen(
        stopFor('castle-clinton').venue,
        new Date('2026-01-15T16:00:00Z'),
        [[660, 720]],
      ),
    ).toBe(true);
    expect(
      isVenueOpen(
        stopFor('castle-clinton').venue,
        new Date('2026-01-15T17:00:00Z'),
        [[660, 720]],
      ),
    ).toBe(false);
  });

  it('rejects malformed manual restrictions without changing automatic eligibility', () => {
    expect(() =>
      validateCatalog(venues, {
        ...details,
        met: { ...details.met, manualNotBeforeMinutes: -1 },
      }),
    ).toThrow();
    expect(() =>
      validateCatalog(venues, {
        ...details,
        met: { ...details.met, manualClosure: true },
      }),
    ).toThrow();
    expect(validateCatalog(venues, details).eligibleVenues).toHaveLength(25);
  });
});
