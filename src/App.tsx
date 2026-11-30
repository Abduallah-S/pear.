import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, RotateCcw, WifiOff, X } from 'lucide-react';
import type {
  Category,
  PacingStyle,
  ScheduledStop,
  TripState,
  Venue,
} from './types/trip';
import {
  loadVenueCatalog,
  type VenueCatalog as LoadedVenueCatalog,
} from './data/nycVenues';
import { recalculateEditedDay } from './engine/recalculate';
import { generateTrip } from './engine/scheduler';
import { ACTIVE_PLANNING_POLICY } from './engine/planningPolicy';
import {
  validateSavedSchedule,
  type ScheduleOptions,
} from './engine/scheduleConstraints';
import { buildManualAvailability, formatVenueHour } from './lib/venueFilters';
import { clearTrip, loadTrip, saveTrip } from './lib/storage/dexieStorage';
import { restoreTripPreferences } from './lib/storage/tripPreferences';
import { createSharedTrip, sharedTripUrl } from './lib/storage/sharedTrip';
import { AuthModal } from './lib/storage/AuthModal';
import { supabase } from './lib/storage/supabase';
import { useSharedTrip } from './lib/storage/useSharedTrip';
import { TripSetupForm } from './components/onboarding/TripSetupForm';
import {
  SharedTripEntry,
  ShareTripButton,
  ShareTripDialog,
} from './components/sharing/TripSharing';
import { TimelinePlanner } from './components/timeline/TimelinePlanner';
import { VenueModal } from './components/venues/VenueModal';
import type { VenueCatalogHandle } from './components/venues/VenueCatalog';
import './styles/layout.css';
import './styles/shared.css';
import './styles/responsive.css';
const logoUrl = `${import.meta.env.BASE_URL}pear-logo.png`;

function createIdSuffix(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function planningMessage(action: 'generate' | 'edit') {
  return action === 'generate'
    ? 'We could not create a complete itinerary with those choices. Try a lighter pace, fewer days, or more interests.'
    : 'That change does not fit the schedule. Try another venue or a different stop order.';
}

function App() {
  const [localTrip, setLocalTrip] = useState<TripState | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<LoadedVenueCatalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [planningError, setPlanningError] = useState<string | null>(null);
  const [planningNotice, setPlanningNotice] = useState('');
  const [durationDays, setDurationDays] = useState<1 | 2 | 3>(2);
  const [pacing, setPacing] = useState<PacingStyle>('Moderate');
  const [selectedCategories, setSelectedCategories] = useState<Category[]>([
    'History',
    'Food',
  ]);
  const [activeDay, setActiveDay] = useState(1);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [swappingStopId, setSwappingStopId] = useState<string | null>(null);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [creatingShare, setCreatingShare] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const shared = useSharedTrip(offline);
  const hasEditLink = shared.linkId !== null;
  const trip = hasEditLink ? (shared.snapshot?.trip ?? null) : localTrip;
  const selectedStop = selectedStopId
    ? trip?.days
        .flatMap((day) => day.stops)
        .find((stop) => stop.id === selectedStopId)
    : undefined;
  const manualAvailability = useMemo(
    () =>
      catalog ? buildManualAvailability(catalog.venues, catalog.details) : {},
    [catalog],
  );
  const manualOptions: ScheduleOptions = {
    validationMode: 'manual',
    hoursByVenue: catalog?.hoursByVenue,
    policy: ACTIVE_PLANNING_POLICY,
    manualAvailability,
  };
  const venueCatalogRef = useRef<VenueCatalogHandle>(null);

  useEffect(() => {
    let isMounted = true;
    loadTrip()
      .then((savedTrip) => {
        if (!isMounted) return;
        if (savedTrip) {
          const preferences = restoreTripPreferences(savedTrip);
          setLocalTrip({ ...savedTrip, ...preferences });
          setDurationDays(preferences.durationDays);
          setPacing(preferences.pacing);
          setSelectedCategories(preferences.selectedCategories);
        }
      })
      .catch((error) => {
        console.error('Pear could not load the saved trip.', error);
        if (isMounted) {
          setStorageError('Could not load saved trip from storage.');
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsInitializing(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadVenueCatalog()
      .then((loaded) => {
        if (active) {
          setCatalog(loaded);
          setCatalogError(null);
        }
      })
      .catch((error: unknown) => {
        if (active)
          setCatalogError(
            error instanceof Error
              ? error.message
              : 'Could not load the venue catalog.',
          );
      });
    return () => {
      active = false;
    };
  }, [catalogAttempt]);

  useEffect(() => {
    const handleOnline = () => setOffline(false);
    const handleOffline = () => setOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!supabase) return;

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== 'SIGNED_IN' || !session) return;

      const userLabel = session.user.email?.split('@')[0] ?? 'traveler';
      setAccountOpen(false);
      setPlanningNotice(`Welcome, ${userLabel}!`);
    });

    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (isInitializing || !localTrip) return;
    saveTrip(localTrip).catch((error) => {
      console.error('Pear could not save the current trip.', error);
      setStorageError('Failed to save trip updates to storage.');
    });
  }, [localTrip, isInitializing]);

  useEffect(() => {
    if (!selectedStop) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        setSelectedStopId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedStop]);

  useEffect(() => {
    if (!planningNotice) return;

    const timer = window.setTimeout(() => {
      setPlanningNotice('');
    }, 2000);

    return () => window.clearTimeout(timer);
  }, [planningNotice]);

  const activeSchedule = useMemo(
    () =>
      trip?.days.find((day) => day.dayNumber === activeDay) ?? trip?.days[0],
    [activeDay, trip],
  );

  const swapIndex =
    activeSchedule?.stops.findIndex((stop) => stop.id === swappingStopId) ?? -1;

  function openShareDialog() {
    setShareError(null);
    setShareDialogOpen(true);
  }

  async function shareLocalTrip() {
    if (
      !supabase ||
      !shared.session ||
      !localTrip ||
      offline ||
      creatingShare ||
      hasEditLink
    )
      return;
    setCreatingShare(true);
    setShareError(null);
    try {
      const snapshot = await createSharedTrip(supabase, localTrip);
      shared.openCreatedTrip(snapshot);
      setSelectedStopId(null);
      setSwappingStopId(null);
      setPlanningError(null);
      setPlanningNotice('');
    } catch {
      setShareError(
        'Pear could not create the edit link. Try again in a moment.',
      );
    } finally {
      setCreatingShare(false);
    }
  }

  function leaveSharedTrip() {
    shared.leave();
    setShareDialogOpen(false);
    setSelectedStopId(null);
    setSwappingStopId(null);
    setPlanningError(null);
    setPlanningNotice('');
    setActiveDay(1);
  }

  const generate = () => {
    if (!catalog) {
      setPlanningError('The venue catalog must load before generation.');
      return;
    }
    try {
      const timestamp = new Date().toISOString();
      const nextTrip = generateTrip(
        catalog.venues,
        durationDays,
        pacing,

        selectedCategories,
        {
          hoursByVenue: catalog.planningHoursByVenue,
          policy: ACTIVE_PLANNING_POLICY,
          tripId: `trip-${createIdSuffix()}`,
          timestamp,
        },
      );
      setLocalTrip(nextTrip);
      setPlanningError(null);
      setPlanningNotice('');
      setActiveDay(1);
      setSwappingStopId(null);
      window.scrollTo(0, 0);
    } catch (error) {
      console.error('Pear could not generate the itinerary.', error);
      setPlanningError(planningMessage('generate'));
    }
  };

  const reset = async () => {
    try {
      await clearTrip();
    } catch (error) {
      console.error('Pear could not clear saved trip.', error);
      setStorageError('Failed to clear saved trip from storage.');
    }
    setLocalTrip(null);
    setSelectedStopId(null);
    setSwappingStopId(null);
    setPlanningError(null);
    setPlanningNotice('');
  };

  const updateStops = (nextStops: ScheduledStop[]) => {
    if (!trip || !activeSchedule) return false;
    if (hasEditLink && offline) {
      setPlanningError('Reconnect to the internet to edit this shared trip.');
      return false;
    }
    if (!catalog) {
      setPlanningError('Load the venue catalog before editing.');
      return false;
    }
    try {
      const recalculatedDay = recalculateEditedDay(
        trip,
        activeSchedule.dayNumber,
        nextStops,
        manualOptions,
      );
      const days = trip.days.map((day) =>
        day.dayNumber === activeSchedule.dayNumber ? recalculatedDay : day,
      );
      const nextTrip = { ...trip, days, lastUpdated: new Date().toISOString() };
      if (hasEditLink) {
        if (!shared.commit(nextTrip)) {
          setPlanningError(
            'Wait for the current shared edit to finish saving.',
          );
          return false;
        }
      } else {
        setLocalTrip(nextTrip);
        setPlanningNotice('Your itinerary has been updated.');
      }
      setPlanningError(null);
      setSelectedStopId(null);
      return true;
    } catch (error) {
      console.error('Pear could not apply the schedule change.', error);
      setPlanningError(planningMessage('edit'));
      return false;
    }
  };

  const moveStop = (index: number, direction: -1 | 1) => {
    if (!activeSchedule) return;
    if (activeSchedule.stops[index].isMealSlot) {
      setPlanningError('Meal anchors stay within their required windows.');
      return;
    }
    let nextIndex = index + direction;
    while (activeSchedule.stops[nextIndex]?.isMealSlot) nextIndex += direction;
    if (nextIndex < 0 || nextIndex >= activeSchedule.stops.length) return;
    const nextStops = [...activeSchedule.stops];
    [nextStops[index], nextStops[nextIndex]] = [
      nextStops[nextIndex],
      nextStops[index],
    ];
    updateStops(nextStops);
  };

  const addVenue = (venue: Venue) => {
    if (!activeSchedule || !trip || !catalog) return false;
    if (!trip.selectedCategories.includes(venue.category)) {
      setPlanningError('Choose a venue matching your selected trip interests.');
      return false;
    }
    if (!catalog.venues.some((candidate) => candidate.id === venue.id)) {
      setPlanningError('Choose a venue from the loaded catalog.');
      return false;
    }
    if (
      trip.days.some((day) =>
        day.stops.some((stop) => stop.venueId === venue.id),
      )
    ) {
      setPlanningError(
        `${venue.name} is already in this trip. Choose an unvisited venue.`,
      );
      return false;
    }
    return updateStops([
      ...activeSchedule.stops,
      {
        id: `${venue.id}-day-${activeSchedule.dayNumber}-manual-${createIdSuffix()}`,
        venueId: venue.id,
        venue,
        dayNumber: activeSchedule.dayNumber,
        timeBlock: 'Morning',
        arrivalTime: '',
        departureTime: '',
        transitBufferMinutes: 0,
      },
    ]);
  };

  const removeStop = (index: number) => {
    if (!activeSchedule) return;
    updateStops(
      activeSchedule.stops.filter((_, stopIndex) => stopIndex !== index),
    );
  };

  const activeSwapStop = activeSchedule?.stops[swapIndex];
  const existingStopIds = new Set(
    trip?.days.flatMap((day) => day.stops.map((stop) => stop.venueId)) ?? [],
  );

  const alternativeVenues =
    catalog && activeSwapStop
      ? catalog.venues.filter(
          (venue) =>
            (!activeSwapStop.isMealSlot || venue.category === 'Food') &&
            !existingStopIds.has(venue.id),
        )
      : [];

  const handleSelectAlternative = (newVenue: Venue) => {
    if (
      !activeSwapStop ||
      !activeSchedule ||
      !alternativeVenues.some((venue) => venue.id === newVenue.id)
    )
      return;
    const nextStops = [...activeSchedule.stops];
    nextStops[swapIndex] = {
      ...activeSwapStop,
      venueId: newVenue.id,
      venue: newVenue,
    };
    if (updateStops(nextStops)) setSwappingStopId(null);
  };

  if (isInitializing) {
    return (
      <div className={offline ? 'app-shell has-offline-banner' : 'app-shell'}>
        {offline && (
          <div className="offline-banner">
            <WifiOff size={16} /> You are offline. Your itineraries remain
            accessible.
          </div>
        )}
        <header className="topbar setup-topbar">
          <div className="brand">
            <img className="brand-logo" src={logoUrl} alt="Pear" />
          </div>
        </header>
      </div>
    );
  }

  return (
    <div className={offline ? 'app-shell has-offline-banner' : 'app-shell'}>
      {catalogError && (
        <div className="error-banner" role="alert">
          {catalogError}{' '}
          <button
            type="button"
            onClick={() => {
              setCatalogError(null);
              setCatalogAttempt((attempt) => attempt + 1);
            }}
          >
            Retry catalog
          </button>
        </div>
      )}
      {planningError && !activeSwapStop && (
        <div className="error-banner" role="alert">
          {planningError}
        </div>
      )}
      {planningNotice && (
        <div className="planning-toast" role="status" aria-live="polite">
          {planningNotice}
        </div>
      )}
      {trip &&
        catalog &&
        trip.days.some((day) => !validateSavedSchedule(day, manualOptions)) && (
          <div className="error-banner" role="status">
            This saved itinerary needs attention. Your stops are preserved; edit
            a stop or start a new trip to refresh the schedule.
          </div>
        )}
      {offline && (
        <div className="offline-banner">
          <WifiOff size={16} /> You are offline. Your itineraries remain
          accessible.
        </div>
      )}
      {storageError && (
        <div className="error-banner" role="alert">
          <AlertCircle size={16} />
          <span>{storageError}</span>
          <button
            type="button"
            onClick={() => setStorageError(null)}
            aria-label="Dismiss alert"
            style={{
              marginLeft: 'auto',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'inherit',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {trip && hasEditLink && (shared.error || shared.saveError) && (
        <div className="error-banner" role="alert">
          {shared.error || shared.saveError}
          {shared.error && <button onClick={shared.retry}>Try again</button>}
        </div>
      )}
      <header
        className={trip ? 'topbar planner-topbar' : 'topbar setup-topbar'}
      >
        <div className="brand">
          <img className="brand-logo" src={logoUrl} alt="Pear" />
        </div>
        <div className="absolute right-6 flex items-center gap-2">
          <button
            type="button"
            className="ghost-button"
            style={{ position: 'static' }}
            aria-current={accountOpen ? 'page' : undefined}
            onClick={() => setAccountOpen((open) => !open)}
          >
            {accountOpen
              ? 'Back'
              : shared.session
                ? `Welcome, ${shared.session.user.email?.split('@')[0] ?? 'traveler'}`
                : 'Sign up / Sign in'}
          </button>
          {trip && (
            <button
              className="ghost-button"
              style={{ position: 'static' }}
              onClick={hasEditLink ? leaveSharedTrip : reset}
            >
              {hasEditLink ? (
                'Leave trip'
              ) : (
                <>
                  <RotateCcw size={16} /> New trip
                </>
              )}
            </button>
          )}
        </div>
      </header>

      {trip && !accountOpen && (
        <div className="mx-auto mt-4 flex w-[calc(100%-2rem)] max-w-[1080px] flex-wrap items-center justify-end gap-x-3 gap-y-2">
          {hasEditLink && (
            <p role="status" className="mr-auto text-sm text-slate-700">
              {offline
                ? 'Shared trip · Reconnect to edit'
                : shared.saving
                  ? 'Saving shared changes…'
                  : shared.notice || 'Shared trip · Live edits'}
            </p>
          )}
          <ShareTripButton onClick={openShareDialog} />
        </div>
      )}
      {accountOpen ? (
        <main className="mx-auto mt-8 grid w-[calc(100%-2rem)] max-w-[480px] gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Your Pear account
            </h1>
            <p className="mt-2 text-slate-700">
              Create an account or sign in with Supabase.
            </p>
          </div>
          {supabase ? (
            <AuthModal client={supabase} session={shared.session} />
          ) : (
            <p role="alert" className="text-red-800">
              Account access is unavailable. Check the Supabase URL and
              publishable key in .env.local, then restart the app.
            </p>
          )}
        </main>
      ) : hasEditLink && !trip ? (
        <SharedTripEntry
          client={supabase}
          session={shared.session}
          authReady={shared.authReady}
          offline={offline}
          error={shared.error}
          onRetry={shared.retry}
          onClose={leaveSharedTrip}
        />
      ) : !trip ? (
        <main className="setup-layout">
          <section className="hero-copy">
            <h1>Make time for the moments that matter.</h1>
            <p className="hero-text">
              Build a balanced New York City itinerary in seconds,
              <br />
              then take it with you—even offline.
            </p>
          </section>
          {catalog ? (
            <TripSetupForm
              durationDays={durationDays}
              pacing={pacing}
              selectedCategories={selectedCategories}
              onDurationChange={setDurationDays}
              onPacingChange={setPacing}
              onCategoriesChange={setSelectedCategories}
              onGenerate={generate}
            />
          ) : (
            <p role="status">
              {catalogError
                ? 'Catalog unavailable. Use Retry catalog above.'
                : 'Loading the local venue catalog…'}
            </p>
          )}
        </main>
      ) : (
        <TimelinePlanner
          key={shared.snapshot?.id ?? trip.id}
          trip={trip}
          activeDay={activeSchedule?.dayNumber ?? activeDay}
          activeSchedule={activeSchedule}
          onDayChange={(day) => {
            setActiveDay(day);
            setSwappingStopId(null);
          }}
          onSelectStop={(stop) => setSelectedStopId(stop.id)}
          onMoveStop={moveStop}
          onRemoveStop={removeStop}
          onSwapStop={(index) => {
            setPlanningError(null);
            setSwappingStopId(activeSchedule?.stops[index]?.id ?? null);
          }}
          venues={catalog?.venues ?? []}
          visitedIds={trip.days.flatMap((day) =>
            day.stops.map((stop) => stop.venueId),
          )}
          onAddVenue={addVenue}
          venueCatalogRef={venueCatalogRef}
          availabilityByVenue={manualAvailability}
        />
      )}
      {shareDialogOpen && trip && (
        <ShareTripDialog
          client={supabase}
          session={shared.session}
          authReady={shared.authReady}
          offline={offline}
          busy={creatingShare}
          error={shareError}
          link={shared.snapshot ? sharedTripUrl(shared.snapshot.id) : null}
          onCreate={() => void shareLocalTrip()}
          onClose={() => {
            if (!creatingShare) setShareDialogOpen(false);
          }}
        />
      )}
      {selectedStop && (
        <VenueModal
          stop={selectedStop}
          onClose={() => setSelectedStopId(null)}
          availability={manualAvailability[selectedStop.venueId]}
        />
      )}

      {activeSwapStop && (
        <div className="modal-backdrop" onClick={() => setSwappingStopId(null)}>
          <div
            className="venue-modal swap-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setSwappingStopId(null)}
            >
              <X size={18} />
            </button>
            <span className="category-label">
              {activeSwapStop.venue.category}
            </span>
            <h2>Swap {activeSwapStop.venue.name}</h2>
            <p>
              {activeSwapStop.isMealSlot
                ? 'Choose a Food venue for this protected meal.'
                : 'Choose an activity from any category.'}{' '}
              Times and travel will be recalculated.
            </p>
            {planningError && (
              <div className="swap-error" role="alert">
                <AlertCircle size={18} aria-hidden="true" />
                <span>{planningError}</span>
              </div>
            )}

            <div
              className="alternatives-list"
              style={{
                marginTop: '1rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem',
              }}
            >
              {!catalog ? (
                <p>
                  {catalogError
                    ? `Catalog unavailable: ${catalogError}`
                    : 'Loading the local venue catalog…'}
                </p>
              ) : (
                alternativeVenues.map((venue) => (
                  <div
                    key={venue.id}
                    className="stop-card"
                    style={{ cursor: 'pointer', padding: '0.85rem', margin: 0 }}
                    onClick={() => handleSelectAlternative(venue)}
                  >
                    <h3>{venue.name}</h3>
                    <p>{venue.address}</p>
                    {(() => {
                      const availability = manualAvailability[venue.id];

                      return (
                        <p className="swap-hours">
                          <strong>Hours:</strong>{' '}
                          {availability?.status === 'published'
                            ? availability.intervals
                                .map(([open, close]) => {
                                  const closingLabel =
                                    close % 1440 === 0 && close > open
                                      ? 'midnight'
                                      : formatVenueHour(close / 60);

                                  return `${formatVenueHour(open / 60)}–${closingLabel}`;
                                })
                                .join(', ')
                            : 'hours unavailable'}
                        </p>
                      );
                    })()}
                    <div className="modal-meta" style={{ marginTop: '0.5rem' }}>
                      <span>{venue.category}</span>
                      <span>{venue.dwellTimeMinutes} min visit</span>
                      <span>{venue.costTier}</span>
                    </div>
                  </div>
                ))
              )}
              {catalog && alternativeVenues.length === 0 && (
                <p>
                  No unvisited {activeSwapStop.isMealSlot ? 'Food ' : ''}venues
                  remain.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
