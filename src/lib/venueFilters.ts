import type { Category, Venue } from '../types/trip';

/** An empty category selection includes the entire catalog; source order is kept. */
export function filterVenuesByCategory(
  venues: readonly Venue[],
  categories: readonly Category[],
): Venue[] {
  return venues.filter(
    (venue) => categories.length === 0 || categories.includes(venue.category),
  );
}

export function hasValidOpeningHours(venue: Venue): boolean {
  return (
    Number.isFinite(venue.openingHour) &&
    Number.isFinite(venue.closingHour) &&
    venue.openingHour >= 0 &&
    venue.openingHour < 24 &&
    venue.closingHour >= 0 &&
    venue.closingHour <= 24 &&
    venue.openingHour !== venue.closingHour
  );
}

/** Uses NYC local time, including daylight saving, regardless of device timezone.
 * Opening is inclusive and closing is exclusive. Equal hours are unspecified.
 * The contract only supplies daily hours, not weekday or holiday exceptions.
 */
export function isVenueOpen(
  venue: Venue,
  at: Date = new Date(),
): boolean | null {
  if (!hasValidOpeningHours(venue) || !Number.isFinite(at.getTime()))
    return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  const hour = value('hour') + value('minute') / 60 + value('second') / 3600;
  return venue.openingHour < venue.closingHour
    ? hour >= venue.openingHour && hour < venue.closingHour
    : hour >= venue.openingHour || hour < venue.closingHour;
}

export function formatVenueHour(hour: number): string {
  const minutes = Math.round(hour * 60) % 1440;
  const hours = Math.floor(minutes / 60);
  return `${hours % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${hours >= 12 ? 'PM' : 'AM'}`;
}

export function getVenueMapUrl(venue: Venue): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${venue.name} ${venue.address}`)}`;
}
