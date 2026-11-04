import { Footprints, TriangleAlert } from 'lucide-react';
import type { TravelEstimate } from '../../types/trip';
import './TransitDivider.css';

interface TransitDividerProps {
  estimate?: TravelEstimate;
}

function formatTravelDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours} hour${hours === 1 ? '' : 's'} ${remainingMinutes} min`;
}

export function TransitDivider({ estimate }: TransitDividerProps) {
  if (!estimate) return null;

  return (
    <div>
      <div className="transit-divider" aria-label="Estimated travel time">
        <span className="transit-line" />
        <span className="transit-badge">
          <Footprints size={14} />
          {formatTravelDuration(estimate.durationMinutes)} walk ·{' '}
          {estimate.distanceMiles.toFixed(1)} mi · 15 min buffer
        </span>
        <span className="transit-line" />
      </div>
      {estimate.durationMinutes > 45 && (
        <p className="transit-warning" role="status">
          <TriangleAlert size={16} aria-hidden="true" />
          Long walk: estimated travel exceeds 45 minutes before the 15-minute
          buffer.
        </p>
      )}
    </div>
  );
}
