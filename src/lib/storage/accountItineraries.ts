import type { SupabaseClient } from '@supabase/supabase-js';
import type { LocalItinerary } from '../discovery/selectedItinerary';

export async function saveAccountItinerary(
  client: SupabaseClient,
  userId: string,
  itinerary: LocalItinerary,
) {
  const { error } = await client.from('pear_saved_itineraries').upsert(
    {
      user_id: userId,
      itinerary_id: itinerary.id,
      itinerary,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,itinerary_id' },
  );

  if (error) throw error;
}
