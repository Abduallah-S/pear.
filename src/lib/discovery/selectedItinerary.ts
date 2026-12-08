import type { ScheduledStop, TripState, Venue } from '../../types/trip';
import type { VenueCatalog } from '../../data/nycVenues';
import { calculateDistanceMiles } from '../../engine/haversine';
import {
  recalculateDaySchedule,
  recalculateEditedDay,
  venueDuplicateScope,
  type TripWithTransportation,
} from '../../engine/recalculate';
import {
  SchedulingError,
  type ScheduleOptions,
} from '../../engine/scheduleConstraints';
import { getManualVenueAvailability } from '../venueFilters';
import type { SelectedPlace } from '../storage/selectedPlaces';
import { normalizeDiscoveredVenue, sameVenue } from './liveVenue';
import type {
  Coordinates,
  LocationMetadata,
  LocationSuggestion,
} from './types';

export interface SelectedItinerary extends Omit<TripState, 'city'> {
  city: string;
  destination: LocationSuggestion & { countryCode: string };
  planningMode?: 'automatic';
}

export type LocalItinerary = TripWithTransportation<
  TripState | SelectedItinerary
>;

export interface PlannedPlace extends SelectedPlace {
  day: number;
  meal: '' | 'lunch' | 'dinner';
}

export function fitsDestination(
  destination: LocationSuggestion,
  place: Coordinates & LocationMetadata,
): boolean {
  return (
    calculateDistanceMiles(destination, place) <= 22 &&
    (!place.countryCode ||
      !destination.countryCode ||
      place.countryCode === destination.countryCode) &&
    (!place.timeZone ||
      !destination.timeZone ||
      place.timeZone === destination.timeZone)
  );
}

export function draftStop(
  venue: Venue,
  dayNumber: number,
  id: string,
  meal: PlannedPlace['meal'] = '',
): ScheduledStop {
  return {
    id: meal ? `${id}-${meal}` : id,
    dayNumber,
    venueId: venue.id,
    venue,
    isMealSlot: Boolean(meal),
    arrivalTime: '',
    departureTime: '',
    timeBlock: 'Morning',
    transitBufferMinutes: 0,
  };
}

export function createSelectedItinerary(
  destination: SelectedItinerary['destination'],
  rows: readonly PlannedPlace[],
  durationDays: TripState['durationDays'],
  id: string,
  timestamp: string,
  catalog?: Pick<VenueCatalog, 'venues' | 'details'>,
): SelectedItinerary {
  if (!rows.length)
    throw new SchedulingError('Keep at least one place in the draft.');
  const seen = new Set<string>();
  const resolvedVenues: Venue[] = [];
  const stops = rows.map(({ place, day, meal }) => {
    const fail = (message: string) =>
      new SchedulingError(`Day ${day}, ${place.name}: ${message}`);
    if (day < 1 || day > durationDays)
      throw fail('Choose a day within the trip.');
    if (!fitsDestination(destination, place))
      throw fail('This place is outside the destination area.');
    if (seen.has(place.id)) throw fail('This place is already included.');
    seen.add(place.id);
    const category = meal ? 'Food' : place.categories[0];
    const venue = normalizeDiscoveredVenue(
      place,
      category,
      catalog?.venues ?? [],
    );
    if (!venue || (meal && venue.category !== 'Food'))
      throw fail('Choose a Food venue for a protected meal.');
    if (resolvedVenues.some((existing) => sameVenue(existing, venue)))
      throw fail('This place is already included.');
    resolvedVenues.push(venue);
    return draftStop(venue, day, `${id}-${place.id}`, meal);
  });
  const days = Array.from({ length: durationDays }, (_, index) => {
    const dayNumber = index + 1;
    const dayStops = stops.filter((stop) => stop.dayNumber === dayNumber);
    for (const role of ['lunch', 'dinner']) {
      const meals = dayStops.filter(
        (stop) => stop.isMealSlot && stop.id.endsWith(`-${role}`),
      );
      if (meals.length > 1)
        throw new SchedulingError(
          `Day ${dayNumber}, ${meals.map((stop) => stop.venue.name).join(' and ')}: assign only one ${role}.`,
        );
    }
    try {
      return recalculateDaySchedule(
        {
          dayNumber,
          stops: dayStops,
          totalWalkingMiles: 0,
          totalDwellHours: 0,
        },
        undefined,
        {
          validationMode: 'manual',
          optionalMeals: true,
          manualAvailability: Object.fromEntries(
            dayStops.map(({ venue }) => [
              venue.id,
              getManualVenueAvailability(venue, catalog?.details[venue.id]),
            ]),
          ),
        },
      );
    } catch (error) {
      if (!(error instanceof SchedulingError)) throw error;
      throw new SchedulingError(`Day ${dayNumber}: ${error.message}`);
    }
  });
  return {
    id,
    destination,
    city: destination.label,
    durationDays,
    pacing: 'Moderate',
    selectedCategories: [...new Set(stops.map(({ venue }) => venue.category))],
    days,
    createdAt: timestamp,
    lastUpdated: timestamp,
  };
}

export function insertSelectedVenue(
  trip: LocalItinerary,
  day: number,
  stop: ScheduledStop,
  options: ScheduleOptions,
) {
  const schedule = trip.days.find(({ dayNumber }) => dayNumber === day);
  if (!schedule) throw new SchedulingError('Choose an existing itinerary day.');
  const duplicateScope = venueDuplicateScope(trip, options);
  const daysToCheck = duplicateScope === 'day' ? [schedule] : trip.days;
  if (
    daysToCheck.some(({ stops }) =>
      stops.some((existing) => sameVenue(existing.venue, stop.venue)),
    )
  )
    throw new SchedulingError(
      `${stop.venue.name} is already in this ${duplicateScope}.`,
    );
  let reason = '';
  let lastActivity = schedule.stops.length;
  while (schedule.stops[lastActivity - 1]?.isMealSlot) lastActivity--;
  const indices = Array.from(
    { length: schedule.stops.length + 1 },
    (_, offset) => schedule.stops.length - offset,
  );
  const attempts: Array<{ index: number; order?: 'exact' }> = [];
  if (options.validationMode === 'manual') {
    // Prefer to place a new activity before the closing meal when possible.
    const preferred = indices.filter((index) => index <= lastActivity);
    const later = indices.filter((index) => index > lastActivity);
    for (const index of [...preferred, ...later])
      attempts.push({ index, order: 'exact' });
  }
  for (const index of indices) attempts.push({ index });
  for (const { index, order } of attempts) {
    const nextStops = [
      ...schedule.stops.slice(0, index),
      stop,
      ...schedule.stops.slice(index),
    ];
    try {
      return recalculateEditedDay(trip, day, nextStops, options, order);
    } catch (error) {
      if (!(error instanceof SchedulingError)) throw error;
      reason ||= error.message;
    }
  }
  throw new SchedulingError(`Day ${day}, ${stop.venue.name}: ${reason}`);
}
