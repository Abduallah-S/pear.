import type { Category, Venue } from '../types/trip';
import type { OpeningInterval } from '../engine/scheduleConstraints';

export interface VenueDetails {
  // null means no verified recurring schedule (for example, ticketed jazz sets).
  weeklyHours: OpeningInterval[][] | null;
  sourceUrls: string[];
  checkedAt: string;
  requiresDate: boolean;
  notes: string;
  coordinateNote: string;
  costNote: string;
  // Manual planning restrictions from the existing source/access notes.
  manualNotBeforeMinutes?: number;
  manualClosure?: string;
}
export interface VenueCatalog {
  venues: Venue[];
  details: Record<string, VenueDetails>;
  hoursByVenue: Record<string, OpeningInterval[]>;
  planningHoursByVenue: Record<string, OpeningInterval[]>;
  eligibleVenues: Venue[];
}
const categories: Category[] = [
  'Food',
  'Art',
  'History',
  'Nature',
  'Architecture',
  'Nightlife',
];
const counts = [8, 8, 8, 6, 5, 5];
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function intervals(value: unknown): value is OpeningInterval[] {
  return (
    Array.isArray(value) &&
    value.every(
      (pair, index) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        pair.every(Number.isInteger) &&
        pair[0] >= 0 &&
        pair[0] < 1440 &&
        pair[1] > pair[0] &&
        pair[1] <= 2880 &&
        (index === 0 || value[index - 1][1] <= pair[0]),
    )
  );
}
/** Common operating-day hours; empty or closed days never gain inferred availability. */
export function commonWeeklyHours(
  weekly: OpeningInterval[][],
): OpeningInterval[] {
  return weekly.reduce<OpeningInterval[]>(
    (common, day) =>
      common.flatMap(([start, end]) =>
        day.flatMap(([open, close]): OpeningInterval[] =>
          Math.max(start, open) < Math.min(end, close)
            ? [[Math.max(start, open), Math.min(end, close)]]
            : [],
        ),
      ),
    [[0, 2880]],
  );
}
export function validateCatalog(
  rawVenues: unknown,
  rawDetails: unknown,
): VenueCatalog {
  if (
    !Array.isArray(rawVenues) ||
    rawVenues.length !== 40 ||
    !record(rawDetails)
  )
    throw new Error('Expected the 40-venue NYC catalog and companion details.');
  const ids = new Set<string>();
  for (const venue of rawVenues) {
    if (
      !record(venue) ||
      !['id', 'name', 'address', 'description'].every(
        (key) =>
          typeof venue[key] === 'string' && (venue[key] as string).trim(),
      ) ||
      typeof venue.id !== 'string' ||
      ids.has(venue.id) ||
      !categories.includes(venue.category as Category) ||
      typeof venue.lat !== 'number' ||
      venue.lat < 40.49 ||
      venue.lat > 40.92 ||
      typeof venue.lng !== 'number' ||
      venue.lng < -74.26 ||
      venue.lng > -73.69 ||
      !Number.isFinite(venue.lat) ||
      !Number.isFinite(venue.lng) ||
      !Number.isInteger(venue.dwellTimeMinutes) ||
      (venue.dwellTimeMinutes as number) <= 0 ||
      !['$', '$$', '$$$', '$$$$'].includes(venue.costTier as string) ||
      !['openingHour', 'closingHour'].every(
        (key) =>
          Number.isInteger(venue[key]) &&
          (venue[key] as number) >= 0 &&
          (venue[key] as number) <= 24,
      ) ||
      (venue.imageUrl !== undefined && typeof venue.imageUrl !== 'string')
    )
      throw new Error('Invalid or duplicate venue record.');
    ids.add(venue.id);
    const detail = rawDetails[venue.id];
    if (
      !record(detail) ||
      !(
        (detail.weeklyHours === null && detail.requiresDate === true) ||
        (Array.isArray(detail.weeklyHours) &&
          detail.weeklyHours.length === 7 &&
          detail.weeklyHours.every(intervals))
      ) ||
      !Array.isArray(detail.sourceUrls) ||
      !detail.sourceUrls.length ||
      !detail.sourceUrls.every(
        (url) => typeof url === 'string' && /^https:\/\//.test(url),
      ) ||
      typeof detail.checkedAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(detail.checkedAt) ||
      typeof detail.requiresDate !== 'boolean' ||
      (detail.manualNotBeforeMinutes !== undefined &&
        (!Number.isInteger(detail.manualNotBeforeMinutes) ||
          Number(detail.manualNotBeforeMinutes) < 0 ||
          Number(detail.manualNotBeforeMinutes) >= 1440)) ||
      (detail.manualClosure !== undefined &&
        (typeof detail.manualClosure !== 'string' ||
          !detail.manualClosure.trim())) ||
      !['notes', 'coordinateNote', 'costNote'].every(
        (key) => typeof detail[key] === 'string',
      )
    )
      throw new Error(`Missing or invalid details for ${venue.id}.`);
  }
  if (Object.keys(rawDetails).length !== ids.size)
    throw new Error('Catalog details must match venue IDs exactly.');
  const venues = rawVenues as Venue[];
  categories.forEach((category, index) => {
    if (
      venues.filter((venue) => venue.category === category).length !==
      counts[index]
    )
      throw new Error(`Incorrect ${category} count.`);
  });
  const details = rawDetails as unknown as Record<string, VenueDetails>;
  const hoursByVenue = Object.fromEntries(
    venues.map((venue) => {
      const detail = details[venue.id];
      // Whole-hour bounds agree with the existing venue modal.
      const hours =
        detail.requiresDate || !detail.weeklyHours
          ? []
          : commonWeeklyHours(detail.weeklyHours)
              .map(([start, end]): OpeningInterval => [
                Math.ceil(start / 60) * 60,
                Math.floor(end / 60) * 60,
              ])
              .filter(([start, end]) => start < end);
      return [venue.id, hours];
    }),
  );
  const planningHoursByVenue = Object.fromEntries(
    venues.map((venue) => {
      const fallbackHours: OpeningInterval[] = [
        [
          venue.openingHour * 60,
          (venue.closingHour < venue.openingHour
            ? venue.closingHour + 24
            : venue.closingHour) * 60,
        ],
      ];
      return [
        venue.id,
        hoursByVenue[venue.id].some(
          ([start, end]) => end - start >= venue.dwellTimeMinutes,
        )
          ? hoursByVenue[venue.id]
          : fallbackHours,
      ];
    }),
  );
  return {
    venues,
    details,
    hoursByVenue,
    planningHoursByVenue,
    eligibleVenues: venues.filter((venue) =>
      hoursByVenue[venue.id].some(
        ([start, end]) => end - start >= venue.dwellTimeMinutes,
      ),
    ),
  };
}
export async function loadVenueCatalog(
  fetcher: typeof fetch = fetch,
): Promise<VenueCatalog> {
  const base = import.meta.env.BASE_URL;
  const responses = await Promise.all([
    fetcher(`${base}data/nyc_venues.json`),
    fetcher(`${base}data/nyc_venue_details.json`),
  ]);
  if (responses.some((response) => !response.ok))
    throw new Error(
      'Could not load the local venue catalog. Retry after the app is cached.',
    );
  const [venues, details] = await Promise.all(
    responses.map((response) => response.json()),
  );
  return validateCatalog(venues, details);
}
