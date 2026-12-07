import type { DiscoveryPlace, LocationSuggestion } from '../discovery/types';

export interface SelectedPlace {
  place: DiscoveryPlace;
  destination: LocationSuggestion;
}

export interface SelectedPlacesStore {
  load(): SelectedPlace[];
  save(places: readonly SelectedPlace[]): Promise<void>;
}

const KEY = 'pear-selected-places';

export const selectedPlacesStore: SelectedPlacesStore = {
  load() {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
      return Array.isArray(value) ? (value as SelectedPlace[]) : [];
    } catch {
      return [];
    }
  },
  async save(places) {
    localStorage.setItem(KEY, JSON.stringify(places));
  },
};
