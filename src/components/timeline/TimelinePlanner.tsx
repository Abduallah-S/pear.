import { ArrowDown, ArrowUp, MapPin, RefreshCw, Sparkles, X } from 'lucide-react';
import type { DaySchedule, ScheduledStop, TripState } from '../../types/trip';
import { TransitDivider } from './TransitDivider';
import './TimelinePlanner.css';

interface TimelinePlannerProps {
  trip: TripState;
  activeDay: number;
  activeSchedule: DaySchedule | undefined;
  onDayChange: (day: number) => void;
  onRegenerate: () => void;
  onSelectStop: (stop: ScheduledStop) => void;
  onMoveStop: (index: number, direction: -1 | 1) => void;
  onRemoveStop: (index: number) => void;
  onSwapStop: (index: number) => void;
}

export function TimelinePlanner({
  trip,
  activeDay,
  activeSchedule,
  onDayChange,
  onRegenerate,
  onSelectStop,
  onMoveStop,
  onRemoveStop,
  onSwapStop,
}: TimelinePlannerProps) {
  return (
    <main className="planner">
      <section className="planner-heading">
        <div>
          <p className="eyebrow">YOUR ITINERARY · {trip.city.toUpperCase()}</p>
          <h1>A little more living.</h1>
          <p className="hero-text">
            A {trip.pacing.toLowerCase()} {trip.durationDays}-day plan, tailored
            to your interests.
          </p>
        </div>
        <button className="primary-button compact" onClick={onRegenerate}>
          <Sparkles size={17} /> Regenerate
        </button>
      </section>
      <div className="day-tabs">
        {trip.days.map((day) => (
          <button
            key={day.dayNumber}
            className={
              activeDay === day.dayNumber ? 'day-tab active' : 'day-tab'
            }
            onClick={() => onDayChange(day.dayNumber)}
          >
            Day {day.dayNumber}
            <span>{day.stops.length} stops</span>
          </button>
        ))}
      </div>
      {activeSchedule && (
        <section className="summary-row">
          <div>
            <strong>{activeSchedule.totalWalkingMiles} mi</strong>
            <span>estimated walking</span>
          </div>
          <div>
            <strong>{activeSchedule.totalDwellHours} hrs</strong>
            <span>visits, including meals</span>
          </div>
          <div>
            <strong>{activeSchedule.stops.length}</strong>
            <span>stops</span>
          </div>
          <div>
            <strong>{trip.pacing}</strong>
            <span>pace</span>
          </div>
        </section>
      )}
      <section className="timeline">
        {activeSchedule?.stops.map((stop, index) => (
          <div key={stop.id}>
            <TransitDivider estimate={stop.travelFromPrevious} />
            <article className="stop-card">
              <div className="time-column">
                <strong>{stop.arrivalTime}</strong>
                <span>{stop.timeBlock}</span>
              </div>
              <div className="stop-content">
                <div className="stop-topline">
                  <div className="stop-labels">
                    <span className="category-label">
                      {stop.venue.category}
                    </span>
                    <span className="cost">{stop.venue.costTier}</span>
                  </div>
                </div>
                <h2>{stop.venue.name}</h2>
                {stop.isMealSlot && (
                  <span>Protected meal · at least 60 min</span>
                )}
                <p>{stop.venue.address}</p>
                <div className="stop-actions">
                  <button onClick={() => onSelectStop(stop)}>
                    View details
                  </button>
                  <button
                    aria-label="Swap venue with alternative"
                    onClick={() => onSwapStop(index)}
                  >
                    <RefreshCw size={14} /> Swap
                  </button>
                  <button
                    aria-label="Move stop up"
                    onClick={() => onMoveStop(index, -1)}
                    disabled={
                      stop.isMealSlot ||
                      !activeSchedule.stops
                        .slice(0, index)
                        .some((candidate) => !candidate.isMealSlot)
                    }
                  >
                    <ArrowUp size={14} /> Up
                  </button>
                  <button
                    aria-label="Move stop down"
                    onClick={() => onMoveStop(index, 1)}
                    disabled={
                      stop.isMealSlot ||
                      !activeSchedule.stops
                        .slice(index + 1)
                        .some((candidate) => !candidate.isMealSlot)
                    }
                  >
                    <ArrowDown size={14} /> Down
                  </button>
                  <button
                    aria-label="Remove stop"
                    disabled={stop.isMealSlot}
                    onClick={() => onRemoveStop(index)}
                  >
                    <X size={14} /> Remove
                  </button>
                </div>
              </div>
            </article>
          </div>
        ))}
        {!activeSchedule?.stops.length && (
          <div className="empty-state">
            <MapPin size={28} />
            <h2>Your day is wide open.</h2>
            <p>Generate a new itinerary to fill it with possibilities.</p>
          </div>
        )}
      </section>
    </main>
  );
}