import { Info } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { venuePhotoResolver } from '../../lib/discovery/venuePhotoResolver';
import type {
  VenuePhotoIdentity,
  VerifiedVenuePhoto,
} from '../../lib/discovery/venuePhotoVerification';
import { categoryIcons } from './categoryIcons';
import { getCuratedVenuePhoto } from './curatedVenuePhotos';
import { resolveItineraryVenuePhoto } from './itineraryVenuePhotos';
import './VenueMedia.css';

interface VenueMediaProps {
  venue: VenuePhotoIdentity;
  meal?: boolean;
  allowPhotoSearch?: boolean;
}

export function VenueMedia(props: VenueMediaProps) {
  const { venue } = props;
  const identity = JSON.stringify([
    venue.id,
    venue.name,
    venue.lat,
    venue.lng,
    venue.category,
    venue.address,
  ]);
  return <VenueMediaSlot key={identity} {...props} />;
}

function VenueMediaSlot({
  venue,
  meal,
  allowPhotoSearch = true,
}: VenueMediaProps) {
  const slot = useRef<HTMLDivElement>(null);
  const creditsId = useId();
  const [resolvedPhoto, setResolvedPhoto] = useState<VerifiedVenuePhoto>();
  const [loadedUrl, setLoadedUrl] = useState<string>();
  const [failedUrl, setFailedUrl] = useState<string>();
  const { id, name, lat, lng, category, address } = venue;
  const Icon = categoryIcons[category];
  const curatedPhoto = getCuratedVenuePhoto(venue);

  useEffect(() => {
    const element = slot.current;
    if (curatedPhoto || !element || !('IntersectionObserver' in window)) return;
    const resolvePhoto = allowPhotoSearch
      ? resolveItineraryVenuePhoto
      : venuePhotoResolver.resolve;
    let current: AbortController | undefined;
    let visible = false;
    const start = () => {
      if (!visible || current) return;
      const controller = new AbortController();
      current = controller;
      void resolvePhoto(
        { id, name, lat, lng, category, address },
        controller.signal,
      )
        .then((result) => {
          if (!controller.signal.aborted && result.kind === 'photo')
            setResolvedPhoto(result.photo);
        })
        .finally(() => {
          if (current === controller) current = undefined;
        });
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      if (visible) start();
      else {
        current?.abort();
        current = undefined;
      }
    });
    observer.observe(element);
    window.addEventListener('online', start);
    return () => {
      observer.disconnect();
      current?.abort();
      window.removeEventListener('online', start);
    };
  }, [id, name, lat, lng, category, address, allowPhotoSearch, curatedPhoto]);

  const photo = curatedPhoto ?? resolvedPhoto;
  const image = photo && photo.thumbnailUrl !== failedUrl ? photo : undefined;
  const loaded = image && image.thumbnailUrl === loadedUrl;
  return (
    <div className="venue-media-slot" ref={slot}>
      <div
        className="venue-media"
        data-category={category}
        data-meal={meal || undefined}
      >
        {!loaded && <Icon size={23} strokeWidth={1.7} aria-hidden="true" />}
        {image && (
          <img
            key={image.thumbnailUrl}
            src={image.thumbnailUrl}
            alt={name}
            aria-hidden={!loaded || undefined}
            data-loaded={loaded || undefined}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setLoadedUrl(image.thumbnailUrl)}
            onError={() => setFailedUrl(image.thumbnailUrl)}
          />
        )}
      </div>
      {loaded && image && (
        <>
          <button
            className="venue-photo-credit-trigger"
            type="button"
            popoverTarget={creditsId}
            aria-label={`Photo credits for ${name}`}
            title="Photo credits"
          >
            <Info size={14} aria-hidden="true" />
          </button>
          <div
            className="venue-photo-credits"
            id={creditsId}
            popover="auto"
            role="region"
            aria-label={`Photo credits for ${name}`}
          >
            <strong>Photo credits</strong>
            <p>{image.author}</p>
            {image.attribution && image.attribution !== image.author && (
              <p>{image.attribution}</p>
            )}
            <p>
              <a href={image.sourceUrl} target="_blank" rel="noreferrer">
                Original photo
              </a>
              {' · '}
              <a href={image.licenseUrl} target="_blank" rel="noreferrer">
                {image.license}
              </a>
              {' · Resized'}
            </p>
            <button
              type="button"
              popoverTarget={creditsId}
              popoverTargetAction="hide"
            >
              Close
            </button>
          </div>
        </>
      )}
    </div>
  );
}
