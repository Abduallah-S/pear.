import { divIcon, type Marker } from 'leaflet';
import pear from '../../assets/branding/pear-icon.svg?raw';

type PearMarker =
  | {
      kind: 'itinerary';
      number: number;
      meal: boolean;
      additionalStops: number;
    }
  | { kind: 'destination' | 'discovery-anchor' | 'discovery-place' };

export function pearMarker(marker: PearMarker) {
  const itinerary = marker.kind === 'itinerary';
  const size = marker.kind === 'discovery-place' ? 30 : 36;
  const height = size === 30 ? 38 : 45;
  const className = itinerary
    ? `itinerary-pin${marker.meal ? ' meal-marker' : ''}`
    : `${marker.kind}-marker`;
  const label = itinerary
    ? `<text class="pear-marker-number" x="19.5" y="38" text-anchor="middle">${marker.number}</text>`
    : '<circle class="pear-marker-dot" cx="19.5" cy="33" r="4"/>';
  const count =
    itinerary && marker.additionalStops > 0
      ? `<span class="pear-marker-count">+${marker.additionalStops}</span>`
      : '';

  return divIcon({
    className: `pear-marker ${className}`,
    html: `<span class="pear-marker-art" aria-hidden="true">${pear.replace('</svg>', `${label}</svg>`)}${count}</span>`,
    iconSize: [size, height],
    iconAnchor: [size / 2, height - 1],
    tooltipAnchor: [0, 1 - height],
    popupAnchor: [0, 1 - height],
  });
}

export function enablePearMarkerKeyboard(marker: Marker) {
  const element = marker.getElement();
  element?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (!event.repeat) element.click();
  });
}
