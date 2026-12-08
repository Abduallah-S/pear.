import type { RefObject } from 'react';
import { LocateFixed } from 'lucide-react';

export function MapCanvas({
  element,
  label,
  recenter,
  className = '',
  role = 'region',
}: {
  element: RefObject<HTMLDivElement | null>;
  label: string;
  recenter: () => void;
  className?: string;
  role?: 'region' | 'application';
}) {
  return (
    <div className={`map-canvas ${className}`}>
      <div
        className="map-surface"
        ref={element}
        role={role}
        aria-label={label}
      />
      <button
        type="button"
        className="map-recenter"
        aria-label="Recenter map"
        title="Recenter map"
        onClick={recenter}
      >
        <LocateFixed size={19} aria-hidden="true" />
      </button>
    </div>
  );
}
