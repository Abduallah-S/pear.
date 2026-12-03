import { calculateDistanceMiles } from '../../../engine/haversine';
import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import type { Category, Venue } from '../../../types/trip';
import {
  DISCOVERY_ATTRIBUTION,
  geoapifyDiscovery,
} from '../../../lib/discovery/geoapify';
import { isInNewYorkCity } from '../../../lib/discovery/nycBoundary';

import type {
  Coordinates,
  DiscoveryPlace,
  NearbyArea,
  LocationSuggestion,
  NearbyResult,
} from '../../../lib/discovery/types';
import type { ManualVenueAvailability } from '../../../lib/venueFilters';
import { isLiveVenue } from '../../../lib/discovery/liveVenue';
import './NearbyDiscovery.css';

const categories: Category[] = [
  'Food',
  'Art',
  'History',
  'Nature',
  'Architecture',
  'Nightlife',
];
const radii = [500, 1000, 2000] as const;
const DiscoveryMap = lazy(() => import('./DiscoveryMap'));
const discovery = geoapifyDiscovery;

function distanceLabel(place: DiscoveryPlace, anchor: Coordinates) {
  const miles = calculateDistanceMiles(anchor, place);
  return miles < 0.1 ? 'less than 0.1 mi' : `about ${miles.toFixed(1)} mi`;
}

function failureMessage(result: Exclude<NearbyResult, { kind: 'results' }>) {
  switch (result.kind) {
    case 'missing-key':
      return 'Nearby search is not configured. The curated venue catalog is still available.';
    case 'rate-limited':
      return 'Geoapify’s daily or request quota has been reached. Try again later.';
    case 'timed-out':
      return 'Location search timed out. Try again.';
    case 'unauthorized':
      return 'Geoapify rejected this site’s key. The curated catalog remains available.';
    case 'aborted':
      return '';
    default:
      return 'Location search is unavailable. Check your connection and try again.';
  }
}

interface NearbyDiscoveryProps {
  offline: boolean;
  initialAnchor?: LocationSuggestion;
  onAnchorChange?: (anchor: LocationSuggestion | null) => void;
  foodOnly?: boolean;
  action?: {
    label: string;
    resolve: (place: DiscoveryPlace, category: Category) => Venue | undefined;
    availability: (venue: Venue) => ManualVenueAvailability | undefined;
    select: (venue: Venue) => boolean;
  };
}

export function NearbyDiscovery({
  offline,
  initialAnchor,
  onAnchorChange,
  foodOnly,
  action,
}: NearbyDiscoveryProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const locationId = `${id}-location`;
  const suggestionsId = `${id}-suggestions`;
  const [text, setText] = useState(initialAnchor?.label ?? '');
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [anchor, setAnchor] = useState<LocationSuggestion | null>(
    initialAnchor ?? null,
  );
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const [category, setCategory] = useState<Category>('Food');
  const [radius, setRadius] = useState<(typeof radii)[number]>(1000);
  const [places, setPlaces] = useState<DiscoveryPlace[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState('');
  const [attribution, setAttribution] = useState<
    { label: string; url: string }[]
  >([]);
  const [showMap, setShowMap] = useState(false);
  const [visibleBounds, setVisibleBounds] = useState<Extract<
    NearbyArea,
    { kind: 'viewport' }
  > | null>(null);
  const [searchedArea, setSearchedArea] = useState<NearbyArea | null>(null);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);

  const autocompleteController = useRef<AbortController | null>(null);
  const searchController = useRef<AbortController | null>(null);

  useEffect(() => {
    if (offline || text.trim().length < 3 || anchor?.label === text) {
      return;
    }
    const controller = new AbortController();
    autocompleteController.current?.abort();
    autocompleteController.current = controller;
    const timer = window.setTimeout(async () => {
      const result = await discovery.searchLocations(
        text.trim(),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setSuggestions(result.kind === 'results' ? result.suggestions : []);
      if (result.kind === 'results' && result.suggestions.length)
        setAttribution([...DISCOVERY_ATTRIBUTION]);
      setMessage(
        result.kind === 'results'
          ? result.suggestions.length
            ? ''
            : 'No NYC locations found.'
          : result.kind === 'missing-key'
            ? 'Location search is not configured. The curated catalog is still available.'
            : result.kind === 'rate-limited'
              ? 'Geoapify’s request limit has been reached. Try again later.'
              : 'Location suggestions are unavailable. Try again.',
      );
      setActiveSuggestion(0);
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [text, anchor, offline]);

  useEffect(() => {
    function cancelWhenOffline() {
      searchController.current?.abort();
      setSearching(false);
      setSuggestions([]);
    }
    window.addEventListener('offline', cancelWhenOffline);
    return () => {
      searchController.current?.abort();
      window.removeEventListener('offline', cancelWhenOffline);
    };
  }, []);

  function resetResults() {
    searchController.current?.abort();
    setSearching(false);
    setPlaces([]);
    setNextOffset(null);
    setSelectedPlaceId(null);
    setSearchedArea(null);
    setMessage('');
  }

  async function search(area: NearbyArea, offset = 0) {
    if (offline) return;
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;
    setSearching(true);
    setMessage('');
    if (!offset) {
      setPlaces([]);
      setNextOffset(null);
      setSelectedPlaceId(null);
      setSearchedArea(area);
    }
    const result = await discovery.searchNearby(
      { category, offset, area },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    setSearching(false);
    if (result.kind !== 'results') {
      setMessage(failureMessage(result));
      return;
    }
    setPlaces((current) => {
      const byId = new Map(
        (offset ? current : []).map((place) => [place.id, place]),
      );
      for (const place of result.places) {
        const existing = byId.get(place.id);
        byId.set(
          place.id,
          existing
            ? {
                ...existing,
                categories: [
                  ...new Set([...existing.categories, ...place.categories]),
                ],
              }
            : place,
        );
      }
      return [...byId.values()];
    });
    setNextOffset(result.nextOffset);
    setAttribution([...result.attribution]);
    if (!result.places.length && !offset)
      setMessage(
        'No places found here. Try another category or a larger radius.',
      );
  }

  function choose(suggestion: LocationSuggestion) {
    autocompleteController.current?.abort();
    setAnchor(suggestion);
    onAnchorChange?.(suggestion);
    setText(suggestion.label);
    setSuggestions([]);
    resetResults();
    setVisibleBounds(null);
  }

  return (
    <section className="nearby-discovery" aria-labelledby={titleId}>
      <div className="nearby-heading">
        <div>
          <p className="eyebrow">EXPLORE NEW YORK CITY</p>
          <h2 id={titleId}>Find places nearby</h2>
        </div>
      </div>
      <label className="discovery-label" htmlFor={locationId}>
        Address, landmark, or neighborhood
      </label>
      <div className="suggestion-wrap">
        <input
          id={locationId}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={suggestions.length > 0}
          aria-controls={suggestionsId}
          aria-activedescendant={
            suggestions[activeSuggestion]
              ? `${suggestionsId}-${activeSuggestion}`
              : undefined
          }
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setAnchor(null);
            onAnchorChange?.(null);
            setSuggestions([]);
            resetResults();
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && suggestions.length) {
              event.preventDefault();
              setActiveSuggestion((activeSuggestion + 1) % suggestions.length);
            }
            if (event.key === 'ArrowUp' && suggestions.length) {
              event.preventDefault();
              setActiveSuggestion(
                (activeSuggestion - 1 + suggestions.length) %
                  suggestions.length,
              );
            }
            if (event.key === 'Enter' && suggestions[activeSuggestion]) {
              event.preventDefault();
              choose(suggestions[activeSuggestion]);
            }
            if (event.key === 'Escape') {
              autocompleteController.current?.abort();
              setSuggestions([]);
            }
          }}
          placeholder="Try Central Park or Brooklyn Heights"
        />
        {suggestions.length > 0 && (
          <ul
            className="location-suggestions"
            id={suggestionsId}
            role="listbox"
          >
            {suggestions.map((suggestion, index) => (
              <li
                key={suggestion.id}
                id={`${suggestionsId}-${index}`}
                role="option"
                aria-selected={index === activeSuggestion}
              >
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(suggestion)}
                >
                  {suggestion.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="nearby-controls">
        <label>
          Category
          <select
            value={category}
            onChange={(event) => {
              setCategory(event.target.value as Category);
              resetResults();
            }}
          >
            {(foodOnly ? ['Food'] : categories).map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <label>
          Radius
          <select
            value={radius}
            onChange={(event) => {
              setRadius(Number(event.target.value) as (typeof radii)[number]);
              resetResults();
            }}
          >
            {radii.map((item) => (
              <option value={item} key={item}>
                {item >= 1000 ? `${item / 1000} km` : `${item} m`}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="primary-button compact"
          disabled={!anchor || searching || offline}
          onClick={() =>
            anchor &&
            void search({
              kind: 'radius',
              center: anchor,
              radiusMeters: radius,
            })
          }
        >
          {searching ? 'Searching…' : 'Search nearby'}
        </button>
        <button
          type="button"
          className="ghost-button map-toggle"
          onClick={() => {
            setVisibleBounds(null);
            setShowMap((visible) => !visible);
          }}
        >
          {showMap ? 'Hide map' : 'Show map'}
        </button>
      </div>
      {showMap && (
        <div className="discovery-map-panel">
          <Suspense fallback={<p role="status">Loading map…</p>}>
            <DiscoveryMap
              anchor={anchor}
              places={places}
              selectedId={selectedPlaceId}
              onSelectPlace={setSelectedPlaceId}
              onSelectAnchor={(point) => {
                if (!isInNewYorkCity(point)) {
                  setMessage('Choose a location inside New York City.');
                  return;
                }
                choose(point);
              }}
              onBoundsChange={(bounds, movedByUser) =>
                setVisibleBounds((previous) =>
                  movedByUser || previous ? bounds : null,
                )
              }
            />
          </Suspense>
        </div>
      )}
      {showMap && visibleBounds && (
        <button
          type="button"
          className="primary-button compact search-area"
          disabled={searching || offline}
          onClick={() => void search(visibleBounds)}
        >
          Search This Area
        </button>
      )}
      {offline && (
        <p role="status">
          Live discovery is unavailable offline. The curated catalog is still
          available.
        </p>
      )}
      {message && !offline && (
        <p className="nearby-message" role="status">
          {message}
        </p>
      )}
      {searching && (
        <p role="status" className="nearby-message">
          Searching{' '}
          {searchedArea?.kind === 'viewport'
            ? 'this area'
            : `around ${anchor?.label}`}
          …
        </p>
      )}
      {places.length > 0 && (
        <ul className="nearby-results">
          {places.map((place) => {
            const venue = action?.resolve(place, category);
            const availability = venue && action?.availability(venue);
            return (
              <li
                key={place.id}
                className={selectedPlaceId === place.id ? 'selected-place' : ''}
                id={`place-${encodeURIComponent(place.id)}`}
              >
                <h3>
                  {showMap ? (
                    <button
                      type="button"
                      className="place-map-focus"
                      aria-pressed={selectedPlaceId === place.id}
                      onClick={() => setSelectedPlaceId(place.id)}
                    >
                      {place.name}
                    </button>
                  ) : (
                    place.name
                  )}
                </h3>
                {place.address && <p>{place.address}</p>}
                <div className="nearby-meta">
                  <span>{place.categories.join(' · ')}</span>
                  <span>
                    Approx.{' '}
                    {distanceLabel(
                      place,
                      searchedArea?.kind === 'viewport'
                        ? {
                            lat: (searchedArea.south + searchedArea.north) / 2,
                            lng: (searchedArea.west + searchedArea.east) / 2,
                          }
                        : (anchor ?? place),
                    )}
                  </span>
                </div>
                {action && venue && (
                  <details>
                    <summary>Visit information</summary>
                    <p>
                      {isLiveVenue(venue)
                        ? `Hours unverified · Price unknown · Estimated visit ${venue.dwellTimeMinutes} min`
                        : `Curated catalog match · ${venue.dwellTimeMinutes} min visit`}
                    </p>
                    {availability && !isLiveVenue(venue) && (
                      <p>
                        {availability.label}
                        {availability.message && ` · ${availability.message}`}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={
                        availability?.status === 'closed' ||
                        (foodOnly && venue.category !== 'Food')
                      }
                      className="ghost-button"
                      onClick={() => {
                        const applied = action.select(venue);
                        setMessage(
                          applied
                            ? 'Venue added to your itinerary.'
                            : 'This venue could not be scheduled. Your itinerary is unchanged.',
                        );
                      }}
                    >
                      {action.label} {place.name}
                    </button>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {nextOffset !== null && searchedArea && (
        <button
          type="button"
          className="ghost-button nearby-more"
          disabled={searching || offline}
          onClick={() => void search(searchedArea, nextOffset)}
        >
          Load more
        </button>
      )}
      {attribution.length > 0 && (
        <p className="nearby-attribution">
          {attribution.map((item, index) => (
            <span key={item.url}>
              {index > 0 ? ' · ' : ''}
              <a href={item.url} target="_blank" rel="noreferrer">
                {item.label}
              </a>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
