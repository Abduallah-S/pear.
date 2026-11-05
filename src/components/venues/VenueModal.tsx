import { MapPin, X } from 'lucide-react';
import type { ScheduledStop } from '../../types/trip';
import './VenueModal.css';

interface VenueModalProps {
  stop: ScheduledStop;
  onClose: () => void;
}

function formatHour(hour: number) {
  if (hour === 24) return '12:00 AM';
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 || 12;
  return `${displayHour}:00 ${suffix}`;
}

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
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="venue-modal" onClick={(event) => event.stopPropagation()}>
        <button className="modal-close" onClick={onClose}>
          <X size={18} />
        </button>
        <span className="category-label">{stop.venue.category}</span>
        <h2>{stop.venue.name}</h2>
        <p>{stop.venue.description}</p>
        <p className="address-line">
          <MapPin size={15} /> <span>{stop.venue.address}</span>
        </p>
        <div className="modal-meta">
          <span>{formatVisitDuration(stop.venue.dwellTimeMinutes)} visit</span>
          <span>{stop.venue.costTier}</span>
          <span>
            {formatHour(stop.venue.openingHour)}–
            {formatHour(stop.venue.closingHour)}
          </span>
        </div>
        <a
          className="primary-button map-link"
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(stop.venue.name + ' ' + stop.venue.address)}`}
          target="_blank"
          rel="noreferrer"
        >
          Open in Google Maps <MapPin size={16} />
        </a>
      </div>
    </div>
  );
}
