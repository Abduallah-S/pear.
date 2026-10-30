import type { ScheduledStop, Venue } from '../../src/types/trip';

export const firstVenue: Venue = {
  id: 'first',
  name: 'First Venue',
  category: 'History',
  lat: 40.7484,
  lng: -73.9857,
  address: 'New York, NY',
  dwellTimeMinutes: 60,
  costTier: '$$',
  openingHour: 9,
  closingHour: 18,
  description: 'First test venue',
};

export const secondVenue: Venue = {
  id: 'second',
  name: 'Second Venue',
  category: 'History',
  lat: 40.758,
  lng: -73.9855,
  address: 'New York, NY',
  dwellTimeMinutes: 90,
  costTier: '$$',
  openingHour: 9,
  closingHour: 18,
  description: 'Second test venue',
};

export const thirdVenue: Venue = {
  id: 'third',
  name: 'Third Venue',
  category: 'Food',
  lat: 40.7612,
  lng: -73.9776,
  address: 'New York, NY',
  dwellTimeMinutes: 45,
  costTier: '$',
  openingHour: 9,
  closingHour: 22,
  description: 'Third test venue',
};

export function createStop(
  venue: Venue,
  dayNumber = 1,
  id = `${venue.id}-stop`,
): ScheduledStop {
  return {
    id,
    venueId: venue.id,
    venue,
    dayNumber,
    timeBlock: 'Morning',
    arrivalTime: '',
    departureTime: '',
    transitBufferMinutes: 0,
  };
}
