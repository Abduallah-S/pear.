import { useState } from 'react';
import type { Venue } from '../../types/trip';
import { categoryIcons } from './categoryIcons';
import './VenueMedia.css';

interface VenueMediaProps {
  venue: Pick<Venue, 'category' | 'name' | 'imageUrl'>;
  meal?: boolean;
}

export function VenueMedia({ venue, meal }: VenueMediaProps) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const Icon = categoryIcons[venue.category];
  const url = venue.imageUrl;
  return (
    <div
      className="venue-media"
      data-category={venue.category}
      data-meal={meal || undefined}
    >
      {url && failedUrl !== url ? (
        <img
          key={url}
          src={url}
          alt={venue.name}
          loading="lazy"
          decoding="async"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <Icon size={23} strokeWidth={1.7} aria-hidden="true" />
      )}
    </div>
  );
}
