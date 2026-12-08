import { isCoordinate } from '../../lib/discovery/nearbyArea';
import {
  createVenuePhotoResolver,
  venuePhotoResolver,
} from '../../lib/discovery/venuePhotoResolver';
import type { VenuePhotoIdentity } from '../../lib/discovery/venuePhotoVerification';
import {
  findWikimediaVenuePhoto,
  readCachedWikimediaVenuePhoto,
} from './wikimediaVenuePhotoSearch';

const maxSearchAreas = 8;
const nearbyResolvers = new Map<
  string,
  ReturnType<typeof createVenuePhotoResolver>
>();

export async function resolveItineraryVenuePhoto(
  venue: VenuePhotoIdentity,
  signal: AbortSignal,
) {
  if (!isCoordinate(venue.lat, venue.lng))
    return venuePhotoResolver.resolve(venue, signal);

  const cached = await readCachedWikimediaVenuePhoto(venue);
  if (signal.aborted) return { kind: 'aborted' } as const;
  if (cached) return { kind: 'photo', photo: cached } as const;

  // Reuse the request queue for nearby stops. The search radius covers the
  // rounded coordinates, and the verifier checks the stop's exact location.
  const area = `${venue.lat.toFixed(1)},${venue.lng.toFixed(1)}`;
  const resolver =
    nearbyResolvers.get(area) ??
    createVenuePhotoResolver({
      wikipediaSearch: {
        city: `nearcoord:10km,${area}`,
        language: 'en',
      },
    });
  nearbyResolvers.delete(area);
  nearbyResolvers.set(area, resolver);
  const oldest = nearbyResolvers.keys().next().value;
  if (nearbyResolvers.size > maxSearchAreas && oldest !== undefined)
    nearbyResolvers.delete(oldest);

  const result = await resolver.resolve(venue, signal);
  if (result.kind !== 'missing' && result.kind !== 'no-reference')
    return result;

  const photo = await findWikimediaVenuePhoto(venue, signal);
  if (signal.aborted) return { kind: 'aborted' } as const;
  return photo ? ({ kind: 'photo', photo } as const) : result;
}
