import { calculateDistanceMiles } from '../../engine/haversine';
import {
  generateTrip,
  permitsVenueRevisits,
  type GenerationContext,
} from '../../engine/scheduler';
import { SchedulingError } from '../../engine/schedulingError';
import type { Category, TripState, Venue } from '../../types/trip';
import { GEOAPIFY_CATEGORIES } from './categories';
import { isLiveVenue, normalizeDiscoveredVenue, sameVenue } from './liveVenue';
import { isInManhattan } from './nycBoundary';
import {
  commonReportedHours,
  reportedAvailability,
  reportedIntervals,
  withReportedOpeningHours,
  type VenueWithReportedHours,
} from './reportedHours';
import { fitsDestination, type SelectedItinerary } from './selectedItinerary';
import { PACE_ACTIVITY_TARGETS } from '../../engine/planningPolicy';
import {
  DINNER_WINDOW,
  fitsOpeningWindow,
  LUNCH_WINDOW,
  type OpeningInterval,
} from '../../engine/scheduleConstraints';
import { isCoordinate, MAX_GENERATION_RADIUS_METERS } from './nearbyArea';
import { tripDateAt } from '../storage/tripDates';
import type { Coordinates, NearbyQuery, PlaceDiscovery } from './types';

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

async function readLiveCategory(
  discovery: PlaceDiscovery,
  query: NearbyQuery & {
    area: Extract<NearbyQuery['area'], { kind: 'radius' }>;
  },
  fits: (point: Parameters<typeof fitsDestination>[1]) => boolean,
  curated: readonly Venue[],
  signal: AbortSignal,
) {
  const page = await discovery.searchNearby(query, signal);
  if (page.kind !== 'results') {
    if (page.kind === 'invalid-query' || page.kind === 'invalid-response')
      return { kind: 'unavailable' } as const;
    return { kind: page.kind };
  }
  const distance = (venue: Coordinates) =>
    calculateDistanceMiles(query.area.center, venue);
  const venues = page.places
    .flatMap((place) => {
      if (!fits(place) || distance(place) * 1609.344 > query.area.radiusMeters)
        return [];
      const venue = normalizeDiscoveredVenue(place, query.category, curated);
      return venue && isLiveVenue(venue) ? [venue] : [];
    })
    .sort(
      (a, b) =>
        distance(a) - distance(b) || (a.id < b.id ? -1 : Number(a.id > b.id)),
    );
  return { kind: 'results', venues, nextOffset: page.nextOffset } as const;
}

export async function prepareLiveCandidates(
  discovery: PlaceDiscovery,
  anchor: Coordinates,
  interests: readonly Category[],
  curated: readonly Venue[],
  signal: AbortSignal,
  dates?: { startDate: string; duration: TripState['durationDays'] },
): Promise<PreparedPool> {
  if (!isInManhattan(anchor)) return { kind: 'outside-manhattan' };
  const categories = (Object.keys(GEOAPIFY_CATEGORIES) as Category[]).filter(
    (category) => category === 'Food' || interests.includes(category),
  );
  const groups: Venue[][] = [];
  for (const category of categories) {
    if (signal.aborted) return { kind: 'aborted' };
    const page = await readLiveCategory(
      discovery,
      {
        category,
        restaurantsOnly: category === 'Food',
        area: { kind: 'radius', center: anchor, radiusMeters: RADIUS_METERS },
      },
      isInManhattan,
      curated,
      signal,
    );
    if (page.kind !== 'results') return page;
    groups.push(page.venues);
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
    const reported =
      dates && withReportedOpeningHours(venue, details.openingHours);
    if (interval)
      venues.push({
        ...(reported || venue),
        openingHour: interval.open / 60,
        closingHour: interval.close / 60,
        description:
          'Opening hours are provider-reported. Admission prices and ticket requirements have not been verified.',
      });
    else if (
      reported &&
      dates &&
      Array.from({ length: dates.duration }, (_, index) =>
        fitsOpeningWindow(
          reportedIntervals(
            reported.reportedOpeningHours,
            dates.startDate,
            index + 1,
          ),
          [540, 1260],
          venue.dwellTimeMinutes,
        ),
      ).some(Boolean)
    )
      venues.push(reported);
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
  startDate?: string,
) {
  const schedule = (
    venues: Venue[],
    hoursByDay?: GenerationContext['hoursByDay'],
  ) => {
    try {
      return generateTrip(venues, duration, pace, interests, {
        ...context,
        hoursByDay,
      });
    } catch (error) {
      if (!(error instanceof SchedulingError)) throw error;
      return undefined;
    }
  };

  const curatedTrip = schedule(curated);
  const hoursByDay =
    startDate &&
    Object.fromEntries(
      Array.from({ length: duration }, (_, index) => {
        const day = index + 1;
        const hours = { ...context.hoursByVenue };
        for (const venue of live) {
          const availability = reportedAvailability(venue, startDate, day);
          if (availability) hours[venue.id] = availability.intervals;
        }
        return [day, hours];
      }),
    );
  const expanded = live.length
    ? schedule([...curated, ...live], hoursByDay || undefined)
    : undefined;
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

interface WorldwideGenerationRequest {
  destination: SelectedItinerary['destination'];
  anchor: Coordinates;
  startDate?: string;
  duration: TripState['durationDays'];
  pace: TripState['pacing'];
  interests: Category[];
  knownVenues?: readonly Venue[];
}

type ProviderFailure = Exclude<
  Awaited<ReturnType<PlaceDiscovery['placeHours']>>['kind'],
  'details'
>;
type WorldwideFailure =
  | ProviderFailure
  | 'invalid-destination'
  | 'insufficient-coverage'
  | 'missing-hours'
  | 'infeasible'
  | 'search-limit';
interface RequestCounts {
  places: number;
  details: number;
}
type WorldwideResult =
  | { kind: WorldwideFailure; requests: RequestCounts; eligibleVenues: number }
  | {
      kind: 'generated';
      trip: SelectedItinerary;
      requests: RequestCounts;
      eligibleVenues: number;
    };

const WORLDWIDE_DETAILS_LIMIT = 60;
const MAX_IN_FLIGHT = 3;

type Slot = { day: number; role: 'activity' | 'lunch' | 'dinner' };

function coversSlots(choices: readonly string[][]) {
  const assigned = new Map<string, number>();
  function assign(slot: number, visited: Set<string>): boolean {
    for (const id of choices[slot]) {
      if (visited.has(id)) continue;
      visited.add(id);
      const previous = assigned.get(id);
      if (previous === undefined || assign(previous, visited)) {
        assigned.set(id, slot);
        return true;
      }
    }
    return false;
  }
  return choices.every((_, slot) => assign(slot, new Set()));
}

/** Counts requests issued by this attempt, including unsuccessful pages and details. */
export async function generateWorldwideTrip(
  discovery: PlaceDiscovery,
  request: WorldwideGenerationRequest,
  signal: AbortSignal,
  identity: Pick<GenerationContext, 'tripId' | 'timestamp'> = {},
): Promise<WorldwideResult> {
  const { destination, anchor, duration, pace, interests, startDate } = request;
  const requests: RequestCounts = { places: 0, details: 0 };
  const venues: VenueWithReportedHours[] = [];
  const failure = (kind: WorldwideFailure): WorldwideResult => ({
    kind,
    requests,
    eligibleVenues: venues.length,
  });
  if (signal.aborted) return failure('aborted');
  if (
    !destination.countryCode ||
    !isCoordinate(anchor.lat, anchor.lng) ||
    !isCoordinate(destination.lat, destination.lng) ||
    !fitsDestination(destination, anchor) ||
    (startDate && !tripDateAt(startDate, duration - 1))
  )
    return failure('invalid-destination');

  const activities = PACE_ACTIVITY_TARGETS[pace];
  const perDay = activities + 2;
  const slots = Array.from({ length: duration }, (_, index): Slot[] => {
    const day = index + 1;
    return [
      { day, role: 'lunch' },
      { day, role: 'dinner' },
      ...Array.from({ length: activities }, (): Slot => ({
        day,
        role: 'activity',
      })),
    ];
  }).flat();
  const radiusMeters =
    duration <= 2
      ? RADIUS_METERS
      : duration <= 4
        ? 3000
        : MAX_GENERATION_RADIUS_METERS;
  const area = { kind: 'radius', center: anchor, radiusMeters } as const;
  const categories = [...new Set<Category>(['Food', ...interests])];
  const groups = categories.map((category) => ({
    category,
    queue: [] as Venue[],
    nextOffset: 0 as number | null,
  }));
  const seen: Venue[] = [];
  const knownHours = new Map(
    (request.knownVenues ?? []).flatMap((venue) =>
      'reportedOpeningHours' in venue &&
      typeof venue.reportedOpeningHours === 'string'
        ? [[venue.id, venue.reportedOpeningHours] as const]
        : [],
    ),
  );
  const choices = slots.map((): string[] => []);
  const hoursByDay: Record<
    number,
    Record<string, OpeningInterval[]>
  > = Object.fromEntries(
    Array.from({ length: duration }, (_, index) => [index + 1, {}]),
  );
  let cursor = 0;
  let hoursRejected = 0;
  let providerFailure: ProviderFailure | undefined;
  let scheduleFailure: 'search-limit' | 'infeasible' | undefined;
  let scheduledAt = 0;
  let pages = 0;

  function schedule(allowRevisits: boolean): WorldwideResult | undefined {
    scheduledAt = venues.length;
    try {
      const trip = generateTrip(venues, duration, pace, interests, {
        ...identity,
        hoursByDay,
        allowRevisits,
      });
      return {
        kind: 'generated',
        trip: {
          ...trip,
          city: destination.label,
          destination,
          planningMode: 'automatic',
          ...(startDate && { startDate }),
        },
        requests,
        eligibleVenues: venues.length,
      };
    } catch (error) {
      if (!(error instanceof SchedulingError)) throw error;
      scheduleFailure = error.reason ?? scheduleFailure ?? 'infeasible';
    }
  }

  function addVenue(venue: VenueWithReportedHours) {
    for (let day = 1; day <= duration; day++) {
      hoursByDay[day][venue.id] = reportedIntervals(
        venue.reportedOpeningHours,
        startDate,
        day,
      );
    }
    let eligible = false;
    slots.forEach(({ day, role }, index) => {
      const relevant =
        role === 'activity'
          ? interests.includes(venue.category)
          : venue.category === 'Food';
      const window =
        role === 'lunch'
          ? LUNCH_WINDOW
          : role === 'dinner'
            ? DINNER_WINDOW
            : ([540, 1260] as OpeningInterval);
      if (
        relevant &&
        fitsOpeningWindow(
          hoursByDay[day][venue.id],
          window,
          venue.dwellTimeMinutes,
        )
      ) {
        choices[index].push(venue.id);
        eligible = true;
      }
    });
    if (eligible) venues.push(venue);
    else hoursRejected++;
  }

  while (requests.details < WORLDWIDE_DETAILS_LIMIT && !signal.aborted) {
    const batch: Venue[] = [];
    while (
      batch.length < MAX_IN_FLIGHT &&
      requests.details + batch.length < WORLDWIDE_DETAILS_LIMIT &&
      groups.some((group) => group.queue.length)
    ) {
      const venue = groups[cursor].queue.shift();
      cursor = (cursor + 1) % groups.length;
      if (!venue || seen.some((existing) => sameVenue(existing, venue)))
        continue;
      seen.push(venue);
      batch.push(venue);
    }
    if (!batch.length) {
      if (pages >= 2) break;
      pages++;
      // A second round fetches only categories with another provider page.
      for (let index = 0; index < groups.length; index += MAX_IN_FLIGHT) {
        const pending = groups
          .slice(index, index + MAX_IN_FLIGHT)
          .filter((group) => group.nextOffset !== null);
        requests.places += pending.length;
        const results = await Promise.all(
          pending.map((group) =>
            readLiveCategory(
              discovery,
              {
                area,
                category: group.category,
                offset: group.nextOffset ?? 0,
                restaurantsOnly: group.category === 'Food',
                purpose: 'generation',
              },
              (place) => fitsDestination(destination, place),
              [],
              signal,
            ),
          ),
        );
        for (const [position, page] of results.entries()) {
          if (page.kind !== 'results')
            return failure(signal.aborted ? 'aborted' : page.kind);
          const group = pending[position];
          group.nextOffset = page.nextOffset;
          group.queue = page.venues;
        }
      }
      // Give restaurant matches priority over the same ID in another category.
      const food = groups[0].queue;
      for (const group of groups.slice(1)) {
        group.queue = group.queue.filter(
          (venue) => !food.some((restaurant) => sameVenue(restaurant, venue)),
        );
      }
      continue;
    }
    const results = await Promise.all(
      batch.map((venue) => {
        const openingHours = knownHours.get(venue.id);
        if (openingHours) return { kind: 'details', openingHours } as const;
        requests.details++;
        return discovery.placeHours(venue.id.slice('geoapify:'.length), signal);
      }),
    );
    for (const [index, result] of results.entries()) {
      if (result.kind !== 'details') {
        if (result.kind !== 'timed-out' && result.kind !== 'unavailable')
          return failure(result.kind);
        providerFailure = result.kind;
        continue;
      }
      const venue = withReportedOpeningHours(batch[index], result.openingHours);
      if (venue) addVenue(venue);
      else hoursRejected++;
    }
    // Try as soon as all distinct roles can be covered, with bounded refills if routing fails.
    if (
      !signal.aborted &&
      (scheduledAt === 0 || venues.length - scheduledAt >= 6) &&
      venues.length >= slots.length &&
      coversSlots(choices)
    ) {
      const result = schedule(false);
      if (result) return result;
    }
  }

  if (signal.aborted) return failure('aborted');
  const uniqueCoverage = coversSlots(choices);
  const revisitCoverage =
    permitsVenueRevisits(pace, duration) &&
    Array.from({ length: duration }, (_, index) =>
      coversSlots(choices.slice(index * perDay, (index + 1) * perDay)),
    ).every(Boolean);
  if ((uniqueCoverage && scheduledAt !== venues.length) || revisitCoverage) {
    const result = schedule(revisitCoverage);
    if (result) return result;
  }
  return failure(
    scheduleFailure ??
      providerFailure ??
      (hoursRejected ? 'missing-hours' : 'insufficient-coverage'),
  );
}
