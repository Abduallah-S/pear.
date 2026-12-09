import { describe, expect, it } from 'vitest';
import { getCuratedVenuePhoto } from './curatedVenuePhotos';
import type { VenuePhotoIdentity } from '../../lib/discovery/venuePhotoVerification';

const katz: VenuePhotoIdentity = {
  id: 'geoapify:katz',
  name: "Katz's Delicatessen",
  address: '205 East Houston Street, Manhattan, New York',
  category: 'Food',
  lat: 40.7223,
  lng: -73.9874,
};

describe('bundled venue photography', () => {
  it('matches a live Katz’s record and preserves the catalog credit', () => {
    const photo = getCuratedVenuePhoto(katz);
    expect(photo).toMatchObject({
      thumbnailUrl: '/data/venue-photos/katz-deli.png',
      author: 'City Foodsters',
      licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
      sourceUrl: expect.stringContaining('commons.wikimedia.org/wiki/File:'),
    });
    expect(getCuratedVenuePhoto({ ...katz, id: 'katz-deli' })).toEqual(photo);
  });

  it('matches Chelsea Market when the live address is unavailable', () => {
    expect(
      getCuratedVenuePhoto({
        ...katz,
        id: 'geoapify:chelsea',
        name: 'Chelsea Market',
        address: 'Address unavailable',
        lat: 40.7424,
        lng: -74.0061,
      }),
    ).toMatchObject({
      thumbnailUrl: '/data/venue-photos/chelsea-market.png',
      author: 'Beyond My Ken',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    });
  });

  it.each([
    { name: 'Katz’s' },
    { name: 'Katz’s Delicatessen Annex' },
    { lat: 40.713 },
    { address: '207 E Houston St, New York' },
    { address: '205 W Houston St, New York' },
  ])(
    'rejects a live record with conflicting identity evidence %j',
    (change) => {
      expect(getCuratedVenuePhoto({ ...katz, ...change })).toBeUndefined();
    },
  );
});
