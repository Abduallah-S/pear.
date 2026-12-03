import { hasReportedHours } from './discovery/liveVenue';
import type { Category, Venue } from '../types/trip';
import { commonWeeklyHours, type VenueDetails } from '../data/nycVenues';
import type { OpeningInterval } from '../engine/scheduleConstraints';

export interface ManualVenueAvailability {
  status: 'published' | 'reported' | 'provisional' | 'closed';
  label: string;
  message: string;
  // Provisional intervals are planning bounds, never asserted opening hours.
  intervals: OpeningInterval[];
}

export function getManualVenueAvailability(
  venue: Venue,
  detail?: VenueDetails,
): ManualVenueAvailability {
  const notBefore = detail?.manualNotBeforeMinutes ?? 0;
  if (detail?.manualClosure)
    return {
      status: 'closed',
      label: 'Known closure — cannot schedule',
      message: detail.manualClosure,
      intervals: [],
    };
  if (hasReportedHours(venue))
    return {
      status: 'reported',
      label: 'Provider-reported hours',
      message:
        'This planning window is common to all seven days in the provider data. Confirm hours and any exceptions before visiting.',
      intervals: [[venue.openingHour * 60, venue.closingHour * 60]],
    };
  if (!detail?.weeklyHours)
    return {
      status: 'provisional',
      label: 'Hours unverified — provisional visit',
      message: `Arrival and departure are estimates, not confirmed availability. Confirm hours and any tickets before visiting.${notBefore ? ` Published access starts no earlier than ${formatVenueHour(notBefore / 60)}; the closing time remains unverified.` : ''}`,
      intervals: [[notBefore, 1440]],
    };
  const openDays = detail.weeklyHours.filter((day) => day.length);
  if (!openDays.length)
    return {
      status: 'closed',
      label: 'Known closure — cannot schedule',
      message: 'The catalog lists no open days.',
      intervals: [],
    };
  const common = commonWeeklyHours(detail.weeklyHours);
  const possible = commonWeeklyHours(openDays);
  // Prefer conservative shared hours on open days. If those do not intersect,
  // retain the separate published intervals and mark the visit date-dependent.
  const bounds = possible.length ? possible : openDays.flat();
  const intervals = bounds
    .map(([start, end]): OpeningInterval => [Math.max(start, notBefore), end])
    .filter(([start, end]) => start < end)
    .sort((a, b) => a[0] - b[0]);
  const provisional =
    detail.requiresDate ||
    !common.some(
      ([start, end]) =>
        end - Math.max(start, notBefore) >= venue.dwellTimeMinutes,
    );
  const closedDays = [
    'Sundays',
    'Mondays',
    'Tuesdays',
    'Wednesdays',
    'Thursdays',
    'Fridays',
    'Saturdays',
  ].filter((_, index) => !detail.weeklyHours![index].length);
  return {
    status: provisional ? 'provisional' : 'published',
    label: provisional ? 'Date/access unverified — provisional visit' : 'Hours',
    message: provisional
      ? `Check the date, hours and any ticket requirements before visiting.${closedDays.length ? ` Closed ${closedDays.join(', ')}.` : ''}`
      : '',
    intervals,
  };
}

export function buildManualAvailability(
  venues: Venue[],
  details: Record<string, VenueDetails>,
): Record<string, ManualVenueAvailability> {
  return Object.fromEntries(
    venues.map((venue) => [
      venue.id,
      getManualVenueAvailability(venue, details[venue.id]),
    ]),
  );
}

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
  intervals?: OpeningInterval[],
): boolean | null {
  if (
    (!intervals && !hasValidOpeningHours(venue)) ||
    !Number.isFinite(at.getTime())
  )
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
  if (intervals)
    return intervals.some(
      ([open, close]) =>
        (hour * 60 >= open && hour * 60 < close) ||
        (hour * 60 + 1440 >= open && hour * 60 + 1440 < close),
    );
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
