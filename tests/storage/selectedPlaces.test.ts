import { afterEach, describe, expect, it, vi } from 'vitest';
import { selectedPlacesStore } from '../../src/lib/storage/selectedPlaces';

afterEach(() => vi.unstubAllGlobals());

describe('selected place storage', () => {
  it('restores selections grouped by their saved destinations', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    const saved = [
      {
        place: {
          id: 'geoapify:paris-cafe',
          name: 'Paris Cafe',
          lat: 48.86,
          lng: 2.35,
          categories: ['Food'],
          source: { provider: 'geoapify', placeId: 'paris-cafe' },
        },
        destination: {
          id: 'paris',
          label: 'Paris, France',
          lat: 48.86,
          lng: 2.35,
          city: 'Paris',
          countryCode: 'FR',
        },
      },
    ];
    await selectedPlacesStore.save(saved);
    expect(selectedPlacesStore.load()).toEqual(saved);
  });

  it('reports when browser storage rejects a save', async () => {
    vi.stubGlobal('localStorage', {
      setItem() {
        throw new DOMException('Storage full', 'QuotaExceededError');
      },
    });
    await expect(async () => selectedPlacesStore.save([])).rejects.toThrow(
      'Storage full',
    );
  });

  it('returns an empty selection when saved data is malformed', () => {
    vi.stubGlobal('localStorage', { getItem: () => '{bad json' });
    expect(selectedPlacesStore.load()).toEqual([]);
  });
});
