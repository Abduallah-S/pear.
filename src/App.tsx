import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, RotateCcw, WifiOff, X } from 'lucide-react';
import type {
  Category,
  PacingStyle,
  ScheduledStop,
  TripState,
  Venue,
} from './types/trip';
import { nycVenues } from './data/nycVenues';
import { recalculateDaySchedule } from './engine/recalculate';
import { generateTrip } from './engine/scheduler';
import { clearTrip, loadTrip, saveTrip } from './lib/storage/dexieStorage';
import { TripSetupForm } from './components/onboarding/TripSetupForm';
import { TimelinePlanner } from './components/timeline/TimelinePlanner';
import { VenueModal } from './components/venues/VenueModal';
import { VenueCatalog } from './components/venues/VenueCatalog';
import './styles/layout.css';
import './styles/shared.css';
import './styles/responsive.css';

function App() {
  const [trip, setTrip] = useState<TripState | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [durationDays, setDurationDays] = useState<1 | 2 | 3>(2);
  const [pacing, setPacing] = useState<PacingStyle>('Moderate');
  const [selectedCategories, setSelectedCategories] = useState<Category[]>([]);
  const [activeDay, setActiveDay] = useState(1);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [selectedStop, setSelectedStop] = useState<ScheduledStop | null>(null);

  useEffect(() => {
    let isMounted = true;
    loadTrip()
      .then((savedTrip) => {
        if (!isMounted) return;
        if (savedTrip) {
          setTrip({
            ...savedTrip,
            days: savedTrip.days.map((day) => recalculateDaySchedule(day)),
          });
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
    const nextTrip = generateTrip(
      nycVenues,
      durationDays,
      pacing,
      selectedCategories,
    );
    setTrip(nextTrip);
    setActiveDay(1);
    window.scrollTo(0, 0);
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
  };

  const updateStops = (nextStops: ScheduledStop[]) => {
    if (!trip || !activeSchedule) return;
    const recalculatedDay = recalculateDaySchedule({
      ...activeSchedule,
      stops: nextStops,
    });
    recalculatedDay.stops = recalculatedDay.stops.map((stop) => {
      const [clock, period] = stop.arrivalTime.split(' ');
      const hour =
        (Number(clock.split(':')[0]) % 12) + (period === 'PM' ? 12 : 0);
      return {
        ...stop,
        timeBlock: hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening',
      };
    });
    const days = trip.days.map((day) =>
      day.dayNumber === activeSchedule.dayNumber ? recalculatedDay : day,
    );
    setTrip({ ...trip, days, lastUpdated: new Date().toISOString() });
  };

  const moveStop = (index: number, direction: -1 | 1) => {
    if (!activeSchedule) return;
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= activeSchedule.stops.length) return;
    const nextStops = [...activeSchedule.stops];
    [nextStops[index], nextStops[nextIndex]] = [
      nextStops[nextIndex],
      nextStops[index],
    ];
    updateStops(nextStops);
  };

  const addVenue = (venue: Venue) => {
    if (!activeSchedule || !trip) return;
    if (
      trip.days.some((day) =>
        day.stops.some((stop) => stop.venueId === venue.id),
      )
    )
      return;
    updateStops([
      ...activeSchedule.stops,
      {
        id: `${venue.id}-day-${activeSchedule.dayNumber}-manual`,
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
        {offline && (
          <div className="offline-banner">
            <WifiOff size={16} /> You are offline. Your itineraries remain
            accessible.
          </div>
        )}
        <header className="topbar setup-topbar">
          <div className="brand">
            <img className="brand-logo" src="/pear-logo.png" alt="Pear" />
          </div>
        </header>
      </div>
    );
  }

  return (
    <div className={offline ? 'app-shell has-offline-banner' : 'app-shell'}>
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
          <img className="brand-logo" src="/pear-logo.png" alt="Pear" />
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
          <TripSetupForm
            durationDays={durationDays}
            pacing={pacing}
            selectedCategories={selectedCategories}
            onDurationChange={setDurationDays}
            onPacingChange={setPacing}
            onCategoriesChange={setSelectedCategories}
            onGenerate={generate}
          />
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

      {trip && activeSchedule && (
        <VenueCatalog
          venues={nycVenues}
          visitedIds={trip.days.flatMap((day) =>
            day.stops.map((stop) => stop.venueId),
          )}
          dayNumber={activeSchedule.dayNumber}
          onAdd={addVenue}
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
