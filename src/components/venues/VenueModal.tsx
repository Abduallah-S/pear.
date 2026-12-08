import { hasReportedHours, isLiveVenue } from '../../lib/discovery/liveVenue';
import { MapPin, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  formatVenueHour,
  getVenueMapUrl,
  isVenueOpen,
} from '../../lib/venueFilters';
import type { ScheduledStop } from '../../types/trip';
import './VenueModal.css';
import { VenueMedia } from './VenueMedia';
import type { ManualVenueAvailability } from '../../lib/venueFilters';

interface VenueModalProps {
  stop: ScheduledStop;
  onClose: () => void;
  availability?: ManualVenueAvailability;
}

const newYorkClock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

function formatVisitDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  const hourLabel = `${hours} hour${hours === 1 ? '' : 's'}`;

  return remainingMinutes === 0
    ? hourLabel
    : `${hourLabel} ${remainingMinutes} min`;
}

function formatHours(open: number, close: number) {
  const closingLabel =
    close % 1440 === 0 && close > open
      ? 'midnight'
      : formatVenueHour(close / 60);
  return `${formatVenueHour(open / 60)}–${closingLabel}`;
}

function shortBio(stop: ScheduledStop) {
  const { description } = stop.venue;
  if (
    !description.trim() ||
    (isLiveVenue(stop.venue) &&
      (description ===
        'Opening hours, admission prices and ticket requirements have not been verified.' ||
        description ===
          'Opening hours are provider-reported. Admission prices and ticket requirements have not been verified.' ||
        description === 'No short description available.'))
  )
    return;
  return description;
}

export function VenueModal({ stop, onClose, availability }: VenueModalProps) {
  const [now, setNow] = useState(() => new Date());
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    const { scrollX, scrollY } = window;
    const body = document.body;
    const previousStyle = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      width: body.style.width,
    };
    // Lock the background on touch browsers while keeping the dialog scrollable.
    Object.assign(body.style, {
      position: 'fixed',
      top: `-${scrollY}px`,
      left: `-${scrollX}px`,
      width: '100%',
    });
    element?.showModal();
    return () => {
      element?.close();
      Object.assign(body.style, previousStyle);
      if (trigger instanceof HTMLElement)
        trigger.focus({ preventScroll: true });
      window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
    };
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const open =
    availability?.status === 'published'
      ? isVenueOpen(stop.venue, now, availability.intervals)
      : null;
  const description = shortBio(stop);
  const price = isLiveVenue(stop.venue)
    ? undefined
    : `Price tier ${stop.venue.costTier}`;
  return (
    <dialog
      ref={dialog}
      className="venue-modal"
      aria-labelledby="venue-title"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          const bounds = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < bounds.left ||
            event.clientX > bounds.right ||
            event.clientY < bounds.top ||
            event.clientY > bounds.bottom
          )
            onClose();
        }
      }}
    >
      <button
        className="modal-close"
        onClick={onClose}
        aria-label="Close venue details"
      >
        <X size={18} />
      </button>
      <span className="category-label">{stop.venue.category}</span>
      <h2 id="venue-title">{stop.venue.name}</h2>
      <div className="venue-detail-media">
        <VenueMedia venue={stop.venue} meal={stop.isMealSlot} />
      </div>
      {description && <p className="venue-description">{description}</p>}
      <div className="hours-block">
        <strong className="block">
          {hasReportedHours(stop.venue) ? 'Provider-reported hours' : 'Hours'}
        </strong>
        <p>
          {availability?.status === 'published' ||
          availability?.status === 'reported'
            ? availability.intervals
                .map(([open, close]) => formatHours(open, close))
                .join(', ')
            : isLiveVenue(stop.venue)
              ? 'Hours unverified'
              : 'Hours unavailable'}
        </p>
        {availability?.message && <p>{availability.message}</p>}
        {availability?.status === 'published' && (
          <p
            role="status"
            className={`venue-status ${
              open === true ? 'is-open' : open === false ? 'is-closed' : ''
            }`}
          >
            <span>{open ? 'Open now' : 'Closed now'}</span>
            <span className="venue-status-time">
              {` · ${newYorkClock.format(now)} in New York`}
            </span>
          </p>
        )}
      </div>
      <div className="modal-meta">
        <span>
          {isLiveVenue(stop.venue) ? 'Estimated visit ' : ''}
          {formatVisitDuration(stop.venue.dwellTimeMinutes)}
          {isLiveVenue(stop.venue) ? '' : ' visit'}
        </span>
        <span>{price ?? 'Admission price unverified'}</span>
      </div>
      <a
        className="primary-button map-link"
        href={getVenueMapUrl(stop.venue)}
        target="_blank"
        rel="noreferrer"
      >
        Open in Google Maps <MapPin size={16} />
      </a>
    </dialog>
  );
}
