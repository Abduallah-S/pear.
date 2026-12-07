import { calculateDistanceMiles } from '../../engine/haversine';
import type { Category, Venue } from '../../types/trip';
import type { DiscoveryPlace } from './types';

export function isLiveVenue(venue: Venue) {
  return venue.id.startsWith('geoapify:');
}

export function hasReportedHours(venue: Venue) {
  return (
    isLiveVenue(venue) &&
    Number.isInteger(venue.openingHour) &&
    Number.isInteger(venue.closingHour) &&
    venue.openingHour >= 0 &&
    venue.openingHour < venue.closingHour &&
    venue.closingHour <= 24
  );
}

function normalize(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

function normalizeStreet(address: string) {
  return normalize(
    address
      .split(',')[0]
      .replace(/\bavenue\b/gi, 'Ave')
      .replace(/\bstreet\b/gi, 'St')
      .replace(/\broad\b/gi, 'Rd')
      .replace(/\bboulevard\b/gi, 'Blvd')
      .replace(/\bplace\b/gi, 'Pl')
      .replace(/\bdrive\b/gi, 'Dr'),
  );
}

export function sameVenue(first: Venue, second: Venue) {
  if (first.id === second.id) return true;
  if (!isLiveVenue(first) && !isLiveVenue(second)) return false;
  const street = normalizeStreet(first.address);
  return Boolean(
    street &&
    street !== 'addressunavailable' &&
    street === normalizeStreet(second.address) &&
    normalize(first.name) === normalize(second.name) &&
    calculateDistanceMiles(first, second) <= 0.1,
  );
}

export function normalizeDiscoveredVenue(
  place: DiscoveryPlace,
  category: Category,
  curated: readonly Venue[],
): Venue | undefined {
  if (!place.categories.includes(category)) return;
  const normalized: Venue = {
    id: place.id,
    name: place.name,
    lat: place.lat,
    lng: place.lng,
    address: place.address ?? 'Address unavailable',
    category,
    dwellTimeMinutes: category === 'Food' ? 60 : 30,
    openingHour: 0,
    closingHour: 0,
    costTier: '$',
    description:
      'Opening hours, admission prices and ticket requirements have not been verified.',
  };
  return curated.find((venue) => sameVenue(normalized, venue)) ?? normalized;
}
