import { useCallback, useEffect, useRef, useState } from 'react';
import * as L from 'leaflet';
import { Map } from 'lucide-react';
import type { LocationSuggestion } from '../../lib/discovery/types';
import {
  crossesMapSeam,
  mapLongitude,
  useGeoapifyTiles,
  useLeafletMap,
} from '../maps/useLeafletMap';
import { MapCanvas } from '../maps/MapCanvas';
import { pearMarker } from '../maps/pearMarker';
import { GlobeCanvas, type GlobeCamera, type GlobeCanvasHandle } from './GlobeCanvas';
import './DestinationMap.css';

const destinationIcon = pearMarker({ kind: 'destination' });
const candidateIcon = pearMarker({ kind: 'discovery-anchor' });
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const hasGeoapifyKey = Boolean(import.meta.env.VITE_GEOAPIFY_API_KEY?.trim());

function clamp(value: number, low: number, high: number) {
  return Math.min(high, Math.max(low, value));
}

function mapZoom(
  destination: LocationSuggestion | null,
  candidate: LocationSuggestion | null,
  scale: number,
) {
  const pointResult =
    destination?.resultType === 'building' ||
    destination?.resultType === 'amenity' ||
    destination?.resultType === 'street';
  const base = candidate ? 12 : pointResult ? 15 : destination?.city ? 12 : destination ? 10 : 2;
  const detail = destination || candidate ? Math.round((scale - 1.12) * 4) : Math.round((scale - 1) * 5);
  return clamp(base + detail, destination || candidate ? 8 : 1, pointResult ? 16 : 14);
}

function mapScale(zoom: number) {
  return clamp(0.78 + (zoom / 19) * 0.64, 0.78, 1.42);
}

function pointAtCenter(camera: GlobeCamera, label?: string) {
  const [lng, lat] = camera.center;
  return {
    id: `globe:${lat.toFixed(5)},${lng.toFixed(5)}`,
    label: label ?? `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    lat,
    lng,
  } satisfies LocationSuggestion;
}

export default function DestinationMap({
  destination,
  offline,
  onSelectLocation,
}: {
  destination: LocationSuggestion | null;
  offline: boolean;
  onSelectLocation: (location: LocationSuggestion) => void;
}) {
  const mapElement = useRef<HTMLDivElement>(null);
  const globe = useRef<GlobeCanvasHandle>(null);
  const [mapVisible, setMapVisible] = useState(false);
  const [focusedPoint, setFocusedPoint] = useState<{
    destinationKey: string;
    location: LocationSuggestion;
  } | null>(null);
  const [tileUnavailable, setTileUnavailable] = useState(false);
  const [camera, setCamera] = useState<GlobeCamera>({ center: [16, 10], scale: 1 });
  const destinationKey = destination
    ? `${destination.id}:${destination.lat}:${destination.lng}`
    : 'world';
  const candidate =
    focusedPoint?.destinationKey === destinationKey &&
    focusedPoint.location.id !== destination?.id
      ? focusedPoint.location
      : null;
  const shifted = crossesMapSeam(candidate?.lng ?? destination?.lng ?? 0);
  const map = useLeafletMap(mapElement, shifted);

  const onCameraSettled = useCallback((next: GlobeCamera) => {
    setCamera(next);
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const markers: L.Marker[] = [];
    if (destination) {
      const marker = L.marker(
        [destination.lat, mapLongitude(destination.lng, shifted)],
        { icon: destinationIcon, title: destination.label },
      )
        .addTo(instance)
        .bindTooltip(destination.label, { direction: 'top' });
      marker.getElement()?.setAttribute('aria-label', destination.label);
      markers.push(marker);
    }
    if (candidate) {
      const marker = L.marker(
        [candidate.lat, mapLongitude(candidate.lng, shifted)],
        { icon: candidateIcon, title: candidate.label, keyboard: false },
      ).addTo(instance);
      markers.push(marker);
    }
    return () => markers.forEach((marker) => marker.remove());
  }, [candidate, destination, map, shifted]);

  const onTileAvailabilityChange = useCallback((unavailable: boolean) => {
    setTileUnavailable(unavailable);
  }, []);
  useGeoapifyTiles(
    map,
    mapVisible && !offline,
    shifted,
    onTileAvailabilityChange,
    true,
  );

  function currentCamera() {
    return globe.current?.getCamera() ?? camera;
  }

  function showStreetMap() {
    const instance = map.current;
    if (!instance) return;
    globe.current?.cancelMotion();
    const view = currentCamera();
    setCamera(view);
    instance.setView(
      [view.center[1], mapLongitude(view.center[0], shifted)],
      mapZoom(destination, candidate, view.scale),
      { animate: false },
    );
    setTileUnavailable(false);
    setMapVisible(true);
  }

  function showGlobe() {
    const instance = map.current;
    if (instance) {
      const center = instance.getCenter().wrap();
      const next = {
        center: [center.lng, center.lat] as [number, number],
        scale: mapScale(instance.getZoom()),
      };
      setCamera(next);
      globe.current?.setCamera(next, !reducedMotion.matches);
    }
    setMapVisible(false);
  }

  function recenterMap() {
    const instance = map.current;
    if (!instance) return;
    const view = currentCamera();
    instance.setView(
      [view.center[1], mapLongitude(view.center[0], shifted)],
      mapZoom(destination, candidate, view.scale),
      { animate: !reducedMotion.matches, duration: 0.6 },
    );
  }

  function selectFocusedPoint() {
    const point = candidate ?? pointAtCenter(currentCamera());
    setFocusedPoint(null);
    onSelectLocation(point);
  }

  function focusPoint(point: LocationSuggestion) {
    setFocusedPoint({ destinationKey, location: point });
  }

  const mapMessage = offline
    ? 'Street tiles are unavailable offline. Showing the local map.'
    : !hasGeoapifyKey || tileUnavailable
      ? 'Street tiles are unavailable. Showing the local map.'
      : 'Street map';

  return (
    <figure className="workspace-map destination-map globe-destination-map">
      <div
        className={`destination-map-stage${mapVisible ? ' map-visible' : ''}`}
        role="region"
        aria-label="Destination map"
      >
        <GlobeCanvas
          ref={globe}
          destination={destination}
          selectedPoint={candidate}
          onFocusPoint={focusPoint}
          onCameraSettled={onCameraSettled}
          mapVisible={mapVisible}
        />
        <div
          className={`street-map-bridge${mapVisible ? ' active' : ''}`}
          aria-hidden={!mapVisible}
          inert={!mapVisible}
        >
          <MapCanvas
            element={mapElement}
            label="Destination street map"
            recenter={recenterMap}
          />
        </div>
        <button
          type="button"
          className="globe-map-toggle"
          aria-label={mapVisible ? 'Return to globe view' : 'Open street map'}
          onClick={mapVisible ? showGlobe : showStreetMap}
        >
          <Map size={17} aria-hidden="true" />
          {mapVisible ? 'Globe view' : 'Street map'}
        </button>
        <div
          className="globe-controls"
          aria-label="Globe controls"
          aria-hidden={mapVisible}
          inert={mapVisible}
        >
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => globe.current?.zoomBy(0.12)}
          >
            +
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => globe.current?.zoomBy(-0.12)}
          >
            −
          </button>
        </div>
        {candidate && (
          <div className="globe-point-action">
            <span>{candidate.label}</span>
            <button type="button" className="primary-button compact" onClick={selectFocusedPoint}>
              Use this location
            </button>
          </div>
        )}
      </div>
      <figcaption>
        <strong>
          {destination?.label ?? candidate?.label ?? 'Explore the world'}
        </strong>
        <span>
          {mapVisible
            ? mapMessage
            : 'Drag to rotate. Scroll or use +/− to zoom. Made with Natural Earth.'}
        </span>
      </figcaption>
    </figure>
  );
}
