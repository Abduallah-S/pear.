import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import {
  createSharedTrip,
  joinSharedTrip,
  leaveSharedTrip,
  normalizeSharedSnapshot,
  saveSharedTrip,
} from '../../src/lib/storage/sharedTrip';
import type { TripWithTransportation } from '../../src/engine/recalculate';
import type { LocalItinerary } from '../../src/lib/discovery/selectedItinerary';

const sharedId = '0e951b87-c943-4627-8d05-49af0955ffc8';
const timestamp = '2026-12-05T12:00:00Z';

async function authenticatedClient(fetchFixture: typeof fetch) {
  const client = createClient('https://pear.example.test', 'fixture-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: fetchFixture },
  });
  const { data, error } = await client.auth.signInWithPassword({
    email: 'pear@example.test',
    password: 'fixture-password',
  });
  expect(error).toBeNull();
  expect(data.session?.user.email).toBe('pear@example.test');
  return client;
}

describe('NYC sharing client compatibility', () => {
  it.each([1, 7] as const)(
    'round-trips a %i-day NYC share and sends the expected revision after sign-in',
    async (durationDays) => {
      const trip: TripWithTransportation = {
        id: 'nyc-trip',
        city: 'New York City',
        durationDays,
        ...(durationDays === 7 && { startDate: '2026-12-05' }),
        pacing: 'Relaxed',
        selectedCategories: ['History'],
        days: Array.from({ length: durationDays }, (_, index) => ({
          dayNumber: index + 1,
          stops: [],
          totalWalkingMiles: 0,
          totalDwellHours: 0,
        })),
        createdAt: timestamp,
        lastUpdated: timestamp,
      };
      const snapshot = { id: sharedId, trip, revision: 1 };
      const fetchFixture: typeof fetch = async (input, init) => {
        const request = new Request(input, init);
        const path = new URL(request.url).pathname;
        const body: unknown = await request.json();
        if (path === '/auth/v1/token') {
          expect(body).toMatchObject({ email: 'pear@example.test' });
          return Response.json({
            access_token: 'fixture-token',
            refresh_token: 'fixture-refresh',
            token_type: 'bearer',
            expires_in: 3600,
            user: { id: 'fixture-user', email: 'pear@example.test' },
          });
        }
        expect(request.headers.get('authorization')).toBe(
          'Bearer fixture-token',
        );
        switch (path) {
          case '/rest/v1/rpc/pear_create_shared_trip':
            expect(body).toEqual({ p_trip: trip });
            return Response.json(snapshot);
          case '/rest/v1/rpc/pear_join_shared_trip':
            expect(body).toEqual({ p_id: sharedId });
            return Response.json(snapshot);
          case '/rest/v1/rpc/pear_update_shared_trip':
            expect(body).toEqual({
              p_id: sharedId,
              p_trip: trip,
              p_expected_revision: 1,
            });
            return Response.json({ ...snapshot, revision: 2 });
          default:
            throw new Error(`Unexpected fixture request: ${path}`);
        }
      };
      const client = await authenticatedClient(fetchFixture);
      expect(await createSharedTrip(client, trip)).toEqual(snapshot);
      const joined = await joinSharedTrip(client, sharedId);
      expect(joined).toEqual(snapshot);
      if (!joined) throw new Error('Missing fixture snapshot');
      expect(await saveSharedTrip(client, joined, trip)).toEqual({
        ...snapshot,
        revision: 2,
      });
    },
  );

  it('round-trips a destination itinerary through the sharing RPCs', async () => {
    const trip: LocalItinerary = {
      id: 'paris-trip',
      city: 'Paris, France',
      destination: {
        id: 'geo:loc:paris',
        label: 'Paris, France',
        lat: 48.8566,
        lng: 2.3522,
        city: 'Paris',
        region: 'Île-de-France',
        country: 'France',
        countryCode: 'fr',
        timeZone: 'Europe/Paris',
      },
      durationDays: 2,
      pacing: 'Moderate',
      selectedCategories: ['Art'],
      days: [1, 2].map((dayNumber) => ({
        dayNumber,
        stops: [],
        totalWalkingMiles: 0,
        totalDwellHours: 0,
      })),
      createdAt: timestamp,
      lastUpdated: timestamp,
      planningMode: 'automatic',
    };
    const snapshot = { id: sharedId, trip, revision: 1 };
    const fetchFixture: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      const body: unknown = await request.json();
      if (path === '/auth/v1/token') {
        return Response.json({
          access_token: 'fixture-token',
          refresh_token: 'fixture-refresh',
          token_type: 'bearer',
          expires_in: 3600,
          user: { id: 'fixture-user', email: 'pear@example.test' },
        });
      }
      expect(request.headers.get('authorization')).toBe('Bearer fixture-token');
      switch (path) {
        case '/rest/v1/rpc/pear_create_shared_trip':
          expect(body).toEqual({ p_trip: trip });
          return Response.json(snapshot);
        case '/rest/v1/rpc/pear_join_shared_trip':
          expect(body).toEqual({ p_id: sharedId });
          return Response.json(snapshot);
        case '/rest/v1/rpc/pear_update_shared_trip':
          expect(body).toEqual({
            p_id: sharedId,
            p_trip: trip,
            p_expected_revision: 1,
          });
          return Response.json({ ...snapshot, revision: 2 });
        default:
          throw new Error(`Unexpected fixture request: ${path}`);
      }
    };
    const client = await authenticatedClient(fetchFixture);

    expect(await createSharedTrip(client, trip)).toEqual(snapshot);
    const joined = await joinSharedTrip(client, sharedId);
    expect(joined).toEqual(snapshot);
    if (!joined) throw new Error('Missing fixture snapshot');
    expect(await saveSharedTrip(client, joined, trip)).toEqual({
      ...snapshot,
      revision: 2,
    });
  });

  it('normalizes membership fields and calls pear_leave_shared_trip', async () => {
    const trip: TripWithTransportation = {
      id: 'nyc-leave-trip',
      city: 'New York City',
      durationDays: 1,
      pacing: 'Moderate',
      selectedCategories: ['History'],
      days: [
        {
          dayNumber: 1,
          stops: [],
          totalWalkingMiles: 0,
          totalDwellHours: 0,
        },
      ],
      createdAt: timestamp,
      lastUpdated: timestamp,
    };
    const rpcRow = {
      id: sharedId,
      trip,
      revision: 1,
      host_id: 'host-user',
      host_active: false,
      active_collaborators: 1,
      has_collaborator_joined: true,
    };
    const fetchFixture: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      const body: unknown = await request.json();
      if (path === '/auth/v1/token') {
        return Response.json({
          access_token: 'fixture-token',
          refresh_token: 'fixture-refresh',
          token_type: 'bearer',
          expires_in: 3600,
          user: { id: 'host-user', email: 'pear@example.test' },
        });
      }
      expect(path).toBe('/rest/v1/rpc/pear_leave_shared_trip');
      expect(body).toEqual({ p_id: sharedId });
      return Response.json(rpcRow);
    };
    const client = await authenticatedClient(fetchFixture);

    expect(normalizeSharedSnapshot({ id: sharedId, trip, revision: 1 })).toEqual(
      { id: sharedId, trip, revision: 1 },
    );
    expect(await leaveSharedTrip(client, sharedId)).toEqual({
      id: sharedId,
      trip,
      revision: 1,
      hostId: 'host-user',
      hostActive: false,
      activeCollaborators: 1,
      hasCollaboratorJoined: true,
    });
  });
});
