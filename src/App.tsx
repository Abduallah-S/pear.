import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, WifiOff } from 'lucide-react';
import type {
  Category,
  PacingStyle,
  ScheduledStop,
  TripState,
} from './types/trip';
import { nycVenues } from './data/nycVenues';
import { recalculateDaySchedule } from './engine/recalculate';
import { generateTrip } from './engine/scheduler';
import { TripSetupForm } from './components/onboarding/TripSetupForm';
import { TimelinePlanner } from './components/timeline/TimelinePlanner';
import { VenueModal } from './components/venues/VenueModal';
import './styles/layout.css';
import './styles/shared.css';

const STORAGE_KEY = 'pear-active-trip';
function loadSavedTrip(): TripState | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsedTrip = JSON.parse(saved) as TripState;
    return {
      ...parsedTrip,
      days: parsedTrip.days.map((day) => recalculateDaySchedule(day)),
    };
  } catch (error) {
    console.error('Pear could not load the saved trip.', error);
    return null;
  }
}

function App() {
  const [trip, setTrip] = useState<TripState | null>(loadSavedTrip);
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
    if (!trip) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trip));
    } catch (error) {
      console.error('Pear could not save the current trip.', error);
    }
  }, [trip]);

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

  const reset = () => {
    localStorage.removeItem(STORAGE_KEY);
    setTrip(null);
    setSelectedStop(null);
  };

  const updateStops = (nextStops: ScheduledStop[]) => {
    if (!trip || !activeSchedule) return;
    const recalculatedDay = recalculateDaySchedule({
      ...activeSchedule,
      stops: nextStops,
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

  const removeStop = (index: number) => {
    if (!activeSchedule) return;
    updateStops(
      activeSchedule.stops.filter((_, stopIndex) => stopIndex !== index),
    );
  };

  return (
    <div className="app-shell">
      {offline && (
        <div className="offline-banner">
          <WifiOff size={16} /> You are offline. Your itineraries remain
          accessible.
        </div>
      )}
      <header
        className={trip ? 'topbar planner-topbar' : 'topbar setup-topbar'}
      >
        <div className="brand">
          <img className="brand-logo" src="/pear-logo.png?v=3" alt="Pear" />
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
        />
      )}

      {selectedStop && (
        <VenueModal stop={selectedStop} onClose={() => setSelectedStop(null)} />
      )}
    </div>
  );
}

export default App;
