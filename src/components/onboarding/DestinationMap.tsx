import { useCallback, useEffect, useRef, useState } from 'react';
import * as L from 'leaflet';
import pearPin from '../../assets/branding/pear-map-pin.svg';
import { MapCanvas } from '../maps/MapCanvas';
import type { LocationSuggestion } from '../../lib/discovery/types';
import {
  instantMapView,
  useGeoapifyTiles,
  useLeafletMap,
  useMapViewport,
  crossesMapSeam,
  mapLongitude,
  showWorldOverview,
} from '../maps/useLeafletMap';

const destinationIcon = L.icon({
  iconUrl: pearPin,
  className: 'destination-marker',
  iconSize: [39, 46],
  iconAnchor: [20, 44],
  tooltipAnchor: [0, -41],
});

export default function DestinationMap({
  destination,
  offline,
}: {
  destination: LocationSuggestion | null;
  offline: boolean;
}) {
  const element = useRef<HTMLDivElement>(null);
  const shifted = crossesMapSeam(destination?.lng ?? 0);
  const map = useLeafletMap(element, shifted);
  const [tileError, setTileError] = useState(false);

  const label = destination?.label;
  const lat = destination?.lat;
  const lng = destination ? mapLongitude(destination.lng, shifted) : undefined;
  const pointResult =
    destination?.resultType === 'building' ||
    destination?.resultType === 'amenity' ||
    destination?.resultType === 'street';
  const zoom = pointResult ? 15 : destination?.city ? 12 : 10;
  const focusDestination = useCallback(
    (instance: L.Map) => {
      if (lat === undefined || lng === undefined) showWorldOverview(instance);
      else instance.setView([lat, lng], zoom, instantMapView);
    },
    [lat, lng, zoom],
  );
  useMapViewport(map, focusDestination);

  useEffect(() => {
    const instance = map.current;
    if (!instance || lat === undefined || lng === undefined) return;
    const point: L.LatLngTuple = [lat, lng];
    const name = document.createElement('span');
    name.textContent = label ?? '';
    const marker = L.marker(point, {
      icon: destinationIcon,
      alt: label,
      title: label,
    })
      .addTo(instance)
      .bindTooltip(name, { direction: 'top' })
      .openTooltip();
    return () => {
      marker.remove();
    };
  }, [label, lat, lng, map]);

  useGeoapifyTiles(
    map,
    Boolean(destination) && !offline,
    shifted,
    setTileError,
  );

  return (
    <figure className="workspace-map destination-map">
      <MapCanvas
        element={element}
        label="Destination map"
        recenter={() => {
          if (map.current) focusDestination(map.current);
        }}
      />
      <figcaption>
        <strong>
          {destination?.label ?? 'Choose a destination to explore'}
        </strong>
        {destination &&
        (offline || tileError || !import.meta.env.VITE_GEOAPIFY_API_KEY?.trim())
          ? 'Street tiles are unavailable. Your destination is still marked.'
          : !destination &&
            'Search for a city or landmark to see it on the map.'}
      </figcaption>
    </figure>
  );
}
