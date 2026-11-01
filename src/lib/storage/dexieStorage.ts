import Dexie, { type Table } from 'dexie';
import type { TripState } from '../../types/trip';

export const ACTIVE_TRIP_KEY = 'active_trip';
export const LEGACY_STORAGE_KEY = 'pear-active-trip';

export interface StoredTripRecord {
  id: string;
  trip: TripState;
  updatedAt: string;
}

export class PearDatabase extends Dexie {
  trips!: Table<StoredTripRecord, string>;

  constructor() {
    super('PearDB');
    this.version(1).stores({
      trips: 'id, updatedAt',
    });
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

function saveToLocalStorage(trip: TripState): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    const serialized = JSON.stringify(trip);
    window.localStorage.setItem(ACTIVE_TRIP_KEY, serialized);
    window.localStorage.setItem(LEGACY_STORAGE_KEY, serialized);
    return true;
  } catch (error) {
    console.error('Pear failed to save trip to localStorage:', error);
    return false;
  }
}

function loadFromLocalStorage(): TripState | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw =
      window.localStorage.getItem(ACTIVE_TRIP_KEY) ??
      window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as TripState;
  } catch (error) {
    console.error('Pear failed to parse trip from localStorage:', error);
    return null;
  }
}

function clearLocalStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(ACTIVE_TRIP_KEY);
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch (error) {
    console.error('Pear failed to clear localStorage:', error);
  }
}

export async function saveTrip(trip: TripState): Promise<void> {
  const localSaved = saveToLocalStorage(trip);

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

export async function loadTrip(): Promise<TripState | null> {
  let tripFromDb: TripState | null = null;

  if (isIndexedDBSupported()) {
    try {
      const record = await db.trips.get(ACTIVE_TRIP_KEY);
      if (record?.trip) {
        tripFromDb = record.trip;
      }
    } catch (idbError) {
      console.warn(
        'Pear could not read from IndexedDB; checking localStorage fallback.',
        idbError,
      );
    }
  }

  if (tripFromDb) {
    return tripFromDb;
  }

  const tripFromStorage = loadFromLocalStorage();
  if (tripFromStorage) {
    // Opportunistically migrate legacy/localStorage trip into IndexedDB
    if (isIndexedDBSupported()) {
      try {
        await db.trips.put({
          id: ACTIVE_TRIP_KEY,
          trip: tripFromStorage,
          updatedAt: tripFromStorage.lastUpdated || new Date().toISOString(),
        });
      } catch {
        // Migration failure should not block loading from localStorage
      }
    }
    return tripFromStorage;
  }

  return null;
}

export async function clearTrip(): Promise<void> {
  clearLocalStorage();

  if (isIndexedDBSupported()) {
    try {
      await db.trips.delete(ACTIVE_TRIP_KEY);
    } catch (idbError) {
      console.warn('Pear could not delete trip from IndexedDB.', idbError);
    }
  }
}
