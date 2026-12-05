import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripState } from '../../src/types/trip';
import {
  ACTIVE_TRIP_KEY,
  clearTrip,
  db,
  isIndexedDBSupported,
  LEGACY_STORAGE_KEY,
  loadTrip,
  saveTrip,
} from '../../src/lib/storage/dexieStorage';

const mockTrip: TripState = {
  id: 'trip-123',
  city: 'New York City',
  durationDays: 1,
  pacing: 'Moderate',
  selectedCategories: ['History'],
  days: [
    {
      dayNumber: 1,
      stops: [],
      totalWalkingMiles: 0,
      totalDwellHours: 0,
    },
  ],
  createdAt: '2026-10-31T00:00:00.000Z',
  lastUpdated: '2026-10-31T00:00:00.000Z',
};

class MockLocalStorage {
  private store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

describe('dexieStorage adapter', () => {
  let mockStorage: MockLocalStorage;

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    mockStorage = new MockLocalStorage();
    vi.stubGlobal('window', {
      localStorage: mockStorage,
    });
  });

  it('detects indexedDB availability safely in non-browser environments', () => {
    expect(isIndexedDBSupported()).toBe(false);
  });

  it('saves a trip to localStorage fallback when IndexedDB is unavailable', async () => {
    await saveTrip(mockTrip);

    const savedActive = mockStorage.getItem(ACTIVE_TRIP_KEY);
    const savedLegacy = mockStorage.getItem(LEGACY_STORAGE_KEY);

    expect(savedActive).not.toBeNull();
    expect(savedLegacy).not.toBeNull();
    expect(JSON.parse(savedActive!)).toMatchObject(mockTrip);
    expect(JSON.parse(savedLegacy!)).toEqual(mockTrip);
    expect(await loadTrip()).toEqual(mockTrip);
  });

  it('loads a trip from fallback storage', async () => {
    mockStorage.setItem(ACTIVE_TRIP_KEY, JSON.stringify(mockTrip));

    const loaded = await loadTrip();
    expect(loaded).toEqual(mockTrip);
  });

  it('migrates a legacy saved trip from pear-active-trip', async () => {
    mockStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(mockTrip));

    const loaded = await loadTrip();
    expect(loaded).toEqual(mockTrip);
  });

  it('loads the last successful save even when the trip timestamp ties and IndexedDB rejects the replacement', async () => {
    vi.stubGlobal('window', {
      localStorage: mockStorage,
      indexedDB: { open() {} },
    });
    vi.spyOn(db.trips, 'get').mockResolvedValue({
      id: ACTIVE_TRIP_KEY,
      trip: mockTrip,
      updatedAt: mockTrip.lastUpdated,
    });
    vi.spyOn(db.trips, 'put').mockRejectedValueOnce(new Error('Unavailable'));
    const replacement = { ...mockTrip, id: 'replacement' };

    await saveTrip(replacement);

    expect(await loadTrip()).toEqual(replacement);
  });

  it('can save and load through IndexedDB when accessing localStorage throws', async () => {
    vi.stubGlobal('window', {
      get localStorage() {
        throw new DOMException('Storage blocked', 'SecurityError');
      },
      indexedDB: { open() {} },
    });
    vi.spyOn(db.trips, 'put').mockResolvedValue(ACTIVE_TRIP_KEY);
    vi.spyOn(db.trips, 'get').mockResolvedValue({
      id: ACTIVE_TRIP_KEY,
      trip: mockTrip,
      updatedAt: mockTrip.lastUpdated,
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(saveTrip(mockTrip)).resolves.toBeUndefined();
    await expect(loadTrip()).resolves.toEqual(mockTrip);
  });

  it('returns null when no saved trip exists', async () => {
    const loaded = await loadTrip();
    expect(loaded).toBeNull();
  });

  it('clears active and legacy trip keys on reset', async () => {
    mockStorage.setItem(ACTIVE_TRIP_KEY, JSON.stringify(mockTrip));
    mockStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(mockTrip));

    await clearTrip();

    expect(mockStorage.getItem(ACTIVE_TRIP_KEY)).toBeNull();
    expect(mockStorage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
  });

  it('throws an error if saving fails in both IndexedDB and localStorage', async () => {
    vi.stubGlobal('window', {
      localStorage: {
        setItem: () => {
          throw new Error('Quota exceeded');
        },
      },
    });

    await expect(saveTrip(mockTrip)).rejects.toThrow(
      'Pear could not save the trip to either IndexedDB or localStorage.',
    );
  });
});
