import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import { geoapifyDiscovery } from '../../../lib/discovery/geoapify';
import { geoapifyAreaFilter } from '../../../lib/discovery/nearbyArea';
import type {
  Coordinates,
  DiscoveryPlace,
  NearbyArea,
  NearbyResult,
} from '../../../lib/discovery/types';
import type { Category } from '../../../types/trip';

export const DISCOVERY_CATEGORIES: readonly Category[] = [
  'Food',
  'Art',
  'History',
  'Nature',
  'Architecture',
  'Nightlife',
];

type Failure = Exclude<NearbyResult, { kind: 'results' }>;

interface CategoryPage {
  ids: string[];
  loading: boolean;
  nextOffset: number | null;
  failure?: { result: Failure; offset: number };
}

interface SearchResults {
  area: NearbyArea;
  pages: Partial<Record<Category, CategoryPage>>;
  places: Map<string, DiscoveryPlace>;
  hasResults: boolean;
}

interface SearchSession {
  area: NearbyArea;
  controller: AbortController;
  pending: Set<Category>;
}

export function useNearbySearch(
  foodOnly: boolean | undefined,
  initialAnchor?: Coordinates,
) {
  const [results, setResults] = useState<SearchResults | null>(null);
  const active = useRef<SearchSession | null>(null);

  const clear = useCallback(() => {
    active.current?.controller.abort();
    active.current = null;
    setResults(null);
  }, []);

  useEffect(() => {
    window.addEventListener('offline', clear);
    return () => {
      window.removeEventListener('offline', clear);
      active.current?.controller.abort();
    };
  }, [clear]);

  async function load(
    session: SearchSession,
    category: Category,
    offset: number,
  ) {
    if (session.pending.has(category)) return;
    session.pending.add(category);
    setResults(
      (current) =>
        current && {
          ...current,
          pages: {
            ...current.pages,
            [category]: {
              ids: [],
              nextOffset: null,
              ...current.pages[category],
              loading: true,
              failure: undefined,
            },
          },
        },
    );
    const { area, controller } = session;
    const result = await geoapifyDiscovery.searchNearby(
      { area, category, offset },
      controller.signal,
    );
    session.pending.delete(category);
    if (controller.signal.aborted) return;

    setResults((current) => {
      const page = current?.pages[category];
      if (!current || !page) return current;
      if (result.kind !== 'results')
        return {
          ...current,
          pages: {
            ...current.pages,
            [category]: {
              ...page,
              loading: false,
              failure: { result, offset },
            },
          },
        };

      const places = new Map(current.places);
      const ids = new Set(page.ids);
      for (const place of result.places) {
        const previous = places.get(place.id);
        places.set(place.id, {
          ...previous,
          ...place,
          categories: [
            ...new Set([...(previous?.categories ?? []), ...place.categories]),
          ],
        });
        ids.add(place.id);
      }
      return {
        ...current,
        places,
        hasResults: true,
        pages: {
          ...current.pages,
          [category]: {
            ids: [...ids],
            loading: false,
            nextOffset: result.nextOffset,
          },
        },
      };
    });
  }

  function search(area: NearbyArea) {
    if (
      active.current?.pending.size &&
      geoapifyAreaFilter(active.current.area) === geoapifyAreaFilter(area)
    )
      return;
    active.current?.controller.abort();
    const session = {
      area,
      controller: new AbortController(),
      pending: new Set<Category>(),
    };
    active.current = session;
    setResults({ area, pages: {}, places: new Map(), hasResults: false });
    for (const category of foodOnly
      ? ['Food' as const]
      : DISCOVERY_CATEGORIES) {
      void load(session, category, 0);
    }
  }

  const searchOnOpen = useEffectEvent((center: Coordinates) =>
    search({ kind: 'radius', center, radiusMeters: 1000 }),
  );
  useEffect(() => {
    if (!initialAnchor) return;
    const timer = window.setTimeout(() => searchOnOpen(initialAnchor));
    return () => window.clearTimeout(timer);
  }, [initialAnchor]);

  function loadPage(category: Category, offset: number) {
    if (active.current) void load(active.current, category, offset);
  }

  return { results, clear, search, loadPage };
}
