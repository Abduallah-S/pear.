import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { validateCatalog } from '../../src/data/nycVenues';
import { ACTIVE_PLANNING_POLICY } from '../../src/engine/planningPolicy';
import { validateSavedSchedule } from '../../src/engine/scheduleConstraints';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import {
  DEFAULT_GENERATION_ANCHOR,
  generateFromLivePool,
  generateWorldwideTrip,
  prepareLiveCandidates,
} from '../../src/lib/discovery/prepareGeneration';
import { isLiveVenue } from '../../src/lib/discovery/liveVenue';
import { reportedAvailability } from '../../src/lib/discovery/reportedHours';
import type { Category } from '../../src/types/trip';

const smoke = process.env.PEAR_GEOAPIFY_GENERATION_SMOKE === '1' ? it : it.skip;
smoke(
  'prepares real Manhattan candidates and generates a complete trip',
  async () => {
    const catalog = validateCatalog(
      JSON.parse(readFileSync('public/data/nyc_venues.json', 'utf8')),
      JSON.parse(readFileSync('public/data/nyc_venue_details.json', 'utf8')),
    );
    let requests = 0;
    const provider = createGeoapifyDiscovery({
      fetcher: async (...args) => {
        requests++;
        return fetch(...args);
      },
    });
    const interests: Category[] = ['Art'];
    const pool = await prepareLiveCandidates(
      provider,
      DEFAULT_GENERATION_ANCHOR,
      interests,
      catalog.venues,
      new AbortController().signal,
    );
    expect(pool.kind).toBe('ready');
    if (pool.kind !== 'ready') return;
    expect(requests).toBeLessThanOrEqual(14);
    const context = {
      hoursByVenue: catalog.planningHoursByVenue,
      policy: ACTIVE_PLANNING_POLICY,
    };
    const result = generateFromLivePool(
      catalog.venues,
      pool.venues,
      1,
      'Relaxed',
      interests,
      context,
    );
    expect(result.trip?.days).toHaveLength(1);
    expect(validateSavedSchedule(result.trip!.days[0], context)).toBe(true);
    const scheduled = result
      .trip!.days.flatMap((day) => day.stops)
      .filter((stop) => isLiveVenue(stop.venue)).length;
    console.info({
      requests,
      admitted: pool.venues.map(({ category }) => category),
      scheduled,
      usedLive: result.usedLive,
    });
  },
  120_000,
);

const worldwide =
  process.env.PEAR_GEOAPIFY_WORLDWIDE_GENERATION_SMOKE === '1' ? it : it.skip;
worldwide(
  'generates one real London day with reported hours',
  async () => {
    const london = {
      id: 'london',
      label: 'London, UK',
      lat: 51.512,
      lng: -0.124,
      countryCode: 'GB',
      timeZone: 'Europe/London',
    };
    const provider = createGeoapifyDiscovery();
    const began = performance.now();
    const result = await generateWorldwideTrip(
      provider,
      {
        destination: london,
        anchor: london,
        duration: 1,
        pace: 'Relaxed',
        interests: ['Art'],
        startDate: '2026-12-12',
      },
      new AbortController().signal,
    );
    console.info('Worldwide smoke', {
      kind: result.kind,
      elapsedMs: Math.round(performance.now() - began),
      eligibleVenues: result.eligibleVenues,
      requests: result.requests,
      scheduledVenues:
        result.kind === 'generated'
          ? result.trip.days[0].stops.map(({ venue }) => venue.name)
          : [],
    });
    expect(result.kind).toBe('generated');
    if (result.kind !== 'generated') return;
    const [day] = result.trip.days;
    expect(day.stops).toHaveLength(4);
    expect(day.stops.filter((stop) => stop.isMealSlot)).toHaveLength(2);
    expect(day.stops.every(({ venue }) => isLiveVenue(venue))).toBe(true);
    expect(
      validateSavedSchedule(day, {
        hoursByVenue: Object.fromEntries(
          day.stops.map(({ venue }) => [
            venue.id,
            reportedAvailability(venue, result.trip.startDate, 1)?.intervals ??
              [],
          ]),
        ),
      }),
    ).toBe(true);
  },
  120_000,
);

// Run with --silent=false to retain the per-scenario measurements.
const u6 = process.env.PEAR_GEOAPIFY_U6_SMOKE === '1' ? it : it.skip;
u6(
  'measures worldwide recovery within 80 estimated live credits',
  async () => {
    if (!import.meta.env.VITE_GEOAPIFY_API_KEY?.trim())
      throw new Error(
        'A configured Geoapify key is required for the live smoke.',
      );
    let credits = 0;
    const scenarios: (Omit<
      Parameters<typeof generateWorldwideTrip>[1],
      'anchor'
    > & { allowance: number })[] = [
      {
        destination: {
          id: 'paris-u6',
          label: 'Paris',
          lat: 48.8566,
          lng: 2.3522,
          countryCode: 'FR',
          timeZone: 'Europe/Paris',
        },
        duration: 7,
        pace: 'Packed',
        interests: [
          'Food',
          'Art',
          'History',
          'Nature',
          'Architecture',
          'Nightlife',
        ],
        allowance: 39,
      },
      {
        destination: {
          id: 'london-u6',
          label: 'London',
          lat: 51.5074,
          lng: -0.1278,
          countryCode: 'GB',
          timeZone: 'Europe/London',
        },
        duration: 3,
        pace: 'Moderate',
        interests: ['History', 'Food', 'Nature'],
        allowance: 25,
      },
      {
        destination: {
          id: 'longyearbyen-u6',
          label: 'Longyearbyen',
          lat: 78.2232,
          lng: 15.6469,
          countryCode: 'SJ',
          timeZone: 'Arctic/Longyearbyen',
        },
        duration: 1,
        pace: 'Relaxed',
        interests: ['History', 'Food', 'Nature'],
        allowance: 16,
      },
    ];
    for (const scenario of scenarios) {
      const controller = new AbortController();
      const requests: {
        endpoint: string;
        radius: string | undefined;
        category: string | null;
        offset: string | null;
        status: number | string;
        ms: number;
        features: string | null;
      }[] = [];
      let spent = 0;
      let capped = false;
      const provider = createGeoapifyDiscovery({
        fetcher: async (input, init) => {
          const url = new URL(String(input));
          const price = url.pathname === '/v2/place-details' ? 2 : 1;
          if (credits + price > 80 || spent + price > scenario.allowance) {
            capped = true;
            controller.abort();
            return new Response(null, { status: 503 });
          }
          const began = performance.now();
          credits += price;
          spent += price;
          const entry = {
            endpoint: url.pathname,
            radius: url.searchParams.get('filter')?.split(',').at(-1),
            category: url.searchParams.get('categories'),
            offset: url.searchParams.get('offset'),
            status: 'network error' as string | number,
            ms: 0,
            features: url.searchParams.get('features'),
          };
          requests.push(entry);
          try {
            const response = await fetch(input, init);
            entry.status = response.status;
            return response;
          } catch {
            if (init?.signal?.aborted) entry.status = 'cancelled';
            throw new Error('Live smoke fetch failed.');
          } finally {
            entry.ms = Math.round(performance.now() - began);
          }
        },
      });
      const began = performance.now();
      const result = await generateWorldwideTrip(
        provider,
        { ...scenario, anchor: scenario.destination },
        controller.signal,
      );
      const stops =
        result.kind === 'generated'
          ? result.trip.days.flatMap(({ stops }) => stops)
          : [];
      console.info(
        JSON.stringify({
          city: scenario.destination.label,
          outcome: capped ? 'live-test credit limit' : result.kind,
          elapsedMs: Math.round(performance.now() - began),
          spent,
          measurements: result.measurements,
          stops: stops.length,
          meals: stops.filter(({ isMealSlot }) => isMealSlot).length,
          repeats: result.kind === 'generated' ? result.repeats : 0,
          requests,
        }),
      );
      expect(credits).toBeLessThanOrEqual(80);
    }
  },
  150_000,
);
