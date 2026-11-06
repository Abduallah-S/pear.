import { describe, expect, it } from 'vitest';
import nycVenues from '../../../public/data/nyc_venues.json';
import type { Venue } from '../../types/trip';
import {
  filterVenuesByCategory,
  formatVenueHour,
  getVenueMapUrl,
  isVenueOpen,
} from '../../lib/venueFilters';

const venues = nycVenues as Venue[];
const venue = { ...venues[0], openingHour: 9, closingHour: 17 };

describe('venue helpers', () => {
  it('filters multiple categories without changing the catalog', () => {
    const result = filterVenuesByCategory(venues, ['Art', 'Food']);
    expect(result.length).toBeGreaterThan(0);
    expect(
      result.every((item) => ['Art', 'Food'].includes(item.category)),
    ).toBe(true);
    expect(filterVenuesByCategory(venues, [])).toEqual(venues);
    expect(filterVenuesByCategory([], ['Art'])).toEqual([]);
  });

  it('includes opening and excludes closing in NYC winter time', () => {
    expect(isVenueOpen(venue, new Date('2026-01-15T13:59:59Z'))).toBe(false);
    expect(isVenueOpen(venue, new Date('2026-01-15T14:00:00Z'))).toBe(true);
    expect(isVenueOpen(venue, new Date('2026-01-15T22:00:00Z'))).toBe(false);
  });

  it('uses NYC daylight saving time', () => {
    expect(isVenueOpen(venue, new Date('2026-07-15T13:00:00Z'))).toBe(true);
    expect(isVenueOpen(venue, new Date('2026-07-15T21:00:00Z'))).toBe(false);
  });

  it('handles overnight and all-day venues at midnight', () => {
    const overnight = { ...venue, openingHour: 18, closingHour: 2 };
    expect(isVenueOpen(overnight, new Date('2026-01-15T05:00:00Z'))).toBe(true);
    expect(isVenueOpen(overnight, new Date('2026-01-15T07:00:00Z'))).toBe(
      false,
    );
    expect(
      isVenueOpen(
        { ...venue, openingHour: 0, closingHour: 24 },
        new Date('2026-01-15T05:00:00Z'),
      ),
    ).toBe(true);
  });

  it('reports unknown for invalid or ambiguous hours and invalid dates', () => {
    for (const hours of [
      { openingHour: 9, closingHour: 9 },
      { openingHour: -1, closingHour: 17 },
      { openingHour: 24, closingHour: 2 },
      { openingHour: 9, closingHour: 25 },
      { openingHour: NaN, closingHour: 17 },
    ])
      expect(isVenueOpen({ ...venue, ...hours })).toBeNull();
    expect(isVenueOpen(venue, new Date('invalid'))).toBeNull();
  });

  it('formats midnight, noon, and fractional hours', () => {
    expect(formatVenueHour(24)).toBe('12:00 AM');
    expect(formatVenueHour(12)).toBe('12:00 PM');
    expect(formatVenueHour(9.5)).toBe('9:30 AM');
  });

  it('encodes venue names and addresses safely in map queries', () => {
    const special = {
      ...venue,
      name: 'Food & Art #1',
      address: 'A/B, New York',
    };
    const url = new URL(getVenueMapUrl(special));
    expect(url.origin).toBe('https://www.google.com');
    expect(url.searchParams.get('query')).toBe('Food & Art #1 A/B, New York');
  });
});
