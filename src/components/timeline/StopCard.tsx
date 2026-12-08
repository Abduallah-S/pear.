import { ArrowDown, ArrowUp, LockKeyhole, RefreshCw, X } from 'lucide-react';
import type { ScheduledStop } from '../../types/trip';
import { ActionMenu } from '../shell/ActionMenu';
import { VenueMedia } from '../venues/VenueMedia';
import { formatStopAddress } from './formatStopAddress';

interface StopCardProps {
  stop: ScheduledStop;
  number: number;
  mealLabel?: string;
  selected: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onFocus: () => void;
  onDetails: () => void;
  onSwap: () => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}

export function StopCard({
  stop,
  number,
  mealLabel,
  selected,
  canMoveUp,
  canMoveDown,
  onFocus,
  onDetails,
  onSwap,
  onMove,
  onRemove,
}: StopCardProps) {
  const { venue } = stop;
  return (
    <article
      className="stop-card"
      data-stop-id={stop.id}
      data-selected={selected || undefined}
      data-meal={stop.isMealSlot || undefined}
      aria-label={`Stop ${number}: ${venue.name}`}
      onClick={(event) => {
        if (
          event.target instanceof Element &&
          !event.target.closest('button, details, a')
        )
          onFocus();
      }}
    >
      <div className="stop-time">
        <span className="stop-number" aria-hidden="true">
          {number}
        </span>
        <span>
          {stop.arrivalTime} <span aria-hidden="true">–</span>
          <span className="sr-only"> to </span> {stop.departureTime}
        </span>
      </div>
      <div className="stop-media">
        <VenueMedia venue={venue} meal={stop.isMealSlot} />
      </div>
      <div className="stop-content">
        <h2>
          <button
            className="stop-select"
            type="button"
            aria-pressed={selected}
            onClick={onFocus}
          >
            {venue.name}
          </button>
        </h2>
        <p className="stop-meta">
          {stop.isMealSlot && (
            <LockKeyhole size={13} aria-label="Protected meal" />
          )}
          <span>
            {mealLabel ?? venue.category} · {venue.dwellTimeMinutes} min visit
          </span>
        </p>
        <p className="stop-address">
          {formatStopAddress(venue.name, venue.address)}
        </p>
      </div>
      <div className="stop-utilities">
        <button className="stop-details" type="button" onClick={onDetails}>
          Details
        </button>
        <ActionMenu label={`Actions for ${venue.name}`} group="stop-actions">
          <button
            type="button"
            aria-label="Swap venue with alternative"
            onClick={onSwap}
          >
            <RefreshCw size={15} aria-hidden="true" /> Swap
          </button>
          <button
            type="button"
            aria-label="Move stop up"
            disabled={!canMoveUp}
            onClick={() => onMove(-1)}
          >
            <ArrowUp size={15} aria-hidden="true" /> Move up
          </button>
          <button
            type="button"
            aria-label="Move stop down"
            disabled={!canMoveDown}
            onClick={() => onMove(1)}
          >
            <ArrowDown size={15} aria-hidden="true" /> Move down
          </button>
          <button
            type="button"
            aria-label="Remove stop"
            disabled={stop.isMealSlot}
            onClick={onRemove}
          >
            <X size={15} aria-hidden="true" /> Remove
          </button>
        </ActionMenu>
      </div>
    </article>
  );
}
