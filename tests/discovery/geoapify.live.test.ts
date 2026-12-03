import { expect, it } from 'vitest';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import { isInNewYorkCity } from '../../src/lib/discovery/nycBoundary';
import type { NearbyArea } from '../../src/lib/discovery/types';

const smoke = process.env.PEAR_GEOAPIFY_SMOKE === '1' ? it : it.skip;

const boroughs: [string, NearbyArea][] = [
  [
    'Manhattan',
    {
      kind: 'radius',
      center: { lng: -73.9832, lat: 40.7536 },
      radiusMeters: 500,
    },
  ],
  [
    'Brooklyn',
    {
      kind: 'viewport',
      west: -73.996,
      south: 40.687,
      east: -73.983,
      north: 40.698,
    },
  ],
  [
    'Queens',
    {
      kind: 'radius',
      center: { lng: -73.8297, lat: 40.7597 },
      radiusMeters: 500,
    },
  ],
  [
    'The Bronx',
    {
      kind: 'viewport',
      west: -73.897,
      south: 40.821,
      east: -73.884,
      north: 40.831,
    },
  ],
  [
    'Staten Island',
    {
      kind: 'radius',
      center: { lng: -74.0786, lat: 40.6426 },
      radiusMeters: 500,
    },
  ],
];

smoke(
  'finds venues across NYC and checks the provider and local boundary filters',
  async () => {
    const apiKey = import.meta.env.VITE_GEOAPIFY_API_KEY?.trim();
    expect(Boolean(apiKey), 'Geoapify key configured').toBe(true);
    let attempts = 0;
    let successful = 0;
    let status = 0;
    const fetcher: typeof fetch = async (input, init) => {
      attempts++;
      try {
        const response = await fetch(input, { ...init, redirect: 'error' });
        status = response.status;
        if (response.ok) successful++;
        return response;
      } catch {
        throw new Error('Geoapify request failed');
      }
    };

    async function request(path: string, fields: Record<string, string>) {
      const url = new URL(path, 'https://api.geoapify.com');
      url.search = new URLSearchParams({ ...fields, apiKey });
      const response = await fetcher(url, {
        signal: AbortSignal.timeout(8_000),
      });
      return response.ok ? response.json() : null;
    }

    try {
      const geocode = await request('/v1/geocode/search', {
        text: 'New York City, New York, United States',
        type: 'city',
        filter: 'countrycode:us',
        limit: '5',
      });
      const city = geocode?.features?.find(
        ({ properties }) =>
          properties?.result_type === 'city' &&
          properties.state === 'New York' &&
          properties.country_code === 'us' &&
          ['New York City', 'New York'].includes(properties.city),
      );
      const nycPlaceId = city?.properties?.place_id;
      console.info('NYC geocode', { status, cityMatched: Boolean(nycPlaceId) });
      const discovery = createGeoapifyDiscovery({
        apiKey,
        fetcher,
      });
      await new Promise((resolve) => setTimeout(resolve, 334));

      for (const [borough, area] of boroughs) {
        const result = await discovery.searchNearby({ category: 'Food', area });
        const count = result.kind === 'results' ? result.places.length : 0;
        console.info(borough, { status, outcome: result.kind, count });
        expect(result.kind, borough).toBe('results');
        expect(count, borough).toBeGreaterThan(0);
      }

      expect(Boolean(nycPlaceId), 'Geoapify NYC city match').toBe(true);
      const circle = 'circle:-74.0634,40.7317,500';
      const rectangle = 'rect:-74.070,40.727,-74.057,40.737';
      const scoped = (shape: string) => `place:${nycPlaceId}|${shape}`;
      for (const [label, filter, control] of [
        ['New Jersey unscoped', circle, true],
        ['New Jersey city and circle', scoped(circle), false],
        ['New Jersey city and rectangle', scoped(rectangle), false],
      ] as const) {
        await new Promise((resolve) => setTimeout(resolve, 334));
        const data = await request('/v2/places', {
          categories: 'catering.restaurant',
          filter,
          limit: '5',
        });
        const count = Array.isArray(data?.features) ? data.features.length : -1;
        const outsideNyc = data?.features?.filter(({ geometry }) => {
          const [lng, lat] = geometry?.coordinates ?? [];
          return (
            typeof lng === 'number' &&
            typeof lat === 'number' &&
            !isInNewYorkCity({ lng, lat })
          );
        }).length;
        console.info(label, { status, count, outsideNyc });
        expect(status, label).toBe(200);
        if (control) expect(outsideNyc, label).toBeGreaterThan(0);
      }

      const filtered = await discovery.searchNearby({
        category: 'Food',
        area: {
          kind: 'viewport',
          west: -74.07,
          south: 40.727,
          east: -74.057,
          north: 40.737,
        },
      });
      console.info('New Jersey after Pear validation', {
        status,
        outcome: filtered.kind,
        count: filtered.kind === 'results' ? filtered.places.length : null,
      });
      expect(filtered).toMatchObject({ kind: 'results', places: [] });
    } finally {
      console.info('Geoapify smoke usage', { attempts, successful });
    }
  },
  45_000,
);

const autocompleteSmoke =
  process.env.PEAR_GEOAPIFY_AUTOCOMPLETE_SMOKE === '1' ? it : it.skip;

autocompleteSmoke(
  'autocomplete returns NYC suggestions across five boroughs',
  async () => {
    const discovery = createGeoapifyDiscovery();
    const locations = [
      ['Manhattan', 'Central Park, Manhattan, New York'],
      ['Brooklyn', 'Prospect Park, Brooklyn, New York'],
      ['Queens', 'Flushing Meadows, Queens, New York'],
      ['Bronx', 'Bronx Zoo, Bronx, New York'],
      ['Staten Island', 'St George, Staten Island, New York'],
    ];
    for (const [borough, query] of locations) {
      const result = await discovery.searchLocations(query);
      expect(result.kind, borough).toBe('results');
      if (result.kind !== 'results') return;
      expect(result.suggestions.length, borough).toBeGreaterThan(0);
      expect(result.suggestions.every(isInNewYorkCity), borough).toBe(true);
      console.info(borough, { suggestions: result.suggestions.length });
    }
  },
  45_000,
);
