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
import {
  compareItineraryQuality,
  coversDailySlots,
  coversSlots,
  itineraryQuality,
} from './generationEvaluation';
import { isInManhattan } from './nycBoundary';
import {
  commonReportedHours,
  freshReportedHours,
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
import type {
  Coordinates,
  DiscoveryLookup,
  NearbyQuery,
  PlaceDiscovery,
  ReportedPlaceHours,
} from './types';

export const DEFAULT_GENERATION_ANCHOR = { lat: 40.741, lng: -73.986 };
export const LIVE_DETAIL_LIMIT = 12;
const RADIUS_METERS = 1800;

type PreparedPool =
  | { kind: 'ready'; venues: Venue[] }
  | {
      kind:
        | 'aborted'
        | 'missing-key'
        | 'timed-out'
        | 'unavailable'
        | 'unauthorized'
        | 'outside-manhattan';
    }
  | { kind: 'rate-limited'; retryAt?: number };

interface LiveCandidate {
  venue: Venue;
  openingHours?: string;
  hoursExpireAt?: number;
}

async function readLiveCategory(
  discovery: PlaceDiscovery,
  query: NearbyQuery & {
    area: Extract<NearbyQuery['area'], { kind: 'radius' }>;
  },
  fits: (point: Parameters<typeof fitsDestination>[1]) => boolean,
  curated: readonly Venue[],
  signal: AbortSignal,
  observe?: DiscoveryLookup,
) {
  const page = await discovery.searchNearby(query, signal, observe);
  if (page.kind !== 'results') {
    if (page.kind === 'invalid-query' || page.kind === 'invalid-response')
      return { kind: 'unavailable' } as const;
    return page.kind === 'rate-limited' ? page : { kind: page.kind };
  }
  const distance = (venue: Coordinates) =>
    calculateDistanceMiles(query.area.center, venue);
  const candidates = page.places
    .flatMap((place) => {
      if (!fits(place) || distance(place) * 1609.344 > query.area.radiusMeters)
        return [];
      const venue = normalizeDiscoveredVenue(place, query.category, curated);
      return venue && isLiveVenue(venue)
        ? [
            {
              venue,
              openingHours: place.openingHours,
              hoursExpireAt: place.hoursExpireAt,
            },
          ]
        : [];
    })
    .sort(
      ({ venue: a }, { venue: b }) =>
        distance(a) - distance(b) || (a.id < b.id ? -1 : Number(a.id > b.id)),
    );
  return { kind: 'results', candidates, nextOffset: page.nextOffset } as const;
}

export async function prepareLiveCandidates(
  discovery: PlaceDiscovery,
  anchor: Coordinates,
  interests: readonly Category[],
  curated: readonly Venue[],
  signal: AbortSignal,
  dates?: { startDate: string; duration: TripState['durationDays'] },
  onCheckHours?: () => void,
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
    if (page.kind !== 'results') return { kind: page.kind };
    groups.push(page.candidates.map(({ venue }) => venue));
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
  if (shortlist.length) onCheckHours?.();
  for (const venue of shortlist) {
    if (signal.aborted) return { kind: 'aborted' };
    const details = await discovery.placeHours(
      venue.id.slice('geoapify:'.length),
      signal,
    );
    if (details.kind !== 'details') return details;
    const detailedVenue = details.description
      ? { ...venue, description: details.description }
      : venue;
    const interval = commonReportedHours(details.openingHours ?? '')
      .map(([open, close]) => ({
        open,
        close,
        usable: Math.min(close, 1260) - Math.max(open, 540),
      }))
      .filter(({ usable }) => usable >= venue.dwellTimeMinutes)
      .sort((a, b) => b.usable - a.usable || a.open - b.open)[0];
    const reported =
      dates &&
      withReportedOpeningHours(
        detailedVenue,
        details.openingHours,
        details.hoursExpireAt,
        details.description,
      );
    if (interval)
      venues.push({
        ...(reported || detailedVenue),
        openingHour: interval.open / 60,
        closingHour: interval.close / 60,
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
  onProgress?: (progress: WorldwideGenerationProgress) => void;
}

export interface WorldwideGenerationProgress {
  stage: 'searching' | 'checking-hours' | 'building' | 'retrying' | 'expanding';
  category?: Category;
  eligibleVenues: number;
  checkedVenues: number;
}

type ProviderFailure = Exclude<
  Awaited<ReturnType<PlaceDiscovery['placeHours']>>['kind'],
  'details'
>;
type WorldwideFailure =
  | ProviderFailure
  | 'invalid-destination'
  | 'generation-timeout'
  | 'partial-provider-failure'
  | 'credit-limit'
  | 'insufficient-coverage'
  | 'missing-hours'
  | 'infeasible'
  | 'search-limit';
interface RequestCounts {
  places: number;
  details: number;
}
interface GenerationMeasurements {
  estimatedCredits: number;
  failedPlaces: number;
  failedDetails: number;
  retriedPlaces: number;
  expandedPlaces: number;
  schedulerRuns: number;
  schedulerMs: number;
  cacheHits: number;
  cachedDetails: number;
  detailsEligible: number;
  cacheMisses: number;
  coalesced: number;
  dispatchedPlaces: number;
  dispatchedDetails: number;
  eligibleByCategory: Partial<Record<Category, number>>;
  incompleteCategories: Category[];
  retryAt?: number;
}

type SearchEnd =
  | 'finished'
  | 'quality-target-met'
  | 'diminishing-returns'
  | 'generation-timeout'
  | 'rate-limited'
  | 'credit-limit'
  | 'provider-incomplete'
  | 'search-limit';

type WorldwideResult = { measurements: GenerationMeasurements } & (
  | { kind: WorldwideFailure; requests: RequestCounts; eligibleVenues: number }
  | {
      kind: 'generated';
      trip: SelectedItinerary;
      requests: RequestCounts;
      eligibleVenues: number;
      unrepresentedInterests: Category[];
      repeats: number;
      searchEnd: SearchEnd;
    }
);

const WORLDWIDE_DETAILS_LIMIT = 60;
const WORLDWIDE_PLACES_LIMIT = 12;
// Reserve the observed Details cost until account metering confirms a lower price.
const DETAILS_CREDITS = 2;
const MAX_IN_FLIGHT = 3;
const CACHE_READ_BATCH_SIZE = 12;
const MAX_SCHEDULER_RUNS = 4;
const DRY_DETAILS_BATCHES = 2;
const WORLDWIDE_TIMEOUT_MS = 45_000;

type Slot = { day: number; role: 'activity' | 'lunch' | 'dinner' };

/** Counts requests issued by this attempt, including unsuccessful pages and details. */
export async function generateWorldwideTrip(
  discovery: PlaceDiscovery,
  request: WorldwideGenerationRequest,
  cancellation: AbortSignal,
  identity: Pick<GenerationContext, 'tripId' | 'timestamp'> = {},
): Promise<WorldwideResult> {
  const {
    destination,
    anchor,
    duration,
    pace,
    interests,
    startDate,
    onProgress,
  } = request;
  const signal = AbortSignal.any([
    cancellation,
    AbortSignal.timeout(WORLDWIDE_TIMEOUT_MS),
  ]);
  const deadline = performance.now() + WORLDWIDE_TIMEOUT_MS;
  const expired = () => signal.aborted || performance.now() >= deadline;
  const requests: RequestCounts = { places: 0, details: 0 };
  const venues: VenueWithReportedHours[] = [];
  const measurements: GenerationMeasurements = {
    estimatedCredits: 0,
    failedPlaces: 0,
    failedDetails: 0,
    retriedPlaces: 0,
    expandedPlaces: 0,
    schedulerRuns: 0,
    schedulerMs: 0,
    cacheHits: 0,
    cachedDetails: 0,
    detailsEligible: 0,
    cacheMisses: 0,
    coalesced: 0,
    dispatchedPlaces: 0,
    dispatchedDetails: 0,
    eligibleByCategory: {},
    incompleteCategories: [],
  };
  const observe =
    (endpoint: 'places' | 'details'): DiscoveryLookup =>
    (outcome) => {
      if (outcome === 'cache-hit' || outcome === 'coalesced') {
        measurements.estimatedCredits -=
          endpoint === 'places' ? 1 : DETAILS_CREDITS;
        if (outcome === 'cache-hit') measurements.cacheHits++;
        else measurements.coalesced++;
      } else if (outcome === 'cache-miss') {
        measurements.cacheMisses++;
      } else if (endpoint === 'places') {
        measurements.dispatchedPlaces++;
      } else {
        measurements.dispatchedDetails++;
      }
    };
  const failure = (kind: WorldwideFailure): WorldwideResult => ({
    kind: cancellation.aborted
      ? 'aborted'
      : expired()
        ? 'generation-timeout'
        : kind,
    requests,
    measurements,
    eligibleVenues: venues.length,
  });
  if (expired()) return failure('aborted');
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
  // Cover the unique stop target, with three extra candidates per planned day
  // for candidates whose reported hours or routes do not fit.
  const detailAllowance = Math.min(
    WORLDWIDE_DETAILS_LIMIT,
    duration * (perDay + 3),
  );
  const creditLimit =
    WORLDWIDE_PLACES_LIMIT + detailAllowance * DETAILS_CREDITS;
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
    queue: [] as LiveCandidate[],
    nextOffset: 0 as number | null,
    failedQuery: undefined as ReturnType<typeof queryFor> | undefined,
    expanded: false,
    retried: false,
  }));
  const seen: Venue[] = [];
  const attemptedDetails: Venue[] = [];
  const cacheChecked = new Set<string>();
  const knownHours = new Map(
    (request.knownVenues ?? []).flatMap((venue) => {
      const known = freshReportedHours(venue);
      return known ? [[venue.id, known] as const] : [];
    }),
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
  let successfulPages = 0;
  let blocked = false;
  let budgetExhausted = false;
  let providerFailure: ProviderFailure | undefined;
  let scheduleFailure: 'search-limit' | 'infeasible' | undefined;
  let lastScheduledAt = 0;
  let lastScheduledCategories = new Set<Category>();
  let triedUniqueCoverage = false;
  let evaluationLimited = false;
  let best:
    | { trip: SelectedItinerary; quality: ReturnType<typeof itineraryQuality> }
    | undefined;
  let pages = 0;
  let dryBatches = 0;
  let usedFinalProbe = false;
  const refillCandidates = new Set<string>();
  let foundInlineHours = false;
  let checkedVenues = 0;
  const report = (
    stage: WorldwideGenerationProgress['stage'],
    category?: Category,
  ) =>
    onProgress?.({
      stage,
      category,
      eligibleVenues: venues.length,
      checkedVenues,
    });

  async function schedule(uniqueCoverage: boolean) {
    report('building');
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (expired()) return;
    lastScheduledAt = venues.length;
    lastScheduledCategories = new Set(venues.map(({ category }) => category));
    triedUniqueCoverage ||= uniqueCoverage;
    const began = performance.now();
    measurements.schedulerRuns++;
    try {
      const trip = generateTrip(venues, duration, pace, interests, {
        ...identity,
        hoursByDay,
        allowRevisits: uniqueCoverage ? undefined : 'only',
        preferInterestVariety: true,
      });
      if (expired()) return;
      const quality = itineraryQuality(trip, interests);
      if (!best || compareItineraryQuality(quality, best.quality) < 0) {
        best = {
          trip: {
            ...trip,
            city: destination.label,
            destination,
            planningMode: 'automatic',
            ...(startDate && { startDate }),
          },
          quality,
        };
      }
    } catch (error) {
      if (!(error instanceof SchedulingError)) throw error;
      scheduleFailure = error.reason ?? scheduleFailure ?? 'infeasible';
    } finally {
      measurements.schedulerMs += performance.now() - began;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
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
          role === 'activity'
            ? venue.dwellTimeMinutes
            : Math.max(60, venue.dwellTimeMinutes),
        )
      ) {
        choices[index].push(venue.id);
        eligible = true;
      }
    });
    if (eligible) {
      venues.push(venue);
      measurements.eligibleByCategory[venue.category] =
        (measurements.eligibleByCategory[venue.category] ?? 0) + 1;
    } else hoursRejected++;
  }

  type CategoryGroup = (typeof groups)[number];
  function noteFailure(kind: ProviderFailure) {
    if (kind === 'aborted') return;
    if (
      kind === 'missing-key' ||
      kind === 'unauthorized' ||
      kind === 'rate-limited'
    ) {
      if (!blocked || kind === 'rate-limited') providerFailure = kind;
      blocked = true;
    } else if (!providerFailure) providerFailure = kind;
  }

  function queryFor(
    group: { category: Category },
    offset: number,
    radius = radiusMeters,
  ) {
    return {
      area: { ...area, radiusMeters: radius },
      category: group.category,
      offset,
      restaurantsOnly: group.category === 'Food',
      purpose: 'generation',
    } as const;
  }

  async function readPages(
    pending: { group: CategoryGroup; query: ReturnType<typeof queryFor> }[],
  ) {
    const remaining = Math.min(
      WORLDWIDE_PLACES_LIMIT - requests.places,
      creditLimit - measurements.estimatedCredits,
    );
    if (pending.length > remaining) budgetExhausted = true;
    const batch = pending.slice(0, remaining);
    if (!batch.length || expired() || blocked) return;
    requests.places += batch.length;
    measurements.estimatedCredits += batch.length;
    const results = await Promise.all(
      batch.map(({ query }) =>
        readLiveCategory(
          discovery,
          query,
          (place) => fitsDestination(destination, place),
          [],
          signal,
          observe('places'),
        ),
      ),
    );
    results.forEach((page, index) => {
      const { group, query } = batch[index];
      if (page.kind === 'results') {
        successfulPages++;
        group.nextOffset =
          query.area.radiusMeters === radiusMeters ? page.nextOffset : null;
        group.failedQuery = undefined;
        if (dryBatches >= DRY_DETAILS_BATCHES) {
          const queued = new Set(group.queue.map(({ venue }) => venue.id));
          for (const { venue } of page.candidates) {
            if (!queued.has(venue.id)) refillCandidates.add(venue.id);
          }
        }
        group.queue.push(...page.candidates);
        return;
      }
      measurements.failedPlaces++;
      group.nextOffset = null;
      group.failedQuery = query;
      if (page.kind === 'rate-limited' && 'retryAt' in page)
        measurements.retryAt = page.retryAt;
      noteFailure(page.kind);
    });
    measurements.incompleteCategories = groups
      .filter(({ failedQuery }) => failedQuery)
      .map(({ category }) => category);
  }

  async function trySchedule(final = false) {
    if (expired() || venues.length === lastScheduledAt) return;
    const uniqueCoverage =
      venues.length >= slots.length && coversSlots(choices);
    const newlyUnique = uniqueCoverage && !triedUniqueCoverage;
    const newInterest = best?.quality.unrepresentedInterests.some(
      (category) =>
        measurements.eligibleByCategory[category] &&
        !lastScheduledCategories.has(category),
    );
    if (
      !final &&
      !newlyUnique &&
      !newInterest &&
      lastScheduledAt &&
      venues.length - lastScheduledAt < 6
    )
      return;
    if (
      !uniqueCoverage &&
      !(
        permitsVenueRevisits(pace, duration) &&
        coversDailySlots(choices, perDay)
      )
    )
      return;
    const limit =
      final || newlyUnique ? MAX_SCHEDULER_RUNS : MAX_SCHEDULER_RUNS - 1;
    if (measurements.schedulerRuns >= limit) {
      evaluationLimited = measurements.schedulerRuns >= MAX_SCHEDULER_RUNS;
      return;
    }
    await schedule(uniqueCoverage);
  }

  const qualityTargetMet = () =>
    best &&
    best.quality.distinctVenues === slots.length &&
    interests.length - best.quality.unrepresentedInterests.length >=
      Math.min(interests.length, duration * activities);

  const canSearch = () =>
    requests.places < WORLDWIDE_PLACES_LIMIT &&
    measurements.estimatedCredits < creditLimit;

  function acceptDetails(venue: Venue, details: ReportedPlaceHours) {
    if (
      details.hoursExpireAt !== undefined &&
      details.hoursExpireAt <= Date.now()
    )
      return;
    const reported = withReportedOpeningHours(
      venue,
      details.openingHours,
      details.hoursExpireAt,
      details.description,
    );
    if (!reported) {
      hoursRejected++;
      return;
    }
    const before = venues.length;
    seen.push(venue);
    addVenue(reported);
    measurements.detailsEligible += venues.length - before;
  }

  async function readQueuedCache() {
    const read = discovery.readCachedPlaceHours?.bind(discovery);
    if (!read || expired()) return;
    const pending: string[] = [];
    for (const { queue } of groups) {
      for (const { venue } of queue) {
        if (!cacheChecked.has(venue.id)) {
          pending.push(venue.id);
          cacheChecked.add(venue.id);
        }
      }
    }
    const cached = new Map<string, ReportedPlaceHours>();
    for (
      let index = 0;
      index < pending.length;
      index += CACHE_READ_BATCH_SIZE
    ) {
      await Promise.all(
        pending.slice(index, index + CACHE_READ_BATCH_SIZE).map(async (id) => {
          const details = await read(id.slice('geoapify:'.length), signal);
          if (details) cached.set(id, details);
        }),
      );
      if (expired()) return;
    }
    const previousHits = measurements.cachedDetails;
    const before = venues.length;
    for (const group of groups) {
      group.queue = group.queue.filter(({ venue }) => {
        if (
          seen.some((current) => sameVenue(current, venue)) ||
          attemptedDetails.some((current) => sameVenue(current, venue))
        )
          return false;
        const details = cached.get(venue.id);
        if (
          !details ||
          (details.hoursExpireAt !== undefined &&
            details.hoursExpireAt <= Date.now())
        )
          return true;
        attemptedDetails.push(venue);
        measurements.cachedDetails++;
        measurements.cacheHits++;
        checkedVenues++;
        acceptDetails(venue, details);
        return false;
      });
    }
    if (venues.length > before) dryBatches = 0;
    else if (
      best &&
      measurements.cachedDetails - previousHits >=
        MAX_IN_FLIGHT * DRY_DETAILS_BATCHES
    )
      dryBatches = Math.max(dryBatches, DRY_DETAILS_BATCHES);
  }

  const missingMealCoverage = () => !coversDailySlots(choices, perDay, 2);

  function canImprove(category: Category) {
    if (!best) return true;
    return (
      (category === 'Food' && best.quality.mealRevisits > 0) ||
      (interests.includes(category) &&
        (best.quality.activityRevisits > 0 ||
          best.quality.unrepresentedInterests.includes(category)))
    );
  }

  async function recover() {
    const missingMeals = missingMealCoverage();
    const thinMeals =
      missingMeals ||
      venues.filter(({ category }) => category === 'Food').length <
        duration * 2;
    const thinActivities =
      venues.filter(({ category }) => interests.includes(category)).length <
      duration * activities;
    const failed = groups.find(
      ({ category, failedQuery, retried }) =>
        failedQuery && !retried && (category === 'Food' || !missingMeals),
    );
    const nextPage = groups.find(
      ({ category, retried, nextOffset }) =>
        nextOffset !== null &&
        (retried ||
          (dryBatches >= DRY_DETAILS_BATCHES &&
            canImprove(category) &&
            (category === 'Food' || !missingMeals))),
    );
    const expansion =
      !best && radiusMeters < MAX_GENERATION_RADIUS_METERS
        ? groups.find(
            ({ category, expanded, failedQuery }) =>
              !expanded &&
              !failedQuery &&
              (category === 'Food'
                ? thinMeals
                : !missingMeals && thinActivities),
          )
        : undefined;

    if (!canSearch()) {
      budgetExhausted ||= Boolean(failed || nextPage || expansion);
      return false;
    }
    if (failed?.failedQuery) {
      report('retrying', failed.category);
      if (expired()) return false;
      failed.retried = true;
      measurements.retriedPlaces++;
      await readPages([{ group: failed, query: failed.failedQuery }]);
      return true;
    }
    if (nextPage?.nextOffset != null) {
      report('searching');
      await readPages([
        { group: nextPage, query: queryFor(nextPage, nextPage.nextOffset) },
      ]);
      return true;
    }
    if (expansion) {
      report('expanding', expansion.category);
      if (expired()) return false;
      expansion.expanded = true;
      measurements.expandedPlaces++;
      await readPages([
        {
          group: expansion,
          query: queryFor(expansion, 0, MAX_GENERATION_RADIUS_METERS),
        },
      ]);
      return true;
    }
    return false;
  }

  while (!expired() && !qualityTargetMet() && !evaluationLimited) {
    const batch: Venue[] = [];
    const possibleMeals =
      venues.filter(({ category }) => category === 'Food').length +
      groups[0].queue.length;
    const possibleActivities =
      venues.filter(({ category }) => interests.includes(category)).length +
      groups
        .filter(({ category }) => interests.includes(category))
        .reduce((count, { queue }) => count + queue.length, 0);
    const enrichable = possibleMeals >= 2 && possibleActivities >= activities;
    const priority = missingMealCoverage()
      ? groups[0]
      : groups.find(
          ({ category, queue }) =>
            queue.length > 0 &&
            best?.quality.unrepresentedInterests.includes(category),
        );
    const detailIndex = ({ category, queue }: CategoryGroup) =>
      canImprove(category)
        ? queue.findIndex(
            ({ venue }) =>
              dryBatches < DRY_DETAILS_BATCHES ||
              refillCandidates.has(venue.id),
          )
        : -1;
    while (
      enrichable &&
      !blocked &&
      !((foundInlineHours || best) && pages === 1) &&
      batch.length < MAX_IN_FLIGHT &&
      requests.details + batch.length < WORLDWIDE_DETAILS_LIMIT &&
      measurements.estimatedCredits + (batch.length + 1) * DETAILS_CREDITS <=
        detailAllowance * DETAILS_CREDITS + requests.places &&
      measurements.estimatedCredits + (batch.length + 1) * DETAILS_CREDITS <=
        creditLimit &&
      groups.some((group) => detailIndex(group) >= 0)
    ) {
      const preferPriority =
        !batch.length && priority && detailIndex(priority) >= 0;
      const group = preferPriority ? priority : groups[cursor];
      if (!preferPriority) cursor = (cursor + 1) % groups.length;
      const index = detailIndex(group);
      if (index < 0) continue;
      const [candidate] = group.queue.splice(index, 1);
      if (
        !candidate ||
        seen.some((existing) => sameVenue(existing, candidate.venue)) ||
        attemptedDetails.some((existing) =>
          sameVenue(existing, candidate.venue),
        )
      )
        continue;
      const { venue } = candidate;
      attemptedDetails.push(venue);
      batch.push(venue);
    }
    if (!batch.length) {
      if (!blocked && pages < 2) {
        pages++;
        report('searching');
        for (
          let index = 0;
          index < groups.length && !blocked && !expired();
          index += MAX_IN_FLIGHT
        ) {
          await readPages(
            groups
              .slice(index, index + MAX_IN_FLIGHT)
              .flatMap((group) =>
                group.nextOffset === null
                  ? []
                  : [{ group, query: queryFor(group, group.nextOffset) }],
              ),
          );
        }
      } else if (blocked || expired()) {
        break;
      } else if (!(await recover())) {
        if (
          !best &&
          enrichable &&
          !usedFinalProbe &&
          dryBatches >= DRY_DETAILS_BATCHES
        ) {
          usedFinalProbe = true;
          const targets = missingMealCoverage()
            ? [groups[0]]
            : groups.filter(({ category }) => interests.includes(category));
          for (const { queue } of targets) {
            for (const { venue } of queue) refillCandidates.add(venue.id);
          }
          if (refillCandidates.size) continue;
        }
        break;
      }
      if (expired()) break;
      // Give restaurant matches priority over the same ID in another category.
      const food = groups[0].queue;
      for (const group of groups.slice(1)) {
        group.queue = group.queue.filter(
          ({ venue }) =>
            !food.some((restaurant) => sameVenue(restaurant.venue, venue)),
        );
      }
      report('checking-hours');
      for (const group of groups) {
        group.queue = group.queue.filter(
          ({ venue, openingHours, hoursExpireAt }) => {
            if (seen.some((existing) => sameVenue(existing, venue)))
              return false;
            const known = knownHours.get(venue.id);
            const inline =
              (!hoursExpireAt || hoursExpireAt > Date.now()) &&
              withReportedOpeningHours(
                venue,
                openingHours ?? null,
                hoursExpireAt,
              );
            const reported =
              inline ||
              (known &&
                known.expiresAt > Date.now() &&
                withReportedOpeningHours(venue, known.hours, known.expiresAt));
            if (!reported) return true;
            foundInlineHours ||= Boolean(inline);
            seen.push(venue);
            checkedVenues++;
            addVenue(reported);
            return false;
          },
        );
      }
      await trySchedule();
      if (!qualityTargetMet()) await readQueuedCache();
    } else {
      report('checking-hours');
      refillCandidates.clear();
      const before = venues.length;
      const results = await Promise.all(
        batch.map((venue) => {
          requests.details++;
          measurements.estimatedCredits += DETAILS_CREDITS;
          return discovery.placeHours(
            venue.id.slice('geoapify:'.length),
            signal,
            observe('details'),
          );
        }),
      );
      checkedVenues += results.length;
      for (const [index, result] of results.entries()) {
        if (result.kind !== 'details') {
          measurements.failedDetails++;
          if (result.kind === 'rate-limited')
            measurements.retryAt = result.retryAt;
          noteFailure(result.kind);
          continue;
        }
        acceptDetails(batch[index], result);
      }
      dryBatches = venues.length > before ? 0 : dryBatches + 1;
    }
    report('checking-hours');
    await trySchedule();
  }

  if (!qualityTargetMet()) await trySchedule(true);
  if (cancellation.aborted) return failure('aborted');
  const requestsLimited =
    budgetExhausted ||
    (groups.some(({ queue }) => queue.length) &&
      (requests.details >= WORLDWIDE_DETAILS_LIMIT ||
        measurements.estimatedCredits + DETAILS_CREDITS >
          detailAllowance * DETAILS_CREDITS + requests.places));
  function searchEnd(): SearchEnd {
    if (expired()) return 'generation-timeout';
    if (providerFailure === 'rate-limited') return 'rate-limited';
    if (providerFailure) return 'provider-incomplete';
    const unchecked = groups.some(({ queue }) => queue.length);
    if (qualityTargetMet())
      return unchecked || groups.some(({ nextOffset }) => nextOffset !== null)
        ? 'quality-target-met'
        : 'finished';
    if (requestsLimited) return 'credit-limit';
    if (evaluationLimited) return 'search-limit';
    return dryBatches >= DRY_DETAILS_BATCHES && unchecked
      ? 'diminishing-returns'
      : 'finished';
  }
  if (best) {
    return {
      kind: 'generated',
      trip: best.trip,
      eligibleVenues: venues.length,
      requests,
      measurements,
      repeats: best.quality.activityRevisits + best.quality.mealRevisits,
      unrepresentedInterests: best.quality.unrepresentedInterests,
      searchEnd: searchEnd(),
    };
  }
  if (expired()) return failure('aborted');
  return failure(
    (blocked || !successfulPages ? providerFailure : undefined) ??
      (evaluationLimited ? 'search-limit' : scheduleFailure) ??
      (requestsLimited ? 'credit-limit' : undefined) ??
      (providerFailure ? 'partial-provider-failure' : undefined) ??
      (hoursRejected ? 'missing-hours' : 'insufficient-coverage'),
  );
}
