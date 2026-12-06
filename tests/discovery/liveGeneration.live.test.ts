import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { validateCatalog } from '../../src/data/nycVenues';
import { ACTIVE_PLANNING_POLICY } from '../../src/engine/planningPolicy';
import { validateSavedSchedule } from '../../src/engine/scheduleConstraints';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import {
  DEFAULT_GENERATION_ANCHOR,
  generateFromLivePool,
  prepareLiveCandidates,
} from '../../src/lib/discovery/prepareGeneration';
import { isLiveVenue } from '../../src/lib/discovery/liveVenue';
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
