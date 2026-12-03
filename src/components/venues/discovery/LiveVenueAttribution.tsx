import { NYC_BOUNDARY_ATTRIBUTION } from '../../../lib/discovery/nycBoundary';

export function LiveVenueAttribution() {
  return (
    <small>
      Powered by <a href="https://www.geoapify.com/">Geoapify</a>
      {' · '}
      <a href={NYC_BOUNDARY_ATTRIBUTION.url}>
        {NYC_BOUNDARY_ATTRIBUTION.label}
      </a>
    </small>
  );
}
