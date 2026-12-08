import { useCallback, useEffect, useRef, useState } from 'react';
import * as L from 'leaflet';
import type {
  DiscoveryPlace,
  LocationSuggestion,
  NearbyArea,
} from '../../../lib/discovery/types';
import {
  useGeoapifyTiles,
  useLeafletMap,
  useMapViewport,
  crossesMapSeam,
  mapLongitude,
  showWorldOverview,
} from '../../maps/useLeafletMap';
import { areaCenter } from '../../../lib/discovery/nearbyArea';
import { MapCanvas } from '../../maps/MapCanvas';
import './DiscoveryMap.css';

interface DiscoveryMapProps {
  anchor: LocationSuggestion | null;
  searchArea?: NearbyArea;
  offline: boolean;
  places: DiscoveryPlace[];
  selectedId: string | null;
  onSelectPlace: (id: string) => void;
  onSelectAnchor: (anchor: LocationSuggestion) => void;
  onBoundsChange: (
    area: Extract<NearbyArea, { kind: 'viewport' }>,
    movedByUser: boolean,
  ) => void;
}

const searchPadding = 18;

const anchorIcon = L.divIcon({
  className: 'discovery-anchor-marker',
  html: '<span aria-hidden="true">●</span>',
  iconSize: [30, 30],
  iconAnchor: [15, 15],
});
const placeIcon = L.divIcon({
  className: 'discovery-place-marker',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

export default function DiscoveryMap({
  anchor,
  searchArea,
  offline,
  places,
  selectedId,
  onSelectPlace,
  onSelectAnchor,
  onBoundsChange,
}: DiscoveryMapProps) {
  const element = useRef<HTMLDivElement>(null);
  const reference = searchArea
    ? areaCenter(searchArea).lng
    : (anchor?.lng ?? 0);
  const shifted = crossesMapSeam(reference);
  const map = useLeafletMap(element, shifted);
  const markers = useRef(new Map<string, L.Marker>());
  const anchorMarker = useRef<L.Marker | null>(null);
  const programmatic = useRef(false);
  const [tileError, setTileError] = useState(false);
  const anchorLat = anchor?.lat;
  const anchorLng = anchor ? mapLongitude(anchor.lng, shifted) : undefined;

  const fitSearchArea = useCallback(
    (instance: L.Map) => {
      programmatic.current = true;
      if (searchArea?.kind === 'viewport') {
        const west = mapLongitude(searchArea.west, shifted);
        const east = west + (searchArea.east - searchArea.west);
        instance.fitBounds(
          [
            [searchArea.south, west],
            [searchArea.north, east],
          ],
          { animate: false },
        );
      } else if (searchArea?.kind === 'radius') {
        const { center, radiusMeters } = searchArea;
        instance.fitBounds(
          L.latLng(center.lat, mapLongitude(center.lng, shifted)).toBounds(
            radiusMeters * 2,
          ),
          {
            maxZoom: 15,
            animate: false,
            padding: [searchPadding, searchPadding],
          },
        );
      } else if (anchorLat !== undefined && anchorLng !== undefined) {
        instance.setView([anchorLat, anchorLng], 13, { animate: false });
      } else showWorldOverview(instance);
      programmatic.current = false;
    },
    [anchorLat, anchorLng, searchArea, shifted],
  );

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    function publishBounds() {
      if (!instance) return;
      const bounds = instance.getBounds();
      onBoundsChange(
        {
          kind: 'viewport',
          west: bounds.getWest(),
          south: bounds.getSouth(),
          east: bounds.getEast(),
          north: bounds.getNorth(),
        },
        !programmatic.current,
      );
    }
    function pickAnchor(event: L.LeafletMouseEvent) {
      const { lat, lng } = event.latlng.wrap();
      onSelectAnchor({
        id: `map:${lat},${lng}`,
        label: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        lat,
        lng,
      });
    }
    instance.on('moveend', publishBounds).on('click', pickAnchor);
    return () => {
      instance.off('moveend', publishBounds).off('click', pickAnchor);
    };
  }, [map, onBoundsChange, onSelectAnchor]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    if (anchorLat === undefined || anchorLng === undefined) {
      anchorMarker.current?.remove();
      anchorMarker.current = null;
      return;
    }
    const point: L.LatLngTuple = [anchorLat, anchorLng];
    if (!anchorMarker.current)
      anchorMarker.current = L.marker(point, {
        icon: anchorIcon,
        title: 'Search anchor',
        interactive: false,
      }).addTo(instance);
    else anchorMarker.current.setLatLng(point);
  }, [anchorLat, anchorLng, map]);

  useMapViewport(map, fitSearchArea, searchPadding);

  useGeoapifyTiles(
    map,
    Boolean(anchor || searchArea) && !offline,
    shifted,
    setTileError,
  );

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const ids = new Set(places.map(({ id }) => id));
    for (const [id, marker] of markers.current) {
      if (ids.has(id)) continue;
      marker.remove();
      markers.current.delete(id);
    }
    for (const place of places) {
      let marker = markers.current.get(place.id);
      const lng = mapLongitude(place.lng, shifted);
      if (!marker) {
        const label = document.createElement('span');
        label.textContent = place.name;
        marker = L.marker([place.lat, lng], {
          icon: placeIcon,
          title: place.name,
        })
          .addTo(instance)
          .bindTooltip(label);
        markers.current.set(place.id, marker);
      } else marker.setLatLng([place.lat, lng]);
      marker.off('click').on('click', () => onSelectPlace(place.id));
      marker.setZIndexOffset(place.id === selectedId ? 1000 : 0);
      marker
        .getElement()
        ?.classList.toggle('selected-marker', place.id === selectedId);
    }
  }, [places, selectedId, onSelectPlace, map, shifted]);

  useEffect(() => {
    const instance = map.current;
    const selected = selectedId ? markers.current.get(selectedId) : undefined;
    if (instance && selected) {
      programmatic.current = true;
      instance.panTo(selected.getLatLng(), { animate: false });
      programmatic.current = false;
      selected.openTooltip();
    }
  }, [selectedId, map]);

  return (
    <>
      <MapCanvas
        element={element}
        className="discovery-map"
        role="application"
        label="Map of nearby places"
        recenter={() => {
          if (map.current) fitSearchArea(map.current);
        }}
      />
      {(offline ||
        tileError ||
        !import.meta.env.VITE_GEOAPIFY_API_KEY?.trim()) && (
        <p className="discovery-tile-status" role="status">
          Map tiles are unavailable. You can still search and browse results.
        </p>
      )}
    </>
  );
}
