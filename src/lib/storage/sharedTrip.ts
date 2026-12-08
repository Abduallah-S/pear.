import type { SupabaseClient } from '@supabase/supabase-js';
import type { LocalItinerary } from '../discovery/selectedItinerary';

export interface SharedTripSnapshot {
  id: string;
  trip: LocalItinerary;
  revision: number;
  hostId?: string | null;
  hostActive?: boolean;
  activeCollaborators?: number;
  hasCollaboratorJoined?: boolean;
}

export interface SharedStatusSummary {
  tone: 'live' | 'active' | 'warning' | 'offline';
  label: string;
  detail?: string;
}

export function describeSharedStatus({
  offline,
  saving,
  isHost,
  presencePeers,
  snapshot,
  notice,
}: {
  offline: boolean;
  saving: boolean;
  isHost: boolean;
  presencePeers: number;
  snapshot: SharedTripSnapshot | null;
  notice: string;
}): SharedStatusSummary {
  if (offline) {
    return {
      tone: 'offline',
      label: 'Shared trip · Offline',
      detail: 'Reconnect to sync edits with the shared link.',
    };
  }
  if (saving) {
    return {
      tone: 'active',
      label: 'Saving shared changes…',
    };
  }
  const hasKnownHost = Boolean(snapshot?.hostId);
  if (presencePeers > 0) {
    const peerLabel = isHost
      ? 'collaborator'
      : hasKnownHost
        ? 'host'
        : 'another traveler';
    return {
      tone: 'live',
      label: `Live · Connected with ${peerLabel}`,
      detail: notice || 'Edits are syncing for everyone on this link.',
    };
  }
  if (isHost) {
    if ((snapshot?.activeCollaborators ?? 0) > 0) {
      return {
        tone: 'active',
        label: 'Shared · Collaborator has access',
        detail:
          notice || 'Edits save to this link and appear when they open it.',
      };
    }
    if (snapshot?.hasCollaboratorJoined) {
      return {
        tone: 'warning',
        label: 'Collaborator left · Only you are on this link',
        detail:
          'Edits still save here, but they will not sync unless they reopen the link.',
      };
    }
    return {
      tone: 'active',
      label: 'Waiting for collaborator to open link',
      detail: notice || 'Share the link so someone else can view and edit.',
    };
  }
  if (snapshot?.hostActive === false) {
    return {
      tone: 'warning',
      label: 'Host left this session · Link stays active',
      detail:
        'Your edits still save to this link. Save a copy to your account to keep your own version.',
    };
  }
  if (hasKnownHost) {
    return {
      tone: 'active',
      label: 'Shared · Host has access',
      detail: notice || 'Edits save to this link and appear when they open it.',
    };
  }
  return {
    tone: 'active',
    label: notice || 'Shared trip · Live edits',
    detail: 'Edits save to this shared link.',
  };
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

export function normalizeSharedSnapshot(
  data: unknown,
): SharedTripSnapshot | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  if (
    typeof record.id !== 'string' ||
    !record.trip ||
    typeof record.trip !== 'object' ||
    !Number.isInteger(record.revision)
  ) {
    return null;
  }

  const snapshot: SharedTripSnapshot = {
    id: record.id,
    trip: record.trip as LocalItinerary,
    revision: record.revision as number,
  };

  if ('host_id' in record) {
    snapshot.hostId =
      typeof record.host_id === 'string' ? record.host_id : null;
  } else if ('hostId' in record) {
    snapshot.hostId = typeof record.hostId === 'string' ? record.hostId : null;
  }

  if (typeof record.host_active === 'boolean') {
    snapshot.hostActive = record.host_active;
  } else if (typeof record.hostActive === 'boolean') {
    snapshot.hostActive = record.hostActive;
  }

  if (
    typeof record.active_collaborators === 'number' &&
    Number.isInteger(record.active_collaborators)
  ) {
    snapshot.activeCollaborators = record.active_collaborators;
  } else if (
    typeof record.activeCollaborators === 'number' &&
    Number.isInteger(record.activeCollaborators)
  ) {
    snapshot.activeCollaborators = record.activeCollaborators;
  }

  if (typeof record.has_collaborator_joined === 'boolean') {
    snapshot.hasCollaboratorJoined = record.has_collaborator_joined;
  } else if (typeof record.hasCollaboratorJoined === 'boolean') {
    snapshot.hasCollaboratorJoined = record.hasCollaboratorJoined;
  }

  return snapshot;
}

async function readSnapshot(
  request: PromiseLike<{ data: unknown; error: unknown }>,
): Promise<SharedTripSnapshot | null> {
  const { data, error } = await request;
  if (error) throw error;
  // The SQL functions and table validate the serialized itinerary on every write.
  return normalizeSharedSnapshot(data);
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

export function leaveSharedTrip(client: SupabaseClient, id: string) {
  return readSnapshot(client.rpc('pear_leave_shared_trip', { p_id: id }));
}

export function fetchSharedTrip(client: SupabaseClient, id: string) {
  return readSnapshot(
    client.from('pear_shared_trips').select('*').eq('id', id).maybeSingle(),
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
