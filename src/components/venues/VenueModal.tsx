import { MapPin, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  formatVenueHour,
  getVenueMapUrl,
  hasValidOpeningHours,
  isVenueOpen,
} from '../../lib/venueFilters';
import type { ScheduledStop } from '../../types/trip';
import './VenueModal.css';

interface VenueModalProps {
  stop: ScheduledStop;
  onClose: () => void;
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

export function VenueModal({ stop, onClose }: VenueModalProps) {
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
  const open = isVenueOpen(stop.venue, now);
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
      <p
        role="status"
        className={open === true ? 'text-green-800' : 'text-slate-900'}
      >
        {open === null ? 'Hours unavailable' : open ? 'Open now' : 'Closed now'}
        {` · ${newYorkClock.format(now)} in New York`}
      </p>
      <p>{stop.venue.description}</p>
      <p className="address-line">
        <MapPin size={15} /> <span>{stop.venue.address}</span>
      </p>
      <div className="modal-meta">
        <span>{formatVisitDuration(stop.venue.dwellTimeMinutes)} visit</span>
        <span>{stop.venue.costTier}</span>
        <span>
          {hasValidOpeningHours(stop.venue)
            ? `${formatVenueHour(stop.venue.openingHour)}–${formatVenueHour(stop.venue.closingHour)}${stop.venue.closingHour < stop.venue.openingHour ? ' (next day)' : ''}`
            : 'Hours unavailable'}
        </span>
      </div>
      <p>
        Based on catalog hours; weekday, seasonal, and holiday exceptions are
        not included.
      </p>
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
