import { useEffect, useRef, useState } from 'react';
import { geoapifyDiscovery } from '../../lib/discovery/geoapify';
import {
  routeKey,
  type RouteGeometry,
  type RouteLeg,
} from '../../lib/discovery/itineraryRouting';

interface RouteSubscription {
  controller: AbortController;
  offline: boolean;
  pending: boolean;
}

interface ActiveRoutes {
  geometry: Map<string, RouteGeometry>;
  loading: Set<string>;
}

export function useItineraryRoutes(
  legs: readonly RouteLeg[],
  dayScope: string,
  offline: boolean,
) {
  const subscriptions = useRef(new Map<string, RouteSubscription>());
  const [active, setActive] = useState<ActiveRoutes>(() => ({
    geometry: new Map(),
    loading: new Set(),
  }));

  useEffect(() => {
    const current = subscriptions.current;
    return () => {
      for (const { controller } of current.values()) controller.abort();
      current.clear();
    };
  }, []);

  useEffect(() => {
    const current = subscriptions.current;
    const wanted = new Map(legs.map((leg) => [routeKey(leg), leg]));
    const removed = new Set<string>();
    for (const [key, subscription] of current) {
      if (wanted.has(key) && subscription.offline === offline) continue;
      subscription.controller.abort();
      current.delete(key);
      if (!wanted.has(key)) removed.add(key);
    }
    for (const [key, leg] of wanted) {
      if (current.has(key)) continue;
      const controller = new AbortController();
      const subscription = { controller, offline, pending: true };
      current.set(key, subscription);
      void geoapifyDiscovery
        .resolveRoute(leg, { dayScope, offline, signal: controller.signal })
        .then((result) => {
          if (current.get(key) !== subscription) return;
          subscription.pending = false;
          setActive((previous) => {
            const geometry = new Map(previous.geometry);
            const loading = new Set(previous.loading);
            loading.delete(key);
            if (result.kind === 'routed') geometry.set(key, result.geometry);
            else geometry.delete(key);
            return { geometry, loading };
          });
        });
    }

    const loading = new Set(
      [...current]
        .filter(([, subscription]) => subscription.pending)
        .map(([key]) => key),
    );
    setActive((previous) => {
      if (
        !removed.size &&
        previous.loading.size === loading.size &&
        [...loading].every((key) => previous.loading.has(key))
      )
        return previous;
      const geometry = new Map(previous.geometry);
      for (const key of removed) geometry.delete(key);
      return { geometry, loading };
    });
  }, [dayScope, legs, offline]);

  return active;
}
