import Dexie, { type Table } from 'dexie';
import type { LocalItinerary } from '../discovery/selectedItinerary';

export const ACTIVE_TRIP_KEY = 'active_trip';
export const LEGACY_STORAGE_KEY = 'pear-active-trip';

export interface StoredTripRecord {
  id: string;
  trip: LocalItinerary;
  updatedAt: string;
  revision?: number;
}

interface LocalTripSnapshot {
  trip: LocalItinerary;
  revision: number;
}

export interface DiscoveryCacheEntry {
  key: string;
  expiresAt: number;
  payload: unknown;
}

const DISCOVERY_CACHE_LIMIT = 256;
export const PHOTO_CACHE_PREFIX = 'venue-photo:';
const PHOTO_CACHE_LIMIT = 256;
export const ROUTE_CACHE_PREFIX = 'itinerary-route:';
const ROUTE_CACHE_LIMIT = 128;

function cachePartition(key: string) {
  if (key.startsWith(PHOTO_CACHE_PREFIX)) return PHOTO_CACHE_PREFIX;
  if (key.startsWith(ROUTE_CACHE_PREFIX)) return ROUTE_CACHE_PREFIX;
  return 'discovery';
}

export class PearDatabase extends Dexie {
  trips!: Table<StoredTripRecord, string>;
  discoveryCache!: Table<DiscoveryCacheEntry, string>;

  constructor() {
    super('PearDB');
    this.version(1).stores({
      trips: 'id, updatedAt',
    });
    this.version(2).stores({ discoveryCache: 'key, expiresAt' });
  }
}

export const db = new PearDatabase();

export function isIndexedDBSupported(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      'indexedDB' in window &&
      window.indexedDB !== null &&
      typeof window.indexedDB.open === 'function'
    );
  } catch {
    return false;
  }
}

export async function readDiscoveryCache(key: string) {
  if (!isIndexedDBSupported()) return;
  try {
    const entry = await db.discoveryCache.get(key);
    if (entry && entry.expiresAt > Date.now()) return entry;
  } catch {
    // The provider can use its in-memory cache when IndexedDB is unavailable.
  }
}

export async function writeDiscoveryCache(entry: DiscoveryCacheEntry) {
  if (!isIndexedDBSupported()) return;
  try {
    await db.transaction('rw', db.discoveryCache, async () => {
      await db.discoveryCache
        .where('expiresAt')
        .belowOrEqual(Date.now())
        .delete();
      await db.discoveryCache.put(entry);
      const namespace = cachePartition(entry.key);
      const partition = db.discoveryCache
        .orderBy('expiresAt')
        .filter((row) => cachePartition(row.key) === namespace);
      const limit =
        namespace === PHOTO_CACHE_PREFIX
          ? PHOTO_CACHE_LIMIT
          : namespace === ROUTE_CACHE_PREFIX
            ? ROUTE_CACHE_LIMIT
            : DISCOVERY_CACHE_LIMIT;
      const excess = (await partition.count()) - limit;
      if (excess > 0) {
        const keys = await partition.limit(excess).primaryKeys();
        await db.discoveryCache.bulkDelete(keys);
      }
    });
  } catch {
    // Caching must not block discovery or trip persistence.
  }
}

function saveToLocalStorage(trip: LocalItinerary, revision: number): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const storage = window.localStorage;
    storage.setItem(
      ACTIVE_TRIP_KEY,
      JSON.stringify({ ...trip, _pearRevision: revision }),
    );
    try {
      storage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(trip));
    } catch {
      // The active key has already been written.
    }
    return true;
  } catch (error) {
    console.error('Pear failed to save trip to localStorage:', error);
    return false;
  }
}

function loadFromLocalStorage(): LocalTripSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const storage = window.localStorage;
    const raw =
      storage.getItem(ACTIVE_TRIP_KEY) ?? storage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const { _pearRevision, ...trip } = JSON.parse(raw) as LocalItinerary & {
      _pearRevision?: number;
    };
    return {
      trip,
      revision: Number.isSafeInteger(_pearRevision) ? (_pearRevision ?? 0) : 0,
    };
  } catch (error) {
    console.error('Pear failed to parse trip from localStorage:', error);
    return null;
  }
}

function clearLocalStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ACTIVE_TRIP_KEY);
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch (error) {
    console.error('Pear failed to clear localStorage:', error);
  }
}

let pendingSave = Promise.resolve();
let latestRevision = 0;

async function readIndexedTrip(): Promise<StoredTripRecord | undefined> {
  if (!isIndexedDBSupported()) return;
  try {
    return await db.trips.get(ACTIVE_TRIP_KEY);
  } catch {
    // The local copy can still be read or updated.
  }
}

export function saveTrip(trip: LocalItinerary): Promise<void> {
  const save = pendingSave.then(() => writeTrip(trip));
  pendingSave = save.catch(() => {});
  return save;
}

async function writeTrip(trip: LocalItinerary): Promise<void> {
  const indexed = await readIndexedTrip();
  const local = loadFromLocalStorage();
  const revision =
    Math.max(latestRevision, indexed?.revision ?? 0, local?.revision ?? 0) + 1;
  latestRevision = revision;
  const localSaved = saveToLocalStorage(trip, revision);

  if (!isIndexedDBSupported()) {
    if (!localSaved) {
      throw new Error(
        'Pear could not save the trip to either IndexedDB or localStorage.',
      );
    }
    return;
  }

  try {
    await db.trips.put({
      id: ACTIVE_TRIP_KEY,
      trip,
      updatedAt: trip.lastUpdated || new Date().toISOString(),
      revision,
    });
  } catch (idbError) {
    console.warn(
      'Pear could not save to IndexedDB; persisted to localStorage fallback.',
      idbError,
    );
    if (!localSaved) {
      throw new Error('Pear failed to save the trip to storage.', {
        cause: idbError,
      });
    }
  }
}

export async function loadTrip(): Promise<LocalItinerary | null> {
  const indexed = await readIndexedTrip();
  const local = loadFromLocalStorage();
  const indexedRevision = indexed?.revision ?? 0;
  if (
    indexed &&
    (!local ||
      indexedRevision > local.revision ||
      (indexedRevision === local.revision &&
        indexed.trip.lastUpdated >= local.trip.lastUpdated))
  ) {
    return indexed.trip;
  }

  if (local) {
    // Opportunistically migrate legacy/localStorage trip into IndexedDB
    if (isIndexedDBSupported()) {
      try {
        await db.trips.put({
          id: ACTIVE_TRIP_KEY,
          trip: local.trip,
          updatedAt: local.trip.lastUpdated || new Date().toISOString(),
          revision: local.revision,
        });
      } catch {
        // Migration failure should not block loading from localStorage
      }
    }
    return local.trip;
  }

  return null;
}

export async function clearTrip(): Promise<void> {
  await pendingSave;
  clearLocalStorage();

  if (isIndexedDBSupported()) {
    try {
      await db.trips.delete(ACTIVE_TRIP_KEY);
    } catch (idbError) {
      console.warn('Pear could not delete trip from IndexedDB.', idbError);
    }
  }
}
