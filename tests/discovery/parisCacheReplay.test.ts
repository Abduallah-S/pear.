import { readFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import { calculateDistanceMiles } from '../../src/engine/haversine';
import {
  DINNER_WINDOW,
  fitsOpeningWindow,
  LUNCH_WINDOW,
} from '../../src/engine/scheduleConstraints';
import { generateTrip } from '../../src/engine/scheduler';
import { SchedulingError } from '../../src/engine/schedulingError';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import { generateWorldwideTrip } from '../../src/lib/discovery/prepareGeneration';
import {
  reportedIntervals,
  type VenueWithReportedHours,
} from '../../src/lib/discovery/reportedHours';
import type { DiscoveryCacheEntry } from '../../src/lib/storage/dexieStorage';
import { replayOrderQuality } from '../engine/orderQuality';
import type { Category, Venue } from '../../src/types/trip';

const { readCache, hoursChecks } = vi.hoisted(() => ({
  readCache: vi.fn<(key: string) => Promise<DiscoveryCacheEntry | undefined>>(),
  hoursChecks: new Map<
    string,
    {
      venue: Venue;
      hours: string | null;
      parsed: VenueWithReportedHours | undefined;
    }
  >(),
}));

const schedulerCalls = vi.hoisted(
  () =>
    new Array<{
      startedAt: number;
      simulatedStartedAt: number;
      elapsedMs: number;
      valid: boolean;
    }>(),
);

vi.mock('../../src/engine/scheduler', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/engine/scheduler')>();
  return {
    ...actual,
    generateTrip(...args: Parameters<typeof actual.generateTrip>) {
      const startedAt = performance.now();
      const simulatedStartedAt = Date.now();
      let valid = false;
      try {
        const trip = actual.generateTrip(...args);
        valid = true;
        return trip;
      } finally {
        schedulerCalls.push({
          startedAt,
          simulatedStartedAt,
          elapsedMs: performance.now() - startedAt,
          valid,
        });
      }
    },
  };
});

vi.mock('../../src/lib/storage/dexieStorage', () => ({
  readDiscoveryCache: readCache,
  writeDiscoveryCache: vi.fn(),
}));

vi.mock('../../src/lib/discovery/reportedHours', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/lib/discovery/reportedHours')
    >();
  return {
    ...actual,
    withReportedOpeningHours(
      ...args: Parameters<typeof actual.withReportedOpeningHours>
    ) {
      const [venue, hours] = args;
      const parsed = actual.withReportedOpeningHours(...args);
      hoursChecks.set(`${venue.category}:${venue.id}`, {
        venue,
        hours,
        parsed,
      });
      return parsed;
    },
  };
});

const defaultInterests: Category[] = [
  'History',
  'Food',
  'Art',
  'Nature',
  'Architecture',
  'Nightlife',
];
const externalCapture = process.env.PEAR_PARIS_CACHE;
const fixturePath =
  externalCapture ?? new URL('./fixtures/paris-cache.json', import.meta.url);

function replayInterests() {
  const order = process.env.PEAR_PARIS_INTERESTS?.split(',');
  if (!order) return defaultInterests;
  if (
    new Set(order).size !== 6 ||
    order.length !== 6 ||
    !order.every((value): value is Category =>
      defaultInterests.some((category) => category === value),
    )
  )
    throw new Error('PEAR_PARIS_INTERESTS must list all six categories once.');
  return order;
}

function isCacheEntry(value: unknown): value is DiscoveryCacheEntry {
  return (
    typeof value === 'object' &&
    value !== null &&
    'key' in value &&
    typeof value.key === 'string' &&
    /^\/v2\/(places|place-details)\?/.test(value.key) &&
    'expiresAt' in value &&
    typeof value.expiresAt === 'number' &&
    Number.isFinite(value.expiresAt) &&
    'payload' in value
  );
}

function parseCapture(value: unknown) {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('version' in value) ||
    value.version !== 1 ||
    !('capturedAt' in value) ||
    typeof value.capturedAt !== 'number' ||
    !Number.isFinite(value.capturedAt) ||
    !('records' in value) ||
    !Array.isArray(value.records) ||
    !value.records.every(isCacheEntry)
  ) {
    throw new Error(
      'Use a version 1 export from tests/browser/export-paris-cache.js.',
    );
  }
  return {
    capturedAt: value.capturedAt,
    records: value.records,
    inventory: 'inventory' in value ? value.inventory : undefined,
  };
}

function parseAnchor(records: DiscoveryCacheEntry[]) {
  const centers = new Set(
    records.flatMap(({ key }) => {
      const match = /^circle:(.+),5000$/.exec(
        new URL(key, 'https://fixture.invalid').searchParams.get('filter') ??
          '',
      );
      return match ? [match[1]] : [];
    }),
  );
  const center =
    process.env.PEAR_PARIS_ANCHOR ??
    (centers.size === 1 ? [...centers][0] : undefined);
  if (!center || !centers.has(center)) {
    throw new Error(
      `Set PEAR_PARIS_ANCHOR to the original longitude,latitude. Captured centers: ${[...centers].join(' / ') || 'none'}.`,
    );
  }
  const [lng, lat] = center.split(',').map(Number);
  return {
    id: 'paris-replay',
    label: 'Paris, France',
    countryCode: 'FR',
    timeZone: 'Europe/Paris',
    lat,
    lng,
  };
}

it('replays the exported seven-day Packed Paris attempt without network', async () => {
  const capture = parseCapture(JSON.parse(await readFile(fixturePath, 'utf8')));
  const destination = parseAnchor(capture.records);
  const interests = replayInterests();
  const records = new Map(capture.records.map((row) => [row.key, row]));
  expect(records.size).toBe(capture.records.length);
  const lookup = new Map<string, 'fresh' | 'expired' | 'absent'>();
  const intercepted = new Set<string>();
  const details = new Map<string, string>();
  const pages: unknown[] = [];
  const identity = {
    tripId: 'paris-cache-replay',
    timestamp: new Date(capture.capturedAt).toISOString(),
  };
  const externalFetch = vi.fn(() => {
    throw new Error('External network is disabled during replay.');
  });
  vi.stubGlobal('fetch', externalFetch);
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout'],
  });
  try {
    const modes: (
      'fresh-at-export' | 'historical-payloads' | 'fixture-transport'
    )[] = ['fresh-at-export', 'historical-payloads'];
    if (process.env.PEAR_PARIS_REPLAY_COLD === '1')
      modes.push('fixture-transport');
    for (const mode of modes) {
      vi.setSystemTime(capture.capturedAt);
      lookup.clear();
      intercepted.clear();
      details.clear();
      pages.length = 0;
      hoursChecks.clear();
      schedulerCalls.length = 0;
      let progressEligible = 0;
      let eligibleBeforeDetails: number | undefined;
      readCache.mockImplementation(async (key) => {
        const row = records.get(key);
        lookup.set(
          key,
          !row ? 'absent' : row.expiresAt <= Date.now() ? 'expired' : 'fresh',
        );
        if (!row || mode === 'fixture-transport') return;
        if (mode === 'historical-payloads')
          return { ...row, expiresAt: capture.capturedAt + 86_400_000 };
        if (row.expiresAt > Date.now()) return row;
      });
      const provider = createGeoapifyDiscovery({
        apiKey: 'fixture',
        fetcher: async (input) => {
          const url = new URL(input instanceof Request ? input.url : input);
          url.searchParams.delete('apiKey');
          const key = url.pathname + url.search;
          intercepted.add(key);
          const row = records.get(key);
          if (mode === 'fixture-transport' && row)
            return Response.json(row.payload);
          return new Response(null, { status: 503 });
        },
      });
      const startedAt = performance.now();
      const attempt = generateWorldwideTrip(
        {
          ...provider,
          async searchNearby(query, signal, observe) {
            const result = await provider.searchNearby(query, signal, observe);
            const distances =
              result.kind === 'results'
                ? result.places.map((place) =>
                    calculateDistanceMiles(destination, place),
                  )
                : [];
            pages.push({
              category: query.category,
              offset: query.offset ?? 0,
              kind: result.kind,
              normalizedPlaces:
                result.kind === 'results' ? result.places.length : 0,
              inlineHours:
                result.kind === 'results'
                  ? result.places.filter((place) => place.openingHours).length
                  : 0,
              distanceMiles: distances.length
                ? [Math.min(...distances), Math.max(...distances)]
                : [],
            });
            return result;
          },
          async placeHours(id, signal, observe) {
            eligibleBeforeDetails ??= progressEligible;
            const result = await provider.placeHours(id, signal, observe);
            details.set(`geoapify:${id}`, result.kind);
            return result;
          },
          async readCachedPlaceHours(id, signal) {
            const result = await provider.readCachedPlaceHours?.(id, signal);
            if (result) details.set(`geoapify:${id}`, result.kind);
            return result;
          },
        },
        {
          destination,
          anchor: destination,
          duration: 7,
          pace: 'Packed',
          interests,
          onProgress({ eligibleVenues }) {
            progressEligible = eligibleVenues;
          },
        },
        new AbortController().signal,
        identity,
      );
      await vi.runAllTimersAsync();
      const result = await attempt;
      const calls = schedulerCalls.map((call) => ({
        startedMs: call.startedAt - startedAt,
        simulatedStartedMs: call.simulatedStartedAt - capture.capturedAt,
        elapsedMs: call.elapsedMs,
        valid: call.valid,
      }));
      const firstValid = calls.find((call) => call.valid);
      const firstValidMs =
        firstValid && firstValid.startedMs + firstValid.elapsedMs;
      const totalMs = performance.now() - startedAt;
      expect(externalFetch).not.toHaveBeenCalled();
      if (mode !== 'fixture-transport')
        expect(
          [...intercepted].every((key) => lookup.get(key) !== 'fresh'),
        ).toBe(true);

      const byCategory = new Map<Category, Record<string, number>>();
      const eligible: VenueWithReportedHours[] = [];
      let lunchChoices = 0;
      let dinnerChoices = 0;
      for (const { venue, hours, parsed } of hoursChecks.values()) {
        const counts = byCategory.get(venue.category) ?? {};
        byCategory.set(venue.category, counts);
        const detail = details.get(venue.id);
        let outcome = hours
          ? 'unsupported-hours'
          : detail === 'details'
            ? 'reported-missing-hours'
            : detail === undefined
              ? 'details-not-checked'
              : 'details-lookup-failed';
        if (parsed) {
          const intervals = reportedIntervals(parsed.reportedOpeningHours);
          const activity = fitsOpeningWindow(
            intervals,
            [540, 1260],
            venue.dwellTimeMinutes,
          );
          const lunch =
            venue.category === 'Food' &&
            fitsOpeningWindow(intervals, LUNCH_WINDOW, venue.dwellTimeMinutes);
          const dinner =
            venue.category === 'Food' &&
            fitsOpeningWindow(intervals, DINNER_WINDOW, venue.dwellTimeMinutes);
          if (lunch) lunchChoices++;
          if (dinner) dinnerChoices++;
          outcome =
            activity || lunch || dinner
              ? 'eligible'
              : intervals.length
                ? 'outside-slot-windows'
                : 'no-common-weekly-window';
          if (outcome === 'eligible') eligible.push(parsed);
        }
        counts[outcome] = (counts[outcome] ?? 0) + 1;
      }
      expect(eligible).toHaveLength(result.eligibleVenues);
      for (const category of interests) {
        expect(byCategory.get(category)?.eligible ?? 0).toBe(
          result.measurements.eligibleByCategory[category] ?? 0,
        );
      }

      const hours = Object.fromEntries(
        eligible.map((venue) => [
          venue.id,
          reportedIntervals(venue.reportedOpeningHours),
        ]),
      );
      const hoursByDay = Object.fromEntries(
        Array.from({ length: 7 }, (_, index) => [index + 1, hours]),
      );
      if (
        mode === 'historical-payloads' &&
        process.env.PEAR_D4_ORDER_REPLAY === '1'
      ) {
        const report = await replayOrderQuality(eligible, interests, {
          hoursByDay,
          preferInterestVariety: true,
        });
        console.info('D4 order replay', JSON.stringify(report));
      }
      const directScheduler = ([false, 'only'] as const).map(
        (allowRevisits) => {
          try {
            const trip = generateTrip(eligible, 7, 'Packed', interests, {
              ...identity,
              allowRevisits,
              hoursByDay,
              preferInterestVariety: true,
            });
            return {
              allowRevisits,
              days: trip.days.length,
              stops: trip.days.map(({ stops }) => stops.length),
              meals: trip.days.map(
                ({ stops }) =>
                  stops.filter(({ isMealSlot }) => isMealSlot).length,
              ),
            };
          } catch (error) {
            if (!(error instanceof SchedulingError)) throw error;
            return { allowRevisits, result: error.reason ?? error.message };
          }
        },
      );
      const absent = [...lookup]
        .filter(([, state]) => state === 'absent')
        .map(([key]) => key);
      const expired = [...lookup]
        .filter(([, state]) => state === 'expired')
        .map(([key]) => key);
      if (!externalCapture && !process.env.PEAR_PARIS_INTERESTS) {
        if (mode === 'fresh-at-export') {
          expect(expired).toHaveLength(6);
          expect(result.measurements.schedulerRuns).toBe(0);
        } else {
          expect(result.kind).toBe('generated');
          if (result.kind !== 'generated') throw new Error(result.kind);
          expect(
            result.trip.days.map(({ stops }) => [
              stops.length,
              stops.filter(({ isMealSlot }) => isMealSlot).length,
            ]),
          ).toEqual(Array.from({ length: 7 }, () => [6, 2]));
        }
      }

      const { estimatedCredits, ...measurements } = result.measurements;
      const stops =
        result.kind === 'generated'
          ? result.trip.days.flatMap((day) => day.stops)
          : [];
      const visited = new Set<string>();
      let activityRevisits = 0;
      let mealRevisits = 0;
      for (const { venueId, isMealSlot } of stops) {
        if (visited.has(venueId)) {
          if (isMealSlot) mealRevisits++;
          else activityRevisits++;
        }
        visited.add(venueId);
      }
      if (externalCapture || process.env.PEAR_PARIS_REPLAY_REPORT === '1')
        console.info(
          'Paris cache replay',
          JSON.stringify(
            {
              mode,
              interests,
              capturedAt: identity.timestamp,
              inventory: capture.inventory,
              capturedRecords: records.size,
              unrequestedRecords: [...records.keys()].filter(
                (key) => !lookup.has(key),
              ).length,
              absent,
              expired,
              pages,
              openingHoursByCategory: Object.fromEntries(byCategory),
              lunchChoices,
              dinnerChoices,
              eligibleBeforeDetails,
              pipelineResult: result.kind,
              requests: result.requests,
              measurements,
              timing: { calls, firstValidMs, totalMs },
              simulatedCredits: estimatedCredits,
              actualProviderCalls: 0,
              virtualElapsedMs: Date.now() - capture.capturedAt,
              itinerary:
                result.kind === 'generated'
                  ? {
                      days: result.trip.days.length,
                      stops: result.trip.days.map(({ stops }) => stops.length),
                      repeats: result.repeats,
                      distinctVenues: visited.size,
                      activityRevisits,
                      mealRevisits,
                      unrepresentedInterests: result.unrepresentedInterests,
                      walkingMinutes: stops.reduce(
                        (sum, stop) =>
                          sum + (stop.travelFromPrevious?.durationMinutes ?? 0),
                        0,
                      ),
                    }
                  : undefined,
              directScheduler,
            },
            null,
            2,
          ),
        );
    }
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
