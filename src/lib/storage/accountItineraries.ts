import type { SupabaseClient } from '@supabase/supabase-js';
import type { LocalItinerary } from '../discovery/selectedItinerary';

export interface SavedAccountItinerary {
  itinerary: LocalItinerary;
  updatedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isLocalItinerary(value: unknown): value is LocalItinerary {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.city === 'string' &&
    typeof value.durationDays === 'number' &&
    typeof value.pacing === 'string' &&
    Array.isArray(value.selectedCategories) &&
    Array.isArray(value.days) &&
    value.days.every(
      (day) =>
        isRecord(day) &&
        typeof day.dayNumber === 'number' &&
        Array.isArray(day.stops),
    ) &&
    typeof value.createdAt === 'string' &&
    typeof value.lastUpdated === 'string'
  );
}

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

export async function listAccountItineraries(
  client: SupabaseClient,
  userId: string,
): Promise<SavedAccountItinerary[]> {
  const { data, error } = await client
    .from('pear_saved_itineraries')
    .select('itinerary_id, itinerary, updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (error) throw error;
  if (!Array.isArray(data)) {
    throw new Error('Pear received an invalid saved-itinerary response.');
  }

  return data.map((row: unknown) => {
    if (
      !isRecord(row) ||
      typeof row.itinerary_id !== 'string' ||
      typeof row.updated_at !== 'string' ||
      !isLocalItinerary(row.itinerary) ||
      row.itinerary.id !== row.itinerary_id
    ) {
      throw new Error('Pear received an invalid saved itinerary.');
    }

    return {
      itinerary: row.itinerary,
      updatedAt: row.updated_at,
    };
  });
}

export async function deleteAccountItinerary(
  client: SupabaseClient,
  userId: string,
  itineraryId: string,
) {
  const { data, error } = await client
    .from('pear_saved_itineraries')
    .delete()
    .eq('user_id', userId)
    .eq('itinerary_id', itineraryId)
    .select('itinerary_id')
    .maybeSingle();

  if (error) throw error;
  if (data?.itinerary_id !== itineraryId) {
    throw new Error('Pear could not find the saved itinerary to delete.');
  }
}
