import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { enablePearMarkerKeyboard, pearMarker } from '../maps/pearMarker';
import { projectRoute } from './itineraryRouteGeometry';
import { useItineraryRoutes } from './useItineraryRoutes';
import {
  instantMapView,
  geoapifyMapAttribution,
  useGeoapifyTiles,
  useLeafletMap,
  crossesMapSeam,
  mapLongitude,
  showWorldOverview,
} from '../maps/useLeafletMap';

// Keep pin artwork clear of the side controls and attribution.
const controlPadding = 82;
const pinTopPadding = 64;
const attributionPadding = 48;
const paddingTopLeft = L.point(controlPadding, pinTopPadding);
const paddingBottomRight = L.point(controlPadding, attributionPadding);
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
  mobileMapVisible: boolean;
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
  mobileMapVisible,
}: ItineraryMapProps) {
  const element = useRef<HTMLDivElement>(null);
  const shifted = crossesMapSeam(stops[0]?.venue.lng ?? destination?.lng ?? 0);
  const map = useLeafletMap(element, shifted, false);
  const markers = useRef(new Map<string, L.Marker>());
  const fittedDay = useRef<{ map: L.Map; day: number; tripId: string }>(
    undefined,
  );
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
      // Let fitBounds run before Leaflet enforces world bounds on resize's moveend.
      instance.invalidateSize({ pan: false, debounceMoveend: true });
      if (visits.length) {
        const bounds = L.latLngBounds(visits.map(({ point }) => point));
        // On a narrow map, fit at the available tile level to avoid loading
        // a larger grid of street tiles for a fractional zoom.
        const zoom =
          instance.getSize().x <= 440
            ? Math.floor(
                instance.getBoundsZoom(
                  bounds,
                  false,
                  paddingTopLeft.add(paddingBottomRight),
                ),
              )
            : 15;
        instance.fitBounds(bounds, {
          ...instantMapView,
          paddingTopLeft,
          paddingBottomRight,
          maxZoom: Math.min(15, zoom),
        });
      } else if (destinationLat !== undefined && destinationLng !== undefined) {
        instance.setView([destinationLat, destinationLng], 12, instantMapView);
      } else showWorldOverview(instance);
    },
    [destinationLat, destinationLng, visits],
  );

  useLayoutEffect(() => {
    const container = element.current;
    const instance = map.current;
    if (!container || !instance) return;
    if (
      fittedDay.current?.map === instance &&
      fittedDay.current.day === day &&
      fittedDay.current.tripId === tripId
    )
      return;

    const fitWhenVisible = () => {
      if (
        container.clientWidth <= controlPadding * 2 ||
        container.clientHeight <= pinTopPadding + attributionPadding
      )
        return false;
      fitDay(instance);
      fittedDay.current = { map: instance, day, tripId };
      return true;
    };
    if (fitWhenVisible()) return;
    const observer = new ResizeObserver(() => {
      if (fitWhenVisible()) observer.disconnect();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [day, fitDay, map, mobileMapVisible, tripId]);

  useGeoapifyTiles(
    map,
    !offline && (Boolean(destination) || visits.length > 0),
    shifted,
    setTileError,
    true,
  );

  useLayoutEffect(() => {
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

  useLayoutEffect(() => {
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
        icon: pearMarker({
          kind: 'itinerary',
          number: lead.number,
          meal: group.every(({ meal }) => meal),
          additionalStops: group.length - 1,
        }),
        title,
      }).addTo(layers);
      enablePearMarkerKeyboard(marker);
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

  useLayoutEffect(() => {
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
  }, [selectedId, visits]);

  useLayoutEffect(() => {
    const selected = selectedId ? markers.current.get(selectedId) : undefined;
    if (selected && element.current?.clientWidth) {
      map.current?.panInside(selected.getLatLng(), {
        animate: false,
        padding: [35, 35],
      });
    }
  }, [map, selectedId]);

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
