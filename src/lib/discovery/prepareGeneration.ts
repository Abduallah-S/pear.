import { calculateDistanceMiles } from '../../engine/haversine';
import { generateTrip, type GenerationContext } from '../../engine/scheduler';
import { SchedulingError } from '../../engine/schedulingError';
import type { Category, TripState, Venue } from '../../types/trip';
import { GEOAPIFY_CATEGORIES } from './categories';
import { isLiveVenue, normalizeDiscoveredVenue, sameVenue } from './liveVenue';
import { isInManhattan } from './nycBoundary';
import { commonReportedHours } from './reportedHours';
import type { Coordinates, PlaceDiscovery } from './types';

export const DEFAULT_GENERATION_ANCHOR = { lat: 40.741, lng: -73.986 };
export const LIVE_DETAIL_LIMIT = 12;
const RADIUS_METERS = 1800;

type PreparedPool =
  | { kind: 'ready'; venues: Venue[] }
  | {
      kind:
        | 'aborted'
        | 'missing-key'
        | 'rate-limited'
        | 'timed-out'
        | 'unavailable'
        | 'unauthorized'
        | 'outside-manhattan';
    };

export async function prepareLiveCandidates(
  discovery: PlaceDiscovery,
  anchor: Coordinates,
  interests: readonly Category[],
  curated: readonly Venue[],
  signal: AbortSignal,
): Promise<PreparedPool> {
  if (!isInManhattan(anchor)) return { kind: 'outside-manhattan' };
  const categories = (Object.keys(GEOAPIFY_CATEGORIES) as Category[]).filter(
    (category) => category === 'Food' || interests.includes(category),
  );
  const groups: Venue[][] = [];
  for (const category of categories) {
    if (signal.aborted) return { kind: 'aborted' };
    const page = await discovery.searchNearby(
      {
        category,
        restaurantsOnly: category === 'Food',
        area: { kind: 'radius', center: anchor, radiusMeters: RADIUS_METERS },
      },
      signal,
    );
    if (page.kind !== 'results')
      return {
        kind:
          page.kind === 'invalid-query' || page.kind === 'invalid-response'
            ? 'unavailable'
            : page.kind,
      };
    const distance = (venue: Venue) => calculateDistanceMiles(anchor, venue);
    groups.push(
      page.places
        .flatMap((place) => {
          if (!isInManhattan(place)) return [];
          const venue = normalizeDiscoveredVenue(place, category, curated);
          return venue &&
            isLiveVenue(venue) &&
            distance(venue) * 1609.344 <= RADIUS_METERS
            ? [venue]
            : [];
        })
        .sort(
          (a, b) =>
            distance(a) - distance(b) ||
            (a.id < b.id ? -1 : Number(a.id > b.id)),
        ),
    );
  }

  const shortlist: Venue[] = [];
  while (
    shortlist.length < LIVE_DETAIL_LIMIT &&
    groups.some((group) => group.length)
  ) {
    for (const group of groups) {
      let candidate = group.shift();
      while (
        candidate &&
        shortlist.some((venue) => sameVenue(venue, candidate!))
      )
        candidate = group.shift();
      if (candidate) shortlist.push(candidate);
      if (shortlist.length === LIVE_DETAIL_LIMIT) break;
    }
  }

  const venues: Venue[] = [];
  for (const venue of shortlist) {
    if (signal.aborted) return { kind: 'aborted' };
    const details = await discovery.placeHours(
      venue.id.slice('geoapify:'.length),
      signal,
    );
    if (details.kind !== 'details') return details;
    const interval = commonReportedHours(details.openingHours ?? '')
      .map(([open, close]) => ({
        open,
        close,
        usable: Math.min(close, 1260) - Math.max(open, 540),
      }))
      .filter(({ usable }) => usable >= venue.dwellTimeMinutes)
      .sort((a, b) => b.usable - a.usable || a.open - b.open)[0];
    if (interval)
      venues.push({
        ...venue,
        openingHour: interval.open / 60,
        closingHour: interval.close / 60,
        description:
          'Opening hours are provider-reported. Admission prices and ticket requirements have not been verified.',
      });
  }
  return { kind: 'ready', venues };
}

export function generateFromLivePool(
  curated: Venue[],
  live: Venue[],
  duration: TripState['durationDays'],
  pace: TripState['pacing'],
  interests: Category[],
  context: GenerationContext,
) {
  const schedule = (venues: Venue[]) => {
    try {
      return generateTrip(venues, duration, pace, interests, context);
    } catch (error) {
      if (!(error instanceof SchedulingError)) throw error;
      return undefined;
    }
  };

  const curatedTrip = schedule(curated);
  const expanded = live.length ? schedule([...curated, ...live]) : undefined;
  if (
    expanded?.days.some((day) =>
      day.stops.some((stop) => isLiveVenue(stop.venue)),
    )
  ) {
    const activities = (trip: TripState) =>
      trip.days.reduce(
        (total, day) =>
          total + day.stops.filter((stop) => !stop.isMealSlot).length,
        0,
      );
    const walking = (trip: TripState) =>
      trip.days.reduce((total, day) => total + day.totalWalkingMiles, 0);
    if (
      !curatedTrip ||
      activities(expanded) > activities(curatedTrip) ||
      (activities(expanded) === activities(curatedTrip) &&
        walking(expanded) <= walking(curatedTrip))
    )
      return { trip: expanded, usedLive: true };
  }
  return { trip: curatedTrip, usedLive: false };
}
