import { ArrowDown, ArrowUp, LockKeyhole, RefreshCw, X } from 'lucide-react';
import { useId } from 'react';
import type { ScheduledStop } from '../../types/trip';
import { ActionMenu } from '../shell/ActionMenu';
import { VenueMedia } from '../venues/VenueMedia';
import { formatStopAddress } from './formatStopAddress';

interface StopCardProps {
  stop: ScheduledStop;
  number: number;
  mealLabel?: string;
  selected: boolean;
  moveUpReason?: string;
  moveDownReason?: string;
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
  moveUpReason,
  moveDownReason,
  onFocus,
  onDetails,
  onSwap,
  onMove,
  onRemove,
}: StopCardProps) {
  const { venue } = stop;
  const reasonId = useId();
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
        <span className="stop-clock">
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
            disabled={Boolean(moveUpReason)}
            aria-describedby={moveUpReason ? `${reasonId}-up` : undefined}
            onClick={moveUpReason ? undefined : () => onMove(-1)}
          >
            <ArrowUp size={15} aria-hidden="true" /> Move up
          </button>
          {moveUpReason && (
            <p
              id={`${reasonId}-up`}
              className="px-2 pb-2 text-xs text-[var(--pear-muted)]"
            >
              {moveUpReason}
            </p>
          )}
          <button
            type="button"
            aria-label="Move stop down"
            disabled={Boolean(moveDownReason)}
            aria-describedby={moveDownReason ? `${reasonId}-down` : undefined}
            onClick={moveDownReason ? undefined : () => onMove(1)}
          >
            <ArrowDown size={15} aria-hidden="true" /> Move down
          </button>
          {moveDownReason && (
            <p
              id={`${reasonId}-down`}
              className="px-2 pb-2 text-xs text-[var(--pear-muted)]"
            >
              {moveDownReason}
            </p>
          )}
          <button
            type="button"
            aria-label="Remove stop"
            disabled={stop.isMealSlot}
            aria-describedby={
              stop.isMealSlot ? `${reasonId}-remove` : undefined
            }
            onClick={onRemove}
          >
            <X size={15} aria-hidden="true" /> Remove
          </button>
          {stop.isMealSlot && (
            <p
              id={`${reasonId}-remove`}
              className="px-2 pb-2 text-xs text-[var(--pear-muted)]"
            >
              This meal is protected. You can swap its venue.
            </p>
          )}
        </ActionMenu>
      </div>
    </article>
  );
}
