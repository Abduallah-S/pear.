import { expect, it } from 'vitest';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import { GEOAPIFY_CATEGORIES } from '../../src/lib/discovery/categories';
import { isInNewYorkCity } from '../../src/lib/discovery/nycBoundary';
import type { NearbyArea } from '../../src/lib/discovery/types';
import type { Category } from '../../src/types/trip';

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
  'finds venues across NYC and accepts a nearby city in general discovery',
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
      expect(filtered.kind).toBe('results');
      expect(
        filtered.kind === 'results' &&
          filtered.places.some((place) => !isInNewYorkCity(place)),
      ).toBe(true);
    } finally {
      console.info('Geoapify smoke usage', { attempts, successful });
    }
  },
  45_000,
);

const worldwideSmoke =
  process.env.PEAR_GEOAPIFY_WORLDWIDE_SMOKE === '1' ? it : it.skip;

const languageComparison =
  process.env.PEAR_GEOAPIFY_LANGUAGE_COMPARE === '1' ? it : it.skip;

languageComparison(
  'compares English and Japanese autocomplete responses for a Japanese query',
  async () => {
    const apiKey = import.meta.env.VITE_GEOAPIFY_API_KEY?.trim();
    expect(Boolean(apiKey), 'Geoapify key configured').toBe(true);
    const english = createGeoapifyDiscovery({ apiKey });
    const japanese = createGeoapifyDiscovery({
      apiKey,
      fetcher(input, init) {
        const url = new URL(String(input));
        url.searchParams.set('lang', 'ja');
        return fetch(url, init);
      },
    });

    const [englishResult, japaneseResult] = await Promise.all([
      english.searchLocations('東京駅'),
      japanese.searchLocations('東京駅'),
    ]);
    expect(englishResult.kind).toBe('results');
    expect(japaneseResult.kind).toBe('results');
    if (
      englishResult.kind !== 'results' ||
      japaneseResult.kind !== 'results'
    )
      return;
    const comparison = {
      english: englishResult.suggestions.slice(0, 3).map(({ label }) => label),
      japanese: japaneseResult.suggestions
        .slice(0, 3)
        .map(({ label }) => label),
    };
    console.info('Geoapify language comparison', comparison);
    expect(comparison.english.length).toBeGreaterThan(0);
    expect(comparison.japanese.length).toBeGreaterThan(0);
    expect(comparison.english).not.toEqual(comparison.japanese);
  },
  20_000,
);

worldwideSmoke(
  'finds Paris and searches all six categories with eight requests',
  async () => {
    const apiKey = import.meta.env.VITE_GEOAPIFY_API_KEY?.trim();
    expect(Boolean(apiKey), 'Geoapify key configured').toBe(true);
    let attempts = 0;
    const statuses: number[] = [];
    const discovery = createGeoapifyDiscovery({
      apiKey,
      async fetcher(input, init) {
        attempts++;
        try {
          const response = await fetch(input, init);
          statuses.push(response.status);
          return response;
        } catch {
          throw new Error('Geoapify connection failed');
        }
      },
    });
    try {
      const suggestions = await discovery.searchLocations('Paris, France');
      expect(suggestions.kind).toBe('results');
      const paris =
        suggestions.kind === 'results' &&
        suggestions.suggestions.find(
          (suggestion) =>
            suggestion.countryCode === 'FR' && suggestion.city === 'Paris',
        );
      expect(paris).toMatchObject({
        countryCode: 'FR',
        timeZone: 'Europe/Paris',
      });
      if (!paris) return;
      const center = { lat: 48.8566, lng: 2.3522 };
      const reverse = await discovery.reverseLocation(center);
      const categories = Object.keys(GEOAPIFY_CATEGORIES) as Category[];
      const area = { kind: 'radius', center, radiusMeters: 500 } as const;
      const counts = await Promise.all(
        categories.map(async (category) => {
          const result = await discovery.searchNearby({ area, category });
          return [
            category,
            result.kind === 'results' ? result.places.length : result.kind,
          ] as const;
        }),
      );
      console.info('Paris discovery', {
        reverse: reverse.kind,
        counts: Object.fromEntries(counts),
      });
      expect(reverse).toMatchObject({
        kind: 'results',
        suggestions: [
          { city: 'Paris', countryCode: 'FR', timeZone: 'Europe/Paris' },
        ],
      });
      expect(
        counts.every(([, count]) => typeof count === 'number' && count <= 20),
      ).toBe(true);
      expect(
        counts.some(([, count]) => typeof count === 'number' && count > 0),
      ).toBe(true);
      expect(attempts).toBe(8);
    } finally {
      console.info('Geoapify worldwide smoke usage', { attempts, statuses });
    }
  },
  30_000,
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
