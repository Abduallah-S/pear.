import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as L from 'leaflet';
import type { Coordinates } from '../../lib/discovery/types';
import type { ScheduledStop } from '../../types/trip';
import {
  transportChoiceFor,
  type TransportChoice,
  type TripWithTransportation,
} from '../../engine/recalculate';
import {
  routeKey,
  type RouteLeg,
  type RouteProfile,
} from '../../lib/discovery/itineraryRouting';
import { isCoordinate } from '../../lib/discovery/nearbyArea';
import { MapCanvas } from '../maps/MapCanvas';
import { projectRoute } from './itineraryRouteGeometry';
import { useItineraryRoutes } from './useItineraryRoutes';
import {
  mapAnimationAllowed,
  geoapifyMapAttribution,
  useGeoapifyTiles,
  useLeafletMap,
  crossesMapSeam,
  mapLongitude,
  showWorldOverview,
} from '../maps/useLeafletMap';

const stopPadding = 42;
const routeProfiles = {
  walk: 'walk',
  bike: 'bicycle',
  drive: 'drive',
  subway: null,
  bus: null,
} satisfies Record<TransportChoice['mode'], RouteProfile | null>;

interface ItineraryMapProps {
  destination?: Coordinates;
  stops: readonly ScheduledStop[];
  tripId: string;
  transportation: TripWithTransportation['transportation'];
  day: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  offline: boolean;
}

interface MapVisit {
  id: string;
  name: string;
  number: number;
  point: L.LatLngTuple;
  meal: boolean;
}

function stopGroups(visits: MapVisit[]) {
  const groups = new Map<string, MapVisit[]>();
  for (const visit of visits) {
    const key = visit.point.join(',');
    const group = groups.get(key);
    if (group) group.push(visit);
    else groups.set(key, [visit]);
  }
  return [...groups.values()];
}

export default function ItineraryMap({
  destination,
  stops,
  tripId,
  transportation,
  day,
  selectedId,
  onSelect,
  offline,
}: ItineraryMapProps) {
  const element = useRef<HTMLDivElement>(null);
  const shifted = crossesMapSeam(stops[0]?.venue.lng ?? destination?.lng ?? 0);
  const map = useLeafletMap(element, shifted);
  const markers = useRef(new Map<string, L.Marker>());
  const previousView = useRef('');
  const [tileError, setTileError] = useState(false);
  const destinationLat = destination?.lat;
  const destinationLng = destination
    ? mapLongitude(destination.lng, shifted)
    : undefined;
  const visits = useMemo(() => {
    return stops.flatMap(({ id, venue, isMealSlot }, index): MapVisit[] =>
      Number.isFinite(venue.lat) && Number.isFinite(venue.lng)
        ? [
            {
              id,
              name: venue.name,
              number: index + 1,
              point: [venue.lat, mapLongitude(venue.lng, shifted)],
              meal: Boolean(isMealSlot),
            },
          ]
        : [],
    );
  }, [stops, shifted]);
  const { connections, legs } = useMemo(() => {
    const legs: RouteLeg[] = [];
    const connections = stops.slice(1).flatMap((stop, index) => {
      const { venue: origin } = stops[index];
      const { venue: destination } = stop;
      if (
        !isCoordinate(origin.lat, origin.lng) ||
        !isCoordinate(destination.lat, destination.lng) ||
        (origin.lat === destination.lat &&
          mapLongitude(origin.lng, false) ===
            mapLongitude(destination.lng, false))
      )
        return [];
      const mode =
        transportChoiceFor(transportation, origin, destination, stop.dayNumber)
          ?.mode ?? 'walk';
      const profile = routeProfiles[mode];
      const leg = profile ? { origin, destination, profile } : undefined;
      if (leg) legs.push(leg);
      return [
        {
          key: leg && routeKey(leg),
          fallback: [[origin, destination]],
        },
      ];
    });
    return { connections, legs };
  }, [stops, transportation]);
  const { geometry, loading } = useItineraryRoutes(
    legs,
    JSON.stringify([tripId, day]),
    offline,
  );
  const mappedCount = connections.filter(
    ({ key }) => key && geometry.has(key),
  ).length;
  const isRouting = connections.some(({ key }) => key && loading.has(key));

  const fitDay = useCallback(
    (instance: L.Map) => {
      instance.invalidateSize({ animate: false });
      if (visits.length) {
        instance.fitBounds(L.latLngBounds(visits.map(({ point }) => point)), {
          animate: false,
          padding: [stopPadding, stopPadding],
          maxZoom: 15,
        });
      } else if (destinationLat !== undefined && destinationLng !== undefined) {
        instance.setView([destinationLat, destinationLng], 12, {
          animate: false,
        });
      } else showWorldOverview(instance);
    },
    [destinationLat, destinationLng, visits],
  );

  useEffect(() => {
    const container = element.current;
    const instance = map.current;
    if (!container || !instance) return;
    const view = JSON.stringify([
      day,
      visits.map(({ point }) => point),
      destinationLat,
      destinationLng,
    ]);
    function fitWhenVisible() {
      if (
        !container ||
        container.clientWidth <= stopPadding * 2 ||
        container.clientHeight <= stopPadding * 2 ||
        previousView.current === view
      )
        return;
      previousView.current = view;
      if (instance) fitDay(instance);
    }
    fitWhenVisible();
    const observer = new ResizeObserver(fitWhenVisible);
    observer.observe(container);
    return () => observer.disconnect();
  }, [day, destinationLat, destinationLng, fitDay, map, visits]);

  useGeoapifyTiles(
    map,
    !offline && (Boolean(destination) || visits.length > 0),
    shifted,
    setTileError,
  );

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const layers = L.layerGroup().addTo(instance);
    for (const { key, fallback } of connections) {
      const route = key ? geometry.get(key) : undefined;
      L.polyline(projectRoute(route ?? fallback, shifted), {
        className: route ? 'mapped-route' : 'approximate-connections',
        color: route ? 'var(--pear-forest)' : 'var(--pear-approximate-route)',
        dashArray: route ? undefined : '7 7',
        weight: route ? 4 : 3,
        interactive: false,
        attribution: route ? geoapifyMapAttribution : undefined,
      }).addTo(layers);
    }
    return () => {
      layers.remove();
    };
  }, [connections, geometry, map, shifted]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const layers = L.layerGroup().addTo(instance);
    const markerIndex = markers.current;
    for (const group of stopGroups(visits)) {
      const lead = group[0];
      const numbers = group.map(({ number }) => number);
      const title =
        group.length === 1
          ? `Stop ${lead.number}: ${lead.name}`
          : `Stops ${numbers.join(', ')} at this location`;
      const marker = L.marker(lead.point, {
        icon: L.divIcon({
          className: group.every(({ meal }) => meal)
            ? 'itinerary-pin meal-marker'
            : 'itinerary-pin',
          html: `<span aria-hidden="true">${numbers.join('·')}</span>`,
          iconSize: [
            group.length > 1 ? Math.max(44, numbers.length * 14) : 36,
            36,
          ],
        }),
        title,
      }).addTo(layers);
      marker.getElement()?.setAttribute('aria-label', title);
      group.forEach(({ id }) => markerIndex.set(id, marker));
      if (group.length === 1) {
        marker.on('click', () => onSelect(lead.id));
      } else {
        const choices = document.createElement('div');
        choices.className = 'itinerary-pin-choices';
        for (const visit of group) {
          const choice = document.createElement('button');
          choice.type = 'button';
          choice.textContent = `${visit.number}. ${visit.name}`;
          choice.addEventListener('click', () => {
            marker.closePopup();
            onSelect(visit.id);
          });
          choices.append(choice);
        }
        marker.bindPopup(choices);
      }
    }
    return () => {
      layers.remove();
      markerIndex.clear();
    };
  }, [map, onSelect, visits]);

  useEffect(() => {
    const instance = map.current;
    const selected = selectedId ? markers.current.get(selectedId) : undefined;
    for (const marker of new Set(markers.current.values())) {
      marker.setZIndexOffset(marker === selected ? 1000 : 0);
      marker
        .getElement()
        ?.classList.toggle('selected-marker', marker === selected);
      marker
        .getElement()
        ?.setAttribute('aria-pressed', String(marker === selected));
    }
    const container = element.current;
    if (!instance || !selected || !container) return;
    function panWhenVisible() {
      if (container?.clientWidth && instance && selected)
        instance.panInside(selected.getLatLng(), {
          animate: mapAnimationAllowed(),
          padding: [35, 35],
        });
    }
    if (container.clientWidth) {
      panWhenVisible();
      return;
    }
    const observer = new ResizeObserver(() => {
      if (!container.clientWidth) return;
      panWhenVisible();
      observer.disconnect();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [map, selectedId, visits]);

  return (
    <figure className="workspace-map itinerary-map">
      <MapCanvas
        element={element}
        label={`Itinerary map for day ${day}`}
        recenter={() => {
          if (map.current) fitDay(map.current);
        }}
      />
      <figcaption>
        <strong>Day {day} on the map</strong>
        {connections.length > 0 ? (
          <>
            <div className="itinerary-route-legend">
              <span>Mapped route</span>
              <span>Approximate connection</span>
            </div>
            <span className="sr-only" role="status">
              {mappedCount} of {connections.length} connections mapped.
              {isRouting && ' Loading routes.'}
            </span>
          </>
        ) : visits.length ? (
          'Pins match the stops on your itinerary.'
        ) : (
          'Add a stop to see it on the map.'
        )}
        {(offline ||
          tileError ||
          !import.meta.env.VITE_GEOAPIFY_API_KEY?.trim()) && (
          <span className="map-availability" role="status">
            Street tiles are unavailable.
            {visits.length > 0 && ' Your stops are still marked.'}
          </span>
        )}
      </figcaption>
    </figure>
  );
}
