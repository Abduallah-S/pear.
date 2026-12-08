import type { SupabaseClient } from '@supabase/supabase-js';
import type { LocalItinerary } from '../discovery/selectedItinerary';

export interface SharedTripSnapshot {
  id: string;
  trip: LocalItinerary;
  revision: number;
}

export function isShareId(id: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    id,
  );
}

export function sharedTripUrl(id: string | null) {
  const url = new URL(window.location.href);
  url.hash = id ? `trip=${id}` : '';
  return url.toString();
}

async function readSnapshot(
  request: PromiseLike<{ data: unknown; error: unknown }>,
): Promise<SharedTripSnapshot | null> {
  const { data, error } = await request;
  if (error) throw error;
  // The SQL functions and table validate the serialized itinerary on every write.
  return data as SharedTripSnapshot | null;
}

export async function createSharedTrip(
  client: SupabaseClient,
  trip: LocalItinerary,
) {
  const snapshot = await readSnapshot(
    client.rpc('pear_create_shared_trip', { p_trip: trip }),
  );
  if (!snapshot) throw new Error('No shared trip was returned.');
  return snapshot;
}

export function joinSharedTrip(client: SupabaseClient, id: string) {
  return readSnapshot(client.rpc('pear_join_shared_trip', { p_id: id }));
}

export function fetchSharedTrip(client: SupabaseClient, id: string) {
  return readSnapshot(
    client
      .from('pear_shared_trips')
      .select('id, trip, revision')
      .eq('id', id)
      .maybeSingle(),
  );
}

export function saveSharedTrip(
  client: SupabaseClient,
  snapshot: SharedTripSnapshot,
  trip: LocalItinerary,
) {
  return readSnapshot(
    client.rpc('pear_update_shared_trip', {
      p_id: snapshot.id,
      p_expected_revision: snapshot.revision,
      p_trip: trip,
    }),
  );
}
