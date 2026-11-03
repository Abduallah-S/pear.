import { MapPin, X } from 'lucide-react';
import { useEffect, useState } from 'react';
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

export function VenueModal({ stop, onClose }: VenueModalProps) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const open = isVenueOpen(stop.venue, now);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="venue-modal" onClick={(event) => event.stopPropagation()}>
        <button
          className="modal-close"
          onClick={onClose}
          aria-label="Close venue details"
        >
          <X size={18} />
        </button>
        <span className="category-label">{stop.venue.category}</span>
        <h2>{stop.venue.name}</h2>
        <p
          role="status"
          className={open === true ? 'text-green-800' : 'text-slate-900'}
        >
          {open === null
            ? 'Hours unavailable'
            : open
              ? 'Open now'
              : 'Closed now'}
          {' · New York time'}
        </p>
        <p>{stop.venue.description}</p>
        <p className="address-line">
          <MapPin size={15} /> <span>{stop.venue.address}</span>
        </p>
        <div className="modal-meta">
          <span>{stop.venue.dwellTimeMinutes} min visit</span>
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
      </div>
    </div>
  );
}
