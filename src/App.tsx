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
import { TripSetupForm } from './components/onboarding/TripSetupForm';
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
  const [trip, setTrip] = useState<TripState | null>(null);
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
  const [selectedStop, setSelectedStop] = useState<ScheduledStop | null>(null);
  const [swappingIndex, setSwappingIndex] = useState<number | null>(null);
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
          setTrip({ ...savedTrip, ...preferences });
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
    if (isInitializing || !trip) return;
    saveTrip(trip).catch((error) => {
      console.error('Pear could not save the current trip.', error);
      setStorageError('Failed to save trip updates to storage.');
    });
  }, [trip, isInitializing]);

  useEffect(() => {
    if (!selectedStop) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        setSelectedStop(null);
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
      setTrip(nextTrip);
      setPlanningError(null);
      setPlanningNotice('');
      setActiveDay(1);
      setSwappingIndex(null);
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
    setTrip(null);
    setSelectedStop(null);
    setSwappingIndex(null);
    setPlanningError(null);
    setPlanningNotice('');
  };

  const updateStops = (nextStops: ScheduledStop[]) => {
    if (!trip || !activeSchedule) return false;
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
      setTrip({ ...trip, days, lastUpdated: new Date().toISOString() });
      setPlanningError(null);
      setPlanningNotice('Your itinerary has been updated.');
      setSelectedStop(null);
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

  const activeSwapStop =
    swappingIndex !== null && activeSchedule
      ? activeSchedule.stops[swappingIndex]
      : null;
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
      swappingIndex === null ||
      !activeSchedule ||
      !alternativeVenues.some((venue) => venue.id === newVenue.id)
    )
      return;
    const currentStop = activeSchedule.stops[swappingIndex];
    const nextStops = [...activeSchedule.stops];
    nextStops[swappingIndex] = {
      ...currentStop,
      venueId: newVenue.id,
      venue: newVenue,
    };
    if (updateStops(nextStops)) setSwappingIndex(null);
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
      {planningError && swappingIndex === null && (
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
      <header
        className={trip ? 'topbar planner-topbar' : 'topbar setup-topbar'}
      >
        <div className="brand">
          <img className="brand-logo" src={logoUrl} alt="Pear" />
        </div>
        {trip && (
          <button className="ghost-button" onClick={reset}>
            <RotateCcw size={16} /> New trip
          </button>
        )}
      </header>

      {!trip ? (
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
          trip={trip}
          activeDay={activeDay}
          activeSchedule={activeSchedule}
          onDayChange={(day) => {
            setActiveDay(day);
            setSwappingIndex(null);
          }}
          onSelectStop={setSelectedStop}
          onMoveStop={moveStop}
          onRemoveStop={removeStop}
          onSwapStop={(index) => {
            setPlanningError(null);
            setSwappingIndex(index);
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
      {selectedStop && (
        <VenueModal
          stop={selectedStop}
          onClose={() => setSelectedStop(null)}
          availability={manualAvailability[selectedStop.venueId]}
        />
      )}

      {swappingIndex !== null && activeSwapStop && (
        <div className="modal-backdrop" onClick={() => setSwappingIndex(null)}>
          <div
            className="venue-modal swap-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setSwappingIndex(null)}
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
