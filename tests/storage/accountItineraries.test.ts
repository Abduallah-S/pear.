import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { LocalItinerary } from '../../src/lib/discovery/selectedItinerary';
import {
  deleteAccountItinerary,
  listAccountItineraries,
} from '../../src/lib/storage/accountItineraries';

const userId = 'fixture-user';
const timestamp = '2026-12-07T12:00:00Z';
const itinerary: LocalItinerary = {
  id: 'nyc-trip',
  city: 'New York City',
  durationDays: 2,
  pacing: 'Moderate',
  selectedCategories: ['History'],
  days: [1, 2].map((dayNumber) => ({
    dayNumber,
    stops: [],
    totalWalkingMiles: 0,
    totalDwellHours: 0,
  })),
  createdAt: timestamp,
  lastUpdated: timestamp,
};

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
  expect(data.session?.user.id).toBe(userId);
  return client;
}

describe('account itineraries storage', () => {
  it('lists the signed-in user’s saved trips, newest first', async () => {
    const fetchFixture: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.pathname === '/auth/v1/token') {
        return Response.json({
          access_token: 'fixture-token',
          refresh_token: 'fixture-refresh',
          token_type: 'bearer',
          expires_in: 3600,
          user: { id: userId, email: 'pear@example.test' },
        });
      }

      expect(url.pathname).toBe('/rest/v1/pear_saved_itineraries');
      expect(url.searchParams.get('user_id')).toBe(`eq.${userId}`);
      expect(url.searchParams.get('order')).toBe('updated_at.desc');
      expect(request.headers.get('authorization')).toBe('Bearer fixture-token');
      return Response.json([
        {
          itinerary_id: itinerary.id,
          itinerary,
          updated_at: timestamp,
        },
      ]);
    };
    const client = await authenticatedClient(fetchFixture);

    await expect(listAccountItineraries(client, userId)).resolves.toEqual([
      { itinerary, updatedAt: timestamp },
    ]);
  });

  it('rejects malformed saved itinerary rows', async () => {
    const fetchFixture: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.pathname === '/auth/v1/token') {
        return Response.json({
          access_token: 'fixture-token',
          refresh_token: 'fixture-refresh',
          token_type: 'bearer',
          expires_in: 3600,
          user: { id: userId, email: 'pear@example.test' },
        });
      }
      return Response.json([
        {
          itinerary_id: 'different-id',
          itinerary,
          updated_at: timestamp,
        },
      ]);
    };
    const client = await authenticatedClient(fetchFixture);

    await expect(listAccountItineraries(client, userId)).rejects.toThrow(
      'Pear received an invalid saved itinerary.',
    );
  });

  it('deletes only the selected itinerary owned by the signed-in user', async () => {
    const fetchFixture: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.pathname === '/auth/v1/token') {
        return Response.json({
          access_token: 'fixture-token',
          refresh_token: 'fixture-refresh',
          token_type: 'bearer',
          expires_in: 3600,
          user: { id: userId, email: 'pear@example.test' },
        });
      }

      expect(url.pathname).toBe('/rest/v1/pear_saved_itineraries');
      expect(request.method).toBe('DELETE');
      expect(url.searchParams.get('user_id')).toBe(`eq.${userId}`);
      expect(url.searchParams.get('itinerary_id')).toBe(
        `eq.${itinerary.id}`,
      );
      expect(request.headers.get('authorization')).toBe('Bearer fixture-token');
      return Response.json({ itinerary_id: itinerary.id });
    };
    const client = await authenticatedClient(fetchFixture);

    await expect(
      deleteAccountItinerary(client, userId, itinerary.id),
    ).resolves.toBeUndefined();
  });
});
