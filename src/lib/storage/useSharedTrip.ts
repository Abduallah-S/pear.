import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { RealtimeChannel, Session } from '@supabase/supabase-js';
import type { LocalItinerary } from '../discovery/selectedItinerary';
import {
  fetchSharedTrip,
  isShareId,
  joinSharedTrip,
  leaveSharedTrip,
  normalizeSharedSnapshot,
  saveSharedTrip,
  sharedTripUrl,
  type SharedTripSnapshot,
} from './sharedTrip';
import { supabase } from './supabase';

interface SharedView {
  scope: string;
  snapshot: SharedTripSnapshot | null;
  loadError: string | null;
  saveError: string | null;
  notice: string;
}

let channelSequence = 0;

function readLinkId() {
  return new URLSearchParams(window.location.hash.slice(1)).get('trip');
}

function subscribeToLink(listener: () => void) {
  window.addEventListener('hashchange', listener);
  window.addEventListener('popstate', listener);
  return () => {
    window.removeEventListener('hashchange', listener);
    window.removeEventListener('popstate', listener);
  };
}

function navigateToLink(id: string | null) {
  if (readLinkId() === id) return;
  window.history.pushState(null, '', sharedTripUrl(id));
  window.dispatchEvent(new Event('hashchange'));
}

function emptyView(scope: string): SharedView {
  return {
    scope,
    snapshot: null,
    loadError: null,
    saveError: null,
    notice: '',
  };
}

function membershipChanged(
  previous: SharedTripSnapshot,
  next: SharedTripSnapshot,
) {
  return (
    previous.hostId !== next.hostId ||
    previous.hostActive !== next.hostActive ||
    previous.activeCollaborators !== next.activeCollaborators ||
    previous.hasCollaboratorJoined !== next.hasCollaboratorJoined
  );
}

export function useSharedTrip(offline: boolean) {
  const incomingId = useSyncExternalStore(subscribeToLink, readLinkId);
  const [auth, setAuth] = useState<{ session: Session | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<SharedView | null>(null);
  const [presence, setPresence] = useState<{
    scope: string;
    count: number;
  } | null>(null);
  const [savingScope, setSavingScope] = useState<string | null>(null);
  const pendingSaves = useRef(new Set<string>());
  const userId = auth?.session?.user.id;
  const invalidLink = incomingId !== null && !isShareId(incomingId);
  const id = !invalidLink ? incomingId?.toLowerCase() : undefined;
  const scope = userId && id ? `${userId}:${id}` : null;
  const current = view?.scope === scope ? view : null;

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setView(null);
        setPresence(null);
      }
      setAuth({ session });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client || !id || !scope || !userId || offline) return;

    let active = true;
    let channel: RealtimeChannel | undefined;
    let interval: number | undefined;
    let refreshing = false;

    const receive = (snapshot: SharedTripSnapshot) => {
      if (!active) return;
      setView((previous) => {
        const latest = previous?.scope === scope ? previous : emptyView(scope);
        if (latest.snapshot && snapshot.revision < latest.snapshot.revision) {
          return latest.loadError ? { ...latest, loadError: null } : latest;
        }
        if (latest.snapshot && snapshot.revision === latest.snapshot.revision) {
          const updatedMembership = membershipChanged(
            latest.snapshot,
            snapshot,
          );
          if (!updatedMembership && !latest.loadError) return latest;
          return {
            ...latest,
            snapshot: updatedMembership ? snapshot : latest.snapshot,
            loadError: null,
          };
        }
        return {
          ...latest,
          snapshot,
          loadError: null,
          notice: latest.snapshot ? 'Shared itinerary updated.' : '',
        };
      });
    };

    const refresh = async () => {
      if (!active || refreshing) return;
      refreshing = true;
      try {
        const snapshot = await fetchSharedTrip(client, id);
        if (snapshot) receive(snapshot);
      } catch {
        // Realtime and later refreshes can still deliver the authoritative trip.
      } finally {
        refreshing = false;
      }
    };

    const showLoadError = (loadError: string) => {
      if (!active) return;
      setView((previous) => ({
        ...(previous?.scope === scope ? previous : emptyView(scope)),
        loadError,
      }));
    };

    const syncPresence = () => {
      if (!active || !channel) return;
      const state = channel.presenceState<{ userId?: string }>();
      const otherIds = new Set<string>();
      for (const [key, presences] of Object.entries(state)) {
        const entryId =
          presences.find((item) => typeof item.userId === 'string')?.userId ??
          key;
        if (entryId && entryId !== userId) otherIds.add(entryId);
      }
      setPresence({ scope, count: otherIds.size });
    };

    async function connect() {
      if (!client || !id || !userId) return;
      try {
        const snapshot = await joinSharedTrip(client, id);
        if (!active) return;
        if (!snapshot) {
          showLoadError(
            'This edit link could not be found. Check the link with the person who sent it.',
          );
          return;
        }
        receive(snapshot);

        channel = client
          .channel(`pear-trip:${id}:${++channelSequence}`, {
            config: { presence: { key: userId } },
          })
          .on('presence', { event: 'sync' }, syncPresence)
          .on(
            'postgres_changes',
            {
              event: 'UPDATE',
              schema: 'public',
              table: 'pear_shared_trips',
              filter: `id=eq.${id}`,
            },
            ({ new: row }) => {
              const normalized = normalizeSharedSnapshot(row);
              if (normalized && normalized.id === id) {
                receive(normalized);
              } else {
                void refresh();
              }
            },
          )
          .subscribe((status) => {
            if (status === 'SUBSCRIBED') {
              void refresh();
              void channel?.track({ userId });
            }
          });

        // Catch up after a suspended tab or missed websocket notification.
        window.addEventListener('focus', refresh);
        interval = window.setInterval(refresh, 10_000);
      } catch {
        showLoadError(
          'Pear could not open this shared trip. Try again in a moment.',
        );
      }
    }

    void connect();
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
      window.clearInterval(interval);
      if (channel) {
        void channel.untrack();
        void client.removeChannel(channel);
      }
    };
  }, [attempt, id, offline, scope, userId]);

  function openCreatedTrip(snapshot: SharedTripSnapshot) {
    if (!userId) return;
    setView({ ...emptyView(`${userId}:${snapshot.id}`), snapshot });
    navigateToLink(snapshot.id);
  }

  async function writeTrip(
    snapshot: SharedTripSnapshot,
    trip: LocalItinerary,
    scope: string,
  ) {
    if (!supabase) return;
    try {
      const saved = await saveSharedTrip(supabase, snapshot, trip);
      const latest = saved ?? (await fetchSharedTrip(supabase, snapshot.id));
      setView((previous) => {
        if (previous?.scope !== scope) return previous;
        return {
          ...previous,
          snapshot:
            latest && latest.revision > (previous.snapshot?.revision ?? -1)
              ? latest
              : previous.snapshot,
          saveError: saved
            ? null
            : 'Someone else changed this trip first. Review the latest itinerary and try your edit again.',
          notice: saved ? 'Shared changes saved.' : 'Shared itinerary updated.',
        };
      });
    } catch {
      setView((previous) =>
        previous?.scope === scope
          ? {
              ...previous,
              saveError:
                'Pear could not confirm the shared edit. Check the itinerary and try again.',
            }
          : previous,
      );
    } finally {
      pendingSaves.current.delete(scope);
      setSavingScope((previous) => (previous === scope ? null : previous));
    }
  }

  function commit(trip: LocalItinerary) {
    if (
      !supabase ||
      !scope ||
      !current?.snapshot ||
      pendingSaves.current.has(scope) ||
      offline
    ) {
      return false;
    }
    pendingSaves.current.add(scope);
    setSavingScope(scope);
    setView((previous) =>
      previous?.scope === scope ? { ...previous, saveError: null } : previous,
    );
    void writeTrip(current.snapshot, trip, scope);
    return true;
  }

  function leave() {
    const leavingId = id;
    const client = supabase;
    navigateToLink(null);
    setView(null);
    setPresence(null);
    if (client && leavingId && !offline) {
      void leaveSharedTrip(client, leavingId).catch(() => {
        // Local disconnection still succeeds if the remote notification fails.
      });
    }
  }

  return {
    linkId: incomingId,
    authReady: !supabase || auth !== null,
    session: auth?.session ?? null,
    snapshot: current?.snapshot ?? null,
    isHost: Boolean(
      userId &&
      current?.snapshot?.hostId &&
      userId === current.snapshot.hostId,
    ),
    presencePeers: offline
      ? 0
      : presence?.scope === scope
        ? presence.count
        : 0,
    error: invalidLink
      ? 'This edit link is invalid.'
      : (current?.loadError ?? null),
    saveError: current?.saveError ?? null,
    notice: current?.notice ?? '',
    saving: savingScope !== null && savingScope === scope,
    retry: () => {
      setView((previous) =>
        previous?.scope === scope ? { ...previous, loadError: null } : previous,
      );
      setAttempt((value) => value + 1);
    },
    openCreatedTrip,
    closeLink: () => navigateToLink(null),
    leave,
    commit,
  };
}
