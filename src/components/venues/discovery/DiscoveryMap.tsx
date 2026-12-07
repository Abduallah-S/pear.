import { useEffect, useRef, useState } from 'react';
import * as L from 'leaflet';
import type {
  DiscoveryPlace,
  LocationSuggestion,
  NearbyArea,
} from '../../../lib/discovery/types';
import './DiscoveryMap.css';

interface DiscoveryMapProps {
  anchor: LocationSuggestion | null;
  places: DiscoveryPlace[];
  selectedId: string | null;
  onSelectPlace: (id: string) => void;
  onSelectAnchor: (anchor: LocationSuggestion) => void;
  onBoundsChange: (
    area: Extract<NearbyArea, { kind: 'viewport' }>,
    movedByUser: boolean,
  ) => void;
}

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
  places,
  selectedId,
  onSelectPlace,
  onSelectAnchor,
  onBoundsChange,
}: DiscoveryMapProps) {
  const element = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const anchorMarker = useRef<L.Marker | null>(null);
  const programmatic = useRef(false);
  const [tileError, setTileError] = useState(false);
  const key = import.meta.env.VITE_GEOAPIFY_API_KEY?.trim();
  const initialAnchor = useRef(anchor);
  const anchorLat = anchor?.lat;
  const anchorLng = anchor?.lng;

  useEffect(() => {
    if (!element.current) return;
    const point = initialAnchor.current;
    const instance = L.map(element.current, {
      scrollWheelZoom: false,
      minZoom: 2,
    }).setView(point ? [point.lat, point.lng] : [20, 0], point ? 13 : 2);
    instance.attributionControl?.setPrefix(false);
    instance.attributionControl?.addAttribution(
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · Powered by <a href="https://www.geoapify.com/">Geoapify</a>',
    );
    if (key) {
      const tiles = L.tileLayer(
        `https://maps.geoapify.com/v1/tile/osm-carto/{z}/{x}/{y}.png?apiKey=${encodeURIComponent(key)}`,
        { maxZoom: 20 },
      );
      tiles.on('tileerror', () => setTileError(true));
      tiles.addTo(instance);
    }
    map.current = instance;
    const ownedMarkers = markers.current;
    return () => {
      instance.remove();
      map.current = null;
      ownedMarkers.clear();
      anchorMarker.current = null;
    };
  }, [key]);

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
  }, [onBoundsChange, onSelectAnchor]);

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
    programmatic.current = true;
    instance.setView(point, Math.max(13, instance.getZoom()), {
      animate: false,
    });
    programmatic.current = false;
  }, [anchorLat, anchorLng]);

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
      const lng =
        place.lng +
        360 * Math.round((instance.getCenter().lng - place.lng) / 360);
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
  }, [places, selectedId, onSelectPlace]);

  useEffect(() => {
    const instance = map.current;
    const selected = selectedId ? markers.current.get(selectedId) : undefined;
    if (instance && selected) {
      programmatic.current = true;
      instance.panTo(selected.getLatLng(), { animate: false });
      programmatic.current = false;
      selected.openTooltip();
    }
  }, [selectedId]);

  return (
    <>
      <div
        ref={element}
        className="discovery-map"
        role="application"
        aria-label="Map of nearby places"
      />
      {tileError && (
        <p role="status">
          Map tiles are unavailable. You can still search and browse results.
        </p>
      )}
    </>
  );
}
