import { calculateDistanceMiles } from '../../../engine/haversine';
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Search } from 'lucide-react';
import { VenueMedia } from '../VenueMedia';
import type { Category, Venue } from '../../../types/trip';
import {
  DISCOVERY_ATTRIBUTION,
  geoapifyDiscovery,
} from '../../../lib/discovery/geoapify';
import {
  areaCenter,
  geoapifyAreaFilter,
  SEARCH_RADII,
  viewportSearchArea,
} from '../../../lib/discovery/nearbyArea';
import { DISCOVERY_CATEGORIES, useNearbySearch } from './useNearbySearch';

import type {
  Coordinates,
  DiscoveryPlace,
  NearbyArea,
  LocationSuggestion,
  NearbyResult,
} from '../../../lib/discovery/types';
import type { ManualVenueAvailability } from '../../../lib/venueFilters';
import { isLiveVenue } from '../../../lib/discovery/liveVenue';
import { fitsDestination } from '../../../lib/discovery/selectedItinerary';
import type { SelectedPlace } from '../../../lib/storage/selectedPlaces';
import './NearbyDiscovery.css';

const DiscoveryMap = lazy(() => import('./DiscoveryMap'));
const discovery = geoapifyDiscovery;

function distanceLabel(place: DiscoveryPlace, anchor: Coordinates) {
  const miles = calculateDistanceMiles(anchor, place);
  return miles < 0.1 ? 'less than 0.1 mi' : `about ${miles.toFixed(1)} mi`;
}

function suggestionLabel({
  label,
  city,
  country,
  countryCode,
}: LocationSuggestion) {
  const labelParts = label
    .toLocaleLowerCase()
    .split(',')
    .map((part) => part.trim());
  const additions = [city, country ?? countryCode].filter(
    (part) => part && !labelParts.includes(part.toLocaleLowerCase()),
  );
  return [label, ...new Set(additions)].join(' · ');
}

function failureMessage(result: Exclude<NearbyResult, { kind: 'results' }>) {
  switch (result.kind) {
    case 'missing-key':
      return 'Nearby search is not configured for this app.';
    case 'rate-limited':
      return 'Geoapify’s daily or request quota has been reached. Try again later.';
    case 'timed-out':
      return 'Location search timed out. Try again.';
    case 'unauthorized':
      return 'Geoapify rejected this app’s key.';
    case 'aborted':
      return '';
    default:
      return 'Location search is unavailable. Check your connection and try again.';
  }
}

interface NearbyDiscoveryProps {
  offline: boolean;
  destinationOnly?: boolean;
  searchOnOpen?: boolean;
  className?: string;
  initialAnchor?: LocationSuggestion;
  offlineDestination?: LocationSuggestion;
  onChooseOfflineDestination?: () => void;
  onAnchorChange?: (anchor: LocationSuggestion | null) => void;
  onGlobeSelectionReady?: (
    select: ((suggestion: LocationSuggestion) => void) | null,
  ) => void;
  foodOnly?: boolean;
  selectedPlaces: readonly SelectedPlace[];
  onTogglePlace: (
    place: DiscoveryPlace,
    destination: LocationSuggestion,
  ) => void;
  onRemovePlace: (id: string) => void;
  onClearDestination: (destinationId: string) => void;
  onPlanSelected?: () => void;
  action?: {
    label: string;
    resolve: (place: DiscoveryPlace, category: Category) => Venue | undefined;
    availability: (venue: Venue) => ManualVenueAvailability | undefined;
    error?: string | null;
    dayNumbers?: number[];
    activeDay?: number;
    select: (venue: Venue, day?: number) => boolean | Promise<boolean>;
  };
}

export function NearbyDiscovery({
  offline,
  destinationOnly = false,
  searchOnOpen = false,
  className,
  initialAnchor,
  offlineDestination,
  onChooseOfflineDestination,
  onAnchorChange,
  onGlobeSelectionReady,
  foodOnly,
  action,
  selectedPlaces,
  onTogglePlace,
  onPlanSelected,
  onRemovePlace,
  onClearDestination,
}: NearbyDiscoveryProps) {
  const id = useId();
  const titleId = `${id}-title`;
  const locationId = `${id}-location`;
  const suggestionsId = `${id}-suggestions`;
  const [openingAnchor] = useState(
    !offline && searchOnOpen ? initialAnchor : undefined,
  );
  const [text, setText] = useState(initialAnchor?.label ?? '');
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [anchor, setAnchor] = useState<LocationSuggestion | null>(
    initialAnchor ?? null,
  );
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const [category, setCategory] = useState<Category>('Food');
  const [expandedCategories, setExpandedCategories] = useState<Set<Category>>(
    new Set(['Food']),
  );
  const [radius, setRadius] = useState<number>(1000);
  const [message, setMessage] = useState('');
  const [findingLocations, setFindingLocations] = useState(false);
  const [hasLocationAttribution, setHasLocationAttribution] = useState(false);
  const [showMap, setShowMap] = useState(
    () =>
      !destinationOnly &&
      typeof window !== 'undefined' &&
      window.matchMedia('(min-width: 900px)').matches,
  );
  const [visibleBounds, setVisibleBounds] = useState<Extract<
    NearbyArea,
    { kind: 'viewport' }
  > | null>(null);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const { results, clear, search, loadPage } = useNearbySearch(
    foodOnly,
    openingAnchor,
  );
  const page = results?.pages[category];
  const selectedIds = new Set(selectedPlaces.map(({ place }) => place.id));
  const searchedArea = results?.area;
  const viewportArea =
    visibleBounds && viewportSearchArea(visibleBounds, radius);
  const attribution =
    hasLocationAttribution || results?.hasResults ? DISCOVERY_ATTRIBUTION : [];

  const browseRegion = useRef<HTMLDivElement>(null);
  const [revealedResult, setRevealedResult] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!revealedResult) return;
    const row = document.getElementById(revealedResult);
    if (row && browseRegion.current?.contains(row)) {
      row.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      row
        .querySelector<HTMLButtonElement>('.place-map-focus')
        ?.focus({ preventScroll: true });
    }
  }, [revealedResult]);

  const autocompleteController = useRef<AbortController | null>(null);
  const reverseController = useRef<AbortController | null>(null);
  const globeSelection = useRef<((suggestion: LocationSuggestion) => void) | null>(null);

  useEffect(() => {
    globeSelection.current = (suggestion) => choose(suggestion, true);
  });

  useEffect(() => {
    if (!onGlobeSelectionReady) return;
    onGlobeSelectionReady((suggestion) =>
      globeSelection.current?.(suggestion),
    );
    return () => onGlobeSelectionReady(null);
  }, [onGlobeSelectionReady]);

  useEffect(() => {
    if (offline || text.trim().length < 3 || anchor?.label === text) {
      return;
    }
    const controller = new AbortController();
    autocompleteController.current?.abort();
    autocompleteController.current = controller;
    const timer = window.setTimeout(async () => {
      setFindingLocations(true);
      const result = await discovery.searchLocations(
        text.trim(),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setFindingLocations(false);
      setSuggestions(result.kind === 'results' ? result.suggestions : []);
      if (result.kind === 'results' && result.suggestions.length)
        setHasLocationAttribution(true);
      setMessage(
        result.kind === 'results'
          ? result.suggestions.length
            ? ''
            : 'No locations found.'
          : result.kind === 'missing-key'
            ? 'Location search is not configured for this app.'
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
    const cancelReverse = () => reverseController.current?.abort();
    window.addEventListener('offline', cancelReverse);
    return () => {
      window.removeEventListener('offline', cancelReverse);
      cancelReverse();
    };
  }, []);

  function startSearch(area: NearbyArea) {
    if (offline) return;
    setMessage('');
    setSelectedPlaceId(null);
    search(area);
  }

  function searchAround(center: Coordinates, radiusMeters = radius) {
    startSearch({ kind: 'radius', center, radiusMeters });
  }

  function choose(suggestion: LocationSuggestion, fromMap = false) {
    if (offline && fromMap) {
      setMessage('Connect to verify a location from the globe.');
      return;
    }
    autocompleteController.current?.abort();
    reverseController.current?.abort();
    setFindingLocations(false);
    setMessage('');
    setAnchor(suggestion);
    onAnchorChange?.(suggestion);
    setText(suggestion.label);
    setSuggestions([]);
    setVisibleBounds(null);
    if (!destinationOnly) searchAround(suggestion);
    if (
      offline ||
      suggestion === offlineDestination ||
      (!fromMap &&
        suggestion.city &&
        suggestion.countryCode &&
        suggestion.timeZone)
    )
      return;

    const controller = new AbortController();
    reverseController.current = controller;
    void discovery
      .reverseLocation(suggestion, controller.signal)
      .then((result) => {
        if (controller.signal.aborted || result.kind !== 'results') return;
        const match = result.suggestions[0];
        if (!match) return;
        const updated = {
          ...suggestion,
          label: fromMap ? match.label : suggestion.label,
          city: suggestion.city ?? match.city,
          region: suggestion.region ?? match.region,
          country: suggestion.country ?? match.country,
          countryCode: suggestion.countryCode ?? match.countryCode,
          timeZone: suggestion.timeZone ?? match.timeZone,
        };
        setAnchor(updated);
        setText(updated.label);
        setHasLocationAttribution(true);
        onAnchorChange?.(updated);
      });
  }

  function focusPlace(placeId: string) {
    const match = page?.ids.includes(placeId)
      ? category
      : DISCOVERY_CATEGORIES.find((item) =>
          results?.pages[item]?.ids.includes(placeId),
        );
    if (!match) return;
    setCategory(match);
    setExpandedCategories((current) => new Set(current).add(match));
    setSelectedPlaceId(placeId);
    setRevealedResult(`${id}-${match}-${encodeURIComponent(placeId)}`);
  }

  const locationPicker = (
    <>
      <label className="discovery-label" htmlFor={locationId}>
        {destinationOnly ? 'Destination' : 'Address, landmark, or neighborhood'}
      </label>
      <div className="suggestion-wrap">
        <Search className="suggestion-icon" size={17} aria-hidden="true" />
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
            autocompleteController.current?.abort();
            reverseController.current?.abort();
            setFindingLocations(false);
            setText(event.target.value);
            setAnchor(null);
            onAnchorChange?.(null);
            setSuggestions([]);
            setMessage('');
            setSelectedPlaceId(null);
            clear();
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
              setFindingLocations(false);
            }
          }}
          placeholder={
            destinationOnly
              ? 'Search a destination'
              : 'Search an address or landmark'
          }
        />
        {suggestions.length > 0 && (
          <ul
            className="location-suggestions"
            id={suggestionsId}
            role="listbox"
          >
            {suggestions.map((suggestion, index) => (
              <li key={suggestion.id} role="presentation">
                <button
                  type="button"
                  id={`${suggestionsId}-${index}`}
                  role="option"
                  aria-selected={index === activeSuggestion}
                  tabIndex={-1}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(suggestion)}
                >
                  <span>{suggestionLabel(suggestion)}</span>
                  {suggestion.originalLabel && (
                    <small className="place-original-name">
                      {suggestion.originalLabel}
                    </small>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
  const attributionLinks = (
    <>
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
    </>
  );
  if (destinationOnly)
    return (
      <div>
        {locationPicker}
        {((findingLocations && !offline) || message) && (
          <p className="setup-help" role="status">
            {findingLocations && !offline
              ? 'Looking up destinations…'
              : message}
          </p>
        )}
        {offlineDestination && !anchor && (message || offline) && (
          <button
            type="button"
            className="ghost-button mt-2"
            onClick={() => {
              choose(offlineDestination);
              setHasLocationAttribution(false);
              onChooseOfflineDestination?.();
              document.getElementById(locationId)?.focus();
            }}
          >
            Plan NYC offline
          </button>
        )}
        {attributionLinks}
      </div>
    );

  return (
    <section
      className={`nearby-discovery${className ? ` ${className}` : ''}`}
      aria-labelledby={titleId}
      data-map-open={showMap}
    >
      <div className="nearby-primary">
        <div className="nearby-heading">
          <h2 id={titleId} className="sr-only">
            Find places nearby
          </h2>
        </div>
        {locationPicker}
        <div className="nearby-controls">
          <label>
            Focus category
            <select
              aria-label="Focus category"
              value={category}
              onChange={(event) => {
                const next = event.target.value as Category;
                setCategory(next);
                setExpandedCategories(new Set([next]));
                setSelectedPlaceId(null);
              }}
            >
              {(foodOnly ? ['Food' as const] : DISCOVERY_CATEGORIES).map(
                (item) => {
                  const state = results?.pages[item];
                  return (
                    <option key={item} value={item}>
                      {item}
                      {state &&
                        ` (${state.loading ? 'loading' : state.failure ? 'failed' : state.ids.length})`}
                    </option>
                  );
                },
              )}
            </select>
          </label>
          <label>
            Radius
            <select
              value={radius}
              onChange={(event) => {
                const meters = Number(event.target.value);
                setRadius(meters);
                if (anchor) searchAround(anchor, meters);
              }}
            >
              {SEARCH_RADII.map((item) => (
                <option value={item} key={item}>
                  {item >= 1000 ? `${item / 1000} km` : `${item} m`}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="primary-button compact"
            disabled={!anchor || page?.loading || offline}
            onClick={() => anchor && searchAround(anchor)}
          >
            Search nearby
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
        {offline ? (
          <p role="status" className="nearby-message">
            Live discovery is unavailable offline.
          </p>
        ) : !import.meta.env.VITE_GEOAPIFY_API_KEY?.trim() ? (
          <p role="status" className="nearby-message">
            Live discovery is unavailable because the provider is not
            configured.
          </p>
        ) : !anchor && !text ? (
          <p className="nearby-message">
            Search for a location to find places nearby.
          </p>
        ) : null}
        {action?.dayNumbers && action.error && (
          <p className="nearby-message" role="alert">
            {action.error}
          </p>
        )}
        {findingLocations && !offline && (
          <p className="nearby-message" role="status">
            Looking up locations…
          </p>
        )}
        {message && !offline && (
          <p className="nearby-message" role="status">
            {message}
          </p>
        )}
      </div>
      {showMap && (
        <div className="discovery-map-panel workspace-map">
          <Suspense fallback={<p role="status">Loading map…</p>}>
            <DiscoveryMap
              anchor={anchor}
              searchArea={searchedArea}
              offline={offline}
              places={results ? [...results.places.values()] : []}
              selectedId={selectedPlaceId}
              onSelectPlace={focusPlace}
              onSelectAnchor={(point) => choose(point, true)}
              onBoundsChange={(bounds, movedByUser) =>
                setVisibleBounds((previous) =>
                  movedByUser || previous ? bounds : null,
                )
              }
            />
          </Suspense>
          {visibleBounds && (
            <div className="discovery-map-tools">
              <button
                type="button"
                className="primary-button compact search-area"
                disabled={!viewportArea || offline}
                onClick={() => viewportArea && startSearch(viewportArea)}
              >
                {viewportArea?.kind === 'radius'
                  ? 'Search near map center'
                  : 'Search This Area'}
              </button>
              {!viewportArea && (
                <p className="nearby-message">Zoom in to search this area.</p>
              )}
            </div>
          )}
        </div>
      )}
      <div
        ref={browseRegion}
        className="discovery-categories"
        aria-label="Nearby places by category"
      >
        {(foodOnly ? ['Food' as const] : DISCOVERY_CATEGORIES).map(
          (sectionCategory) => {
            const section = results?.pages[sectionCategory];
            const sectionPlaces = (section?.ids ?? []).flatMap(
              (placeId) => results?.places.get(placeId) ?? [],
            );
            return (
              <section className="discovery-category" key={sectionCategory}>
                <h3>
                  <button
                    type="button"
                    className="category-toggle"
                    aria-expanded={expandedCategories.has(sectionCategory)}
                    onClick={() =>
                      setExpandedCategories((current) => {
                        const next = new Set(current);
                        if (next.has(sectionCategory))
                          next.delete(sectionCategory);
                        else next.add(sectionCategory);
                        return next;
                      })
                    }
                  >
                    <span>{sectionCategory}</span>
                    <span>
                      {section?.loading
                        ? 'Loading…'
                        : section?.failure
                          ? 'Retry needed'
                          : sectionPlaces.length}
                    </span>
                  </button>
                </h3>
                {expandedCategories.has(sectionCategory) &&
                  (section?.failure ? (
                    <p role="status" className="nearby-message">
                      {failureMessage(section.failure.result)}
                      <button
                        type="button"
                        className="ghost-button"
                        onClick={() =>
                          loadPage(sectionCategory, section.failure!.offset)
                        }
                      >
                        Retry {sectionCategory}
                      </button>
                    </p>
                  ) : section?.loading ? (
                    <p role="status" className="nearby-message">
                      Searching for {sectionCategory.toLowerCase()} places…
                    </p>
                  ) : section && !sectionPlaces.length ? (
                    <p role="status" className="nearby-message">
                      No {sectionCategory.toLowerCase()} places found here.
                    </p>
                  ) : sectionPlaces.length > 0 ? (
                    <>
                      <ul className="nearby-results">
                        {sectionPlaces.map((place) => {
                          const selected = selectedIds.has(place.id);
                          const venue = action?.resolve(place, sectionCategory);
                          const availability =
                            venue && action?.availability(venue);
                          return (
                            <li
                              key={place.id}
                              className={
                                selectedPlaceId === place.id
                                  ? 'selected-place'
                                  : selected
                                    ? 'is-saved-place'
                                    : ''
                              }
                              id={`${id}-${sectionCategory}-${encodeURIComponent(place.id)}`}
                            >
                              <div className="discovery-result-heading">
                                <VenueMedia
                                  allowPhotoSearch={false}
                                  venue={
                                    venue ?? {
                                      id: place.id,
                                      name: place.name,
                                      lat: place.lat,
                                      lng: place.lng,
                                      address: place.address ?? '',
                                      category: sectionCategory,
                                    }
                                  }
                                />
                                <div>
                                  <h4>
                                    <button
                                      type="button"
                                      className="place-map-focus"
                                      aria-pressed={
                                        selectedPlaceId === place.id
                                      }
                                      onClick={() => {
                                        setCategory(sectionCategory);
                                        setSelectedPlaceId(place.id);
                                      }}
                                    >
                                      {place.name}
                                      {place.originalName && (
                                        <small className="place-original-name">
                                          {place.originalName}
                                        </small>
                                      )}
                                    </button>
                                  </h4>
                                  {place.address && <p>{place.address}</p>}
                                </div>
                              </div>
                              <div className="nearby-meta">
                                <span>{place.categories.join(' · ')}</span>
                                <span>
                                  {distanceLabel(
                                    place,
                                    searchedArea
                                      ? areaCenter(searchedArea)
                                      : (anchor ?? place),
                                  )}
                                </span>
                              </div>
                              {searchedArea && (
                                <button
                                  type="button"
                                  className={
                                    selected
                                      ? 'ghost-button selected-place-control'
                                      : 'ghost-button'
                                  }
                                  aria-pressed={selected}
                                  onClick={() => {
                                    if (!searchedArea) return;
                                    const center = areaCenter(searchedArea);
                                    const localAnchor =
                                      anchor &&
                                      fitsDestination(anchor, place) &&
                                      calculateDistanceMiles(anchor, center) <=
                                        6
                                        ? anchor
                                        : null;
                                    const label = [
                                      place.city,
                                      place.country ?? place.countryCode,
                                    ]
                                      .filter(Boolean)
                                      .join(', ');
                                    onTogglePlace(
                                      place,
                                      localAnchor ?? {
                                        ...center,
                                        id: label
                                          ? `area:${label}:${place.region ?? ''}`
                                          : geoapifyAreaFilter(searchedArea),
                                        label:
                                          label ||
                                          `${center.lat.toFixed(4)}, ${center.lng.toFixed(4)}`,
                                        city: place.city,
                                        region: place.region,
                                        country: place.country,
                                        countryCode: place.countryCode,
                                        timeZone: place.timeZone,
                                      },
                                    );
                                  }}
                                >
                                  {selected
                                    ? 'Remove from selected places'
                                    : 'Add to selected places'}
                                </button>
                              )}
                              {action?.dayNumbers && !venue && (
                                <p>
                                  This place is outside the active trip’s
                                  destination area.
                                </p>
                              )}
                              {action?.dayNumbers && venue && (
                                <form
                                  className="mt-2 flex flex-wrap gap-2"
                                  onSubmit={async (event) => {
                                    event.preventDefault();
                                    const day = Number(
                                      new FormData(event.currentTarget).get(
                                        'day',
                                      ),
                                    );
                                    setMessage(
                                      (await action.select(venue, day))
                                        ? `${venue.name} added to Day ${day}.`
                                        : '',
                                    );
                                  }}
                                >
                                  <select
                                    key={action.activeDay}
                                    name="day"
                                    defaultValue={action.activeDay}
                                    aria-label={`Itinerary day for ${place.name}`}
                                  >
                                    {action.dayNumbers.map((day) => (
                                      <option value={day} key={day}>
                                        Day {day}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="submit"
                                    className="primary-button compact discovery-commit"
                                    aria-label={`Add ${place.name} to day`}
                                    disabled={availability?.status === 'closed'}
                                  >
                                    Add to day
                                  </button>
                                </form>
                              )}
                              {action && !action.dayNumbers && venue && (
                                <div className="discovery-swap-actions">
                                  <details>
                                    <summary>Visit information</summary>
                                    <p>
                                      {isLiveVenue(venue)
                                        ? `Hours unverified · Estimated visit ${venue.dwellTimeMinutes} min`
                                        : `Curated catalog match · ${venue.dwellTimeMinutes} min visit`}
                                    </p>
                                    {availability && !isLiveVenue(venue) && (
                                      <p>
                                        {availability.label}
                                        {availability.message &&
                                          ` · ${availability.message}`}
                                      </p>
                                    )}
                                  </details>
                                  <button
                                    type="button"
                                    disabled={
                                      availability?.status === 'closed' ||
                                      (foodOnly && venue.category !== 'Food')
                                    }
                                    className="primary-button compact discovery-commit"
                                    onClick={async () =>
                                      setMessage(
                                        (await action.select(venue))
                                          ? 'Venue added to your itinerary.'
                                          : 'This venue could not be scheduled. Your itinerary is unchanged.',
                                      )
                                    }
                                  >
                                    {action.label} {place.name}
                                  </button>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                      {section?.nextOffset != null && (
                        <button
                          type="button"
                          className="ghost-button nearby-more"
                          disabled={section?.loading || offline}
                          onClick={() =>
                            section?.nextOffset != null &&
                            loadPage(sectionCategory, section.nextOffset)
                          }
                        >
                          Load more {sectionCategory}
                        </button>
                      )}
                    </>
                  ) : null)}
              </section>
            );
          },
        )}
      </div>
      <section className="selected-places" aria-labelledby={`${id}-selected`}>
        <div className="selected-places-heading">
          <h3 id={`${id}-selected`}>
            Selected places <span>{selectedPlaces.length}</span>
          </h3>
          <p>Selections stay saved while you explore different destinations.</p>
        </div>
        {selectedPlaces.length === 0 ? (
          <p>No places selected yet.</p>
        ) : (
          <div className="selected-destination-list">
            {[
              ...new Map(
                selectedPlaces.map((item) => [
                  item.destination.id,
                  item.destination,
                ]),
              ).values(),
            ].map((destination) => {
              const group = selectedPlaces.filter(
                (item) => item.destination.id === destination.id,
              );
              return (
                <section key={destination.id} className="selected-destination">
                  <div>
                    <h4>{suggestionLabel(destination)}</h4>
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => onClearDestination(destination.id)}
                    >
                      Clear destination
                    </button>
                  </div>
                  <ul>
                    {group.map(({ place }) => (
                      <li key={place.id}>
                        <span>
                          {place.name}{' '}
                          <small>{place.categories.join(', ')}</small>
                        </span>
                        <button
                          type="button"
                          className="ghost-button"
                          aria-label={`Remove ${place.name}`}
                          onClick={() => onRemovePlace(place.id)}
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
        <button
          type="button"
          className="primary-button compact"
          disabled={!selectedPlaces.length || !onPlanSelected}
          onClick={onPlanSelected}
        >
          Plan selected places
        </button>
        {!onPlanSelected && (
          <p className="selected-places-note">
            Leave the shared trip to plan your saved places.
          </p>
        )}
      </section>
      {attributionLinks}
    </section>
  );
}
