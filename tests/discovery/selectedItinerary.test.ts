import { describe, expect, it } from 'vitest';
import {
  recalculateEditedDay,
  recalculateTransportationDay,
  transportLegKey,
  transportScheduleOptions,
  type TransportChoice,
} from '../../src/engine/recalculate';
import { validateSavedSchedule } from '../../src/engine/scheduleConstraints';
import {
  createSelectedItinerary,
  draftStop,
  fitsDestination,
  insertSelectedVenue,
  type PlannedPlace,
} from '../../src/lib/discovery/selectedItinerary';
import { normalizeDiscoveredVenue } from '../../src/lib/discovery/liveVenue';
import { getManualVenueAvailability } from '../../src/lib/venueFilters';
import { validateCatalog } from '../../src/data/nycVenues';
import nycVenues from '../../public/data/nyc_venues.json';
import nycDetails from '../../public/data/nyc_venue_details.json';

const paris = {
  id: 'paris',
  label: 'Paris',
  lat: 48.8566,
  lng: 2.3522,
  countryCode: 'FR',
  timeZone: 'Europe/Paris',
};
function place(
  name: string,
  category: 'Food' | 'Art' | 'Nature',
  day = 1,
  meal: PlannedPlace['meal'] = '',
): PlannedPlace {
  return {
    destination: paris,
    day,
    meal,
    place: {
      id: `geoapify:${name}`,
      name,
      lat: paris.lat,
      lng: paris.lng,
      categories: [category],
      source: { provider: 'geoapify', placeId: name },
    },
  };
}
const when = '2026-12-03T15:00:00Z';

describe('selected itineraries', () => {
  it('honors the known closure when a discovery result matches a curated venue', () => {
    const catalog = validateCatalog(nycVenues, nycDetails);
    const gallery = catalog.venues.find(
      (venue) => venue.name === 'Neue Galerie New York',
    );
    if (!gallery) throw new Error('Missing Neue Galerie fixture');
    const destination = {
      id: 'nyc',
      label: 'New York',
      lat: gallery.lat,
      lng: gallery.lng,
      countryCode: 'US',
      timeZone: 'America/New_York',
    };
    const row = place(gallery.name, 'Art');
    row.destination = destination;
    Object.assign(row.place, {
      address: gallery.address,
      lat: gallery.lat,
      lng: gallery.lng,
    });
    expect(() =>
      createSelectedItinerary(destination, [row], 1, 'trip', when, catalog),
    ).toThrow(/Neue Galerie.*closure/i);
  });
  it.each([1, 2, 3, 4, 5, 6, 7] as const)(
    'keeps every venue and day assignment for %i days',
    (duration) => {
      const trip = createSelectedItinerary(
        paris,
        [place('Gallery', 'Art'), place('Cafe', 'Food', duration)],
        duration,
        'trip',
        when,
      );
      expect(trip.days).toHaveLength(duration);
      expect(
        trip.days.flatMap((day) =>
          day.stops.map((stop) => [
            stop.venue.name,
            stop.dayNumber,
            stop.isMealSlot,
          ]),
        ),
      ).toEqual([
        ['Gallery', 1, false],
        ['Cafe', duration, false],
      ]);
      expect(trip.destination.timeZone).toBe('Europe/Paris');
      expect(trip.days[0].stops[0].arrivalTime).toBe('9:00 AM');
    },
  );

  it.each([
    [['lunch'], ['12:00 PM']],
    [['dinner'], ['6:30 PM']],
    [
      ['lunch', 'dinner'],
      ['12:00 PM', '6:30 PM'],
    ],
  ] as const)(
    'uses the correct independent meal windows for %j',
    (meals, times) => {
      const trip = createSelectedItinerary(
        paris,
        meals.map((meal) => place(meal, 'Food', 1, meal)),
        1,
        'trip',
        when,
      );
      expect(trip.days[0].stops.map((stop) => stop.arrivalTime)).toEqual(times);
    },
  );

  it('identifies conflicts with day and affected venue', () => {
    const distant = place('Other city', 'Art');
    distant.place.lat = 40;
    expect(() =>
      createSelectedItinerary(paris, [distant], 1, 'trip', when),
    ).toThrow(/Day 1, Other city:.*outside/);
    expect(() =>
      createSelectedItinerary(
        paris,
        [
          place('Cafe', 'Food', 1, 'lunch'),
          place('Bistro', 'Food', 1, 'lunch'),
        ],
        1,
        'trip',
        when,
      ),
    ).toThrow(/Day 1, Cafe and Bistro/);
  });

  it('keeps draft activity order and explains an infeasible last visit', () => {
    const ordered = [
      place('Second museum', 'Art'),
      place('First park', 'Nature'),
    ];
    const trip = createSelectedItinerary(paris, ordered, 1, 'trip', when);
    expect(trip.days[0].stops.map(({ venue }) => venue.name)).toEqual([
      'Second museum',
      'First park',
    ]);
    const crowded = Array.from({ length: 17 }, (_, index) =>
      place(`Museum ${index + 1}`, 'Art'),
    );
    expect(() =>
      createSelectedItinerary(paris, crowded, 1, 'trip', when),
    ).toThrow(/Day 1: Museum 17 needs/);
  });

  it('rejects removing a protected meal from a selected trip', () => {
    const trip = createSelectedItinerary(
      paris,
      [place('Bistro', 'Food', 1, 'dinner')],
      1,
      'trip',
      when,
    );
    expect(() =>
      recalculateEditedDay(trip, 1, [], {
        validationMode: 'manual',
        optionalMeals: true,
      }),
    ).toThrow(/protected/);
    expect(trip.days[0].stops[0].venue.name).toBe('Bistro');
  });

  it('allows nearby suburbs and rejects conflicting destination metadata', () => {
    expect(
      fitsDestination(paris, { lat: 48.8, lng: 2.23, countryCode: 'FR' }),
    ).toBe(true);
    expect(fitsDestination(paris, { ...paris, countryCode: 'BE' })).toBe(false);
    expect(
      fitsDestination(paris, { ...paris, timeZone: 'America/New_York' }),
    ).toBe(false);
  });

  it('adds a cross-category venue to the requested day while protecting dinner and preventing duplicates', () => {
    const trip = createSelectedItinerary(
      paris,
      [place('Dinner', 'Food', 2, 'dinner')],
      2,
      'trip',
      when,
    );
    const venue = normalizeDiscoveredVenue(
      place('Park', 'Nature').place,
      'Nature',
      [],
    );
    if (!venue) throw new Error('Invalid fixture');
    const options = {
      validationMode: 'manual' as const,
      optionalMeals: true,
      manualAvailability: Object.fromEntries(
        [venue, trip.days[1].stops[0].venue].map((item) => [
          item.id,
          getManualVenueAvailability(item),
        ]),
      ),
    };
    const stop = draftStop(venue, 2, 'park');
    const day = insertSelectedVenue(trip, 2, stop, options);
    expect(day.stops.map((item) => item.venue.name)).toEqual([
      'Park',
      'Dinner',
    ]);
    expect(day.stops[1].arrivalTime).toBe('6:30 PM');
    expect(() =>
      insertSelectedVenue(
        { ...trip, days: [trip.days[0], day] },
        1,
        stop,
        options,
      ),
    ).toThrow(/already in this trip/);
  });

  it('keeps a single dinner protected and rejects a repeat across a seven-day manual trip', () => {
    const trip = createSelectedItinerary(
      paris,
      [
        place('Gallery', 'Art'),
        place('Park', 'Nature', 7),
        place('Dinner', 'Food', 7, 'dinner'),
      ],
      7,
      'trip',
      when,
    );
    const day = trip.days[6];
    const [park, dinner] = day.stops;
    const gallery = trip.days[0].stops[0].venue;
    const options = {
      validationMode: 'manual' as const,
      optionalMeals: true,
      manualAvailability: Object.fromEntries(
        [park.venue, dinner.venue, gallery].map((venue) => [
          venue.id,
          getManualVenueAvailability(venue),
        ]),
      ),
    };
    const choice: TransportChoice = { mode: 'bike', minutes: 25 };
    const transportation = {
      [transportLegKey(park.venue, dinner.venue, 7)]: choice,
    };
    const changed = recalculateTransportationDay(
      day,
      transportation,
      options,
      1,
    );
    expect(changed.stops[0]).toEqual(park);
    expect(changed.stops[1].arrivalTime).toBe('6:30 PM');
    expect(changed.stops[1].travelFromPrevious?.durationMinutes).toBe(25);
    expect(
      validateSavedSchedule(
        changed,
        transportScheduleOptions(options, transportation, 7),
      ),
    ).toBe(true);
    expect(() =>
      recalculateEditedDay(
        trip,
        7,
        [draftStop(gallery, 7, 'repeat'), dinner],
        options,
      ),
    ).toThrow('one trip');
  });
});
