import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import * as L from 'leaflet';
import type { MultiPolygon } from 'geojson';
import worldLand from '../../assets/maps/world-land.json';
import 'leaflet/dist/leaflet.css';
import './maps.css';

export { crossesMapSeam, mapLongitude } from './mapCoordinates';

export const geoapifyMapAttribution =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · Powered by <a href="https://www.geoapify.com/">Geoapify</a>';

const worldGeometry: MultiPolygon = {
  type: 'MultiPolygon',
  coordinates: worldLand.coordinates,
};

const mercatorLimit = 85.05112878;

// Leaflet 1.9 accepts reset in setView even though its types omit it.
export const instantMapView = { animate: false, reset: true };

export function showWorldOverview(map: L.Map) {
  const { x, y } = map.getSize();
  const bounds = map.options.maxBounds;
  const longitude =
    bounds instanceof L.LatLngBounds ? bounds.getCenter().lng : 0;
  map.setView([y / x > 0.69 ? 32 : 24, longitude], map.getMinZoom(), {
    animate: false,
  });
}

export function mapAnimationAllowed() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useLeafletMap(
  element: RefObject<HTMLDivElement | null>,
  shifted: boolean,
  zoomAnimation = true,
) {
  const map = useRef<L.Map | null>(null);

  useLayoutEffect(() => {
    if (!element.current) return;
    const animate = mapAnimationAllowed();
    const instance = L.map(element.current, {
      scrollWheelZoom: false,
      trackResize: false,
      minZoom: 0,
      maxZoom: 19,
      zoomSnap: 0,
      zoomDelta: 0.75,
      maxBoundsViscosity: 1,
      fadeAnimation: animate,
      zoomAnimation: animate && zoomAnimation,
      markerZoomAnimation: animate,
    }).setView([20, 0], 1);
    instance.attributionControl?.setPrefix(false);
    const land = instance.createPane('land');
    land.style.zIndex = '190';
    map.current = instance;
    return () => {
      instance.remove();
      map.current = null;
    };
  }, [element, zoomAnimation]);

  useLayoutEffect(() => {
    const instance = map.current;
    const container = element.current;
    if (!instance || !container) return;
    const west = shifted ? 0 : -180;
    const bounds = L.latLngBounds(
      [-mercatorLimit, west],
      [mercatorLimit, west + 360],
    );
    instance.setMaxBounds(bounds);

    const layers = L.layerGroup().addTo(instance);
    // A seam-centered map shows the eastern and western halves of one world.
    for (const offset of shifted ? [0, 360] : [0]) {
      L.geoJSON(worldGeometry, {
        pane: 'land',
        interactive: false,
        attribution: 'Made with Natural Earth',
        style: { stroke: false, fillColor: '#86a99c', fillOpacity: 1 },
        coordsToLatLng: ([lng, lat]) => L.latLng(lat, lng + offset),
      }).addTo(layers);
    }

    function resize() {
      if (!instance || !container?.clientWidth || !container.clientHeight)
        return;
      const { clientWidth, clientHeight } = container;
      const size = instance.getSize();
      const minimum = Math.max(
        0,
        Math.log2(Math.max(clientWidth, clientHeight) / 256),
      );
      const sizeChanged = size.x !== clientWidth || size.y !== clientHeight;
      if (!sizeChanged && minimum === instance.getMinZoom()) return;

      const center = instance.getCenter();
      const zoom = instance.getZoom();
      const atMinimum = zoom <= instance.getMinZoom() + 0.08;
      if (sizeChanged)
        instance.invalidateSize({ pan: false, debounceMoveend: true });
      // Leaflet's setMinZoom can queue an animated zoom that outlives a fitBounds.
      if (zoom < minimum) {
        instance.setView(center, minimum, instantMapView);
        instance.setMinZoom(minimum);
        return;
      }
      instance.setMinZoom(minimum);
      if (sizeChanged || atMinimum)
        instance.setView(center, atMinimum ? minimum : zoom, instantMapView);
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    return () => {
      observer.disconnect();
      layers.remove();
    };
  }, [element, shifted]);

  return map;
}

export function useMapViewport(
  map: RefObject<L.Map | null>,
  fit: (instance: L.Map) => void,
  padding = 0,
) {
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    const container = instance.getContainer();

    const scheduleFit = () => {
      if (
        container.clientWidth <= padding * 2 ||
        container.clientHeight <= padding * 2
      )
        return;
      observer.disconnect();
      frame = requestAnimationFrame(() => {
        fit(instance);
      });
    };
    let frame = 0;
    const observer = new ResizeObserver(scheduleFit);
    observer.observe(container);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [fit, map, padding]);
}

export function useGeoapifyTiles(
  map: RefObject<L.Map | null>,
  enabled: boolean,
  shifted: boolean,
  onAvailabilityChange: (unavailable: boolean) => void,
  waitForVisibleMap = false,
) {
  const key = import.meta.env.VITE_GEOAPIFY_API_KEY?.trim();

  useEffect(() => {
    const instance = map.current;
    if (!instance || !key || !enabled) return;
    const tiles = L.tileLayer(
      `https://maps.geoapify.com/v1/tile/osm-carto/{z}/{x}/{y}.png?apiKey=${encodeURIComponent(key)}`,
      {
        attribution: geoapifyMapAttribution,
        maxZoom: 19,
        maxNativeZoom: 19,
        noWrap: !shifted,
        bounds: L.latLngBounds([-mercatorLimit, -180], [mercatorLimit, 180]),
      },
    );
    const onLoadStart = () => onAvailabilityChange(false);
    const onError = () => onAvailabilityChange(true);
    const container = instance.getContainer();
    const attach = () => {
      tiles.on('loading', onLoadStart).on('tileerror', onError).addTo(instance);
    };
    let observer: ResizeObserver | undefined;
    if (waitForVisibleMap && !container.clientWidth) {
      observer = new ResizeObserver(() => {
        if (!container.clientWidth) return;
        observer?.disconnect();
        attach();
      });
      observer.observe(container);
    } else attach();

    return () => {
      observer?.disconnect();
      tiles.off('loading', onLoadStart).off('tileerror', onError).remove();
    };
  }, [enabled, key, map, onAvailabilityChange, shifted, waitForVisibleMap]);
}
