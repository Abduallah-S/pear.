import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, RotateCcw, WifiOff, X } from 'lucide-react';
import type {
  Category,
  PacingStyle,
  ScheduledStop,
  TripState,
  Venue,
} from './types/trip';
import { loadVenueCatalog, type VenueCatalog } from './data/nycVenues';
import { recalculateDaySchedule } from './engine/recalculate';
import { generateTrip } from './engine/scheduler';
import { validateSavedSchedule } from './engine/scheduleConstraints';
import { clearTrip, loadTrip, saveTrip } from './lib/storage/dexieStorage';
import { TripSetupForm } from './components/onboarding/TripSetupForm';
import { TimelinePlanner } from './components/timeline/TimelinePlanner';
import { VenueModal } from './components/venues/VenueModal';
import './styles/layout.css';
import './styles/shared.css';

const logoUrl = `${import.meta.env.BASE_URL}pear-logo.png`;

function App() {
  const [trip, setTrip] = useState<TripState | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<VenueCatalog | null>(null);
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

  useEffect(() => {
    let isMounted = true;
    loadTrip()
      .then((savedTrip) => {
        if (!isMounted) return;
        if (savedTrip) {
          setTrip(savedTrip);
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
      const notices: string[] = [];
      const timestamp = new Date().toISOString();
      const nextTrip = generateTrip(
        catalog.eligibleVenues,
        durationDays,
        pacing,
        selectedCategories,
        {
          hoursByVenue: catalog.hoursByVenue,
          tripId: `trip-${crypto.randomUUID()}`,
          timestamp,
          onNotice: (notice) => notices.push(notice),
        },
      );
      setTrip(nextTrip);
      setPlanningError(null);
      setPlanningNotice(notices.join(' '));
      setActiveDay(1);
      window.scrollTo(0, 0);
    } catch (error) {
      setPlanningError(
        error instanceof Error
          ? error.message
          : 'Could not create a feasible itinerary.',
      );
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
    setPlanningError(null);
    setPlanningNotice('');
  };

  const updateStops = (nextStops: ScheduledStop[]) => {
    if (!trip || !activeSchedule) return;
    if (!catalog) {
      setPlanningError('Load the venue catalog before editing.');
      return;
    }
    if (
      !validateSavedSchedule(activeSchedule, {
        hoursByVenue: catalog.hoursByVenue,
      })
    ) {
      setPlanningError(
        'Regenerate this saved itinerary before editing so meals and opening hours can be protected.',
      );
      return;
    }
    if (
      activeSchedule.stops.filter((stop) => stop.isMealSlot).length !==
      nextStops.filter((stop) => stop.isMealSlot).length
    ) {
      setPlanningError(
        'Lunch and dinner are protected. Remove an activity instead.',
      );
      return;
    }
    try {
      const recalculatedDay = recalculateDaySchedule(
        {
          ...activeSchedule,
          stops: nextStops,
        },
        540,
        { hoursByVenue: catalog.hoursByVenue },
      );
      const days = trip.days.map((day) =>
        day.dayNumber === activeSchedule.dayNumber ? recalculatedDay : day,
      );
      setTrip({ ...trip, days, lastUpdated: new Date().toISOString() });
      setPlanningError(null);
      setPlanningNotice('Schedule and daily totals updated.');
      setSelectedStop(null);
    } catch (error) {
      setPlanningError(
        error instanceof Error
          ? error.message
          : 'This edit cannot fit within the schedule.',
      );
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

  const removeStop = (index: number) => {
    if (!activeSchedule) return;
    updateStops(
      activeSchedule.stops.filter((_, stopIndex) => stopIndex !== index),
    );
  };

  const [swappingIndex, setSwappingIndex] = useState<number | null>(null);

  const activeSwapStop = swappingIndex !== null && activeSchedule ? activeSchedule.stops[swappingIndex] : null;
  const existingStopIds = activeSchedule ? new Set(activeSchedule.stops.map(s => s.venue.id)) : new Set();
  
  const alternativeVenues = activeSwapStop 
    ? nycVenues.filter(v => v.category === activeSwapStop.venue.category && !existingStopIds.has(v.id))
    : [];

  const handleSelectAlternative = (newVenue: Venue) => {
    if (swappingIndex === null || !activeSchedule) return;
    const currentStop = activeSchedule.stops[swappingIndex];
    const nextStops = [...activeSchedule.stops];
    nextStops[swappingIndex] = {
      ...currentStop,
      venue: newVenue,
    };
    updateStops(nextStops);
    setSwappingIndex(null);
  };

  if (isInitializing) {
    return (
      <div className="app-shell">
        <header className="topbar setup-topbar">
          <div className="brand">
            <img className="brand-logo" src={logoUrl} alt="Pear" />
          </div>
        </header>
      </div>
    );
  }

  return (
    <div className="app-shell">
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
      {planningError && (
        <div className="error-banner" role="alert">
          {planningError}
        </div>
      )}
      {planningNotice && <p role="status">{planningNotice}</p>}
      {catalog && (
        <p className="hero-text">
          Undated plans use common weekly hours;{' '}
          {catalog.venues.length - catalog.eligibleVenues.length} venues need a
          date or confirmed access. Holiday and exceptional closures are not
          included.
        </p>
      )}
      {trip &&
        catalog &&
        trip.days.some(
          (day) =>
            !validateSavedSchedule(day, { hoursByVenue: catalog.hoursByVenue }),
        ) && (
          <div className="error-banner" role="status">
            This saved itinerary needs regeneration to meet current meal and
            opening-hours rules. Your saved times have been preserved.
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
          onDayChange={setActiveDay}
          onRegenerate={generate}
          onSelectStop={setSelectedStop}
          onMoveStop={moveStop}
          onRemoveStop={removeStop}
          onSwapStop={(index) => setSwappingIndex(index)} // <--- Add this prop here
        />
      )}

      {selectedStop && (
        <VenueModal stop={selectedStop} onClose={() => setSelectedStop(null)} />
      )}

      {swappingIndex !== null && activeSwapStop && (
        <div className="modal-backdrop" onClick={() => setSwappingIndex(null)}>
          <div className="venue-modal" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setSwappingIndex(null)}>
              <X size={18} />
            </button>
            <span className="category-label">{activeSwapStop.venue.category}</span>
            <h2>Swap {activeSwapStop.venue.name}</h2>
            <p>Choose an alternative venue for this time slot:</p>
            
            <div className="alternatives-list" style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '350px', overflowY: 'auto' }}>
              {alternativeVenues.map((venue) => (
                <div 
                  key={venue.id} 
                  className="stop-card" 
                  style={{ cursor: 'pointer', padding: '0.85rem', margin: 0 }}
                  onClick={() => handleSelectAlternative(venue)}
                >
                  <h3>{venue.name}</h3>
                  <p>{venue.address}</p>
                  <div className="modal-meta" style={{ marginTop: '0.5rem' }}>
                    <span>{venue.dwellTimeMinutes} min visit</span>
                    <span>{venue.costTier}</span>
                  </div>
                </div>
              ))}
              {alternativeVenues.length === 0 && (
                <p>No other alternative venues found in this category.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
