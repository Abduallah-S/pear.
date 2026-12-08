import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import type { ScheduledStop, Venue } from '../../types/trip';
import {
  formatVenueHour,
  type ManualVenueAvailability,
} from '../../lib/venueFilters';
import { VenueMedia } from './VenueMedia';

export function SwapStopDialog({
  stop,
  catalogState,
  alternatives,
  availability,
  error,
  onSwap,
  onClose,
  children,
}: {
  stop: ScheduledStop;
  catalogState: string | null;
  alternatives: Venue[];
  availability: Record<string, ManualVenueAvailability>;
  error: string | null;
  onSwap: (venue: Venue) => boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="discovery-dialog"
      aria-labelledby="swap-stop-title"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="discovery-dialog-header">
        <div>
          <h2 id="swap-stop-title">Swap {stop.venue.name}</h2>
          <p>
            {stop.isMealSlot
              ? 'Choose a Food venue for this protected meal.'
              : 'Choose an activity from any category.'}{' '}
            Times and travel will be recalculated.
          </p>
        </div>
        <button type="button" className="ghost-button" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="discovery-dialog-body">
        {error && (
          <p className="swap-error error-banner" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            {error}
          </p>
        )}
        {children}
        <details
          className="curated-options"
          open={alternatives.length > 0 || undefined}
        >
          <summary>Curated catalog alternatives</summary>
          {catalogState ? (
            <p>{catalogState}</p>
          ) : alternatives.length === 0 ? (
            <p>No unvisited {stop.isMealSlot ? 'Food ' : ''}venues remain.</p>
          ) : (
            <ul className="curated-venues">
              {alternatives.map((venue) => {
                const hours = availability[venue.id];
                return (
                  <li key={venue.id}>
                    <VenueMedia venue={venue} allowPhotoSearch={false} />
                    <div>
                      <h3>{venue.name}</h3>
                      <p>{venue.address}</p>
                      <p>
                        {venue.category} · {venue.dwellTimeMinutes} min visit
                      </p>
                      <p>
                        Hours{' '}
                        {hours?.status === 'published'
                          ? hours.intervals
                              .map(
                                ([open, close]) =>
                                  `${formatVenueHour(open / 60)}–${close % 1440 === 0 ? 'midnight' : formatVenueHour(close / 60)}`,
                              )
                              .join(', ')
                          : 'unavailable'}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="ghost-button"
                      aria-label={`Swap in ${venue.name}`}
                      onClick={() => onSwap(venue)}
                    >
                      Swap in
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </details>
      </div>
    </dialog>
  );
}
