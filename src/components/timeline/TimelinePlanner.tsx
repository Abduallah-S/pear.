import { ArrowDown, ArrowUp, MapPin, RefreshCw, X } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import type { DaySchedule, ScheduledStop, Venue } from '../../types/trip';
import {
  transportChoiceFor,
  transportLegKey,
  type TransportChoice,
} from '../../engine/recalculate';
import { TransitDivider } from './TransitDivider';
import { VenueCatalog } from '../venues/VenueCatalog';
import type { VenueCatalogHandle } from '../venues/VenueCatalog';
import type { ManualVenueAvailability } from '../../lib/venueFilters';
import { hasReportedHours, isLiveVenue } from '../../lib/discovery/liveVenue';
import { tripDateAt } from '../../lib/storage/tripDates';
import { LiveVenueAttribution } from '../venues/discovery/LiveVenueAttribution';
import { PlanningAdjustments } from '../summary/PlanningAdjustments';
import './TimelinePlanner.css';

import type { LocalItinerary } from '../../lib/discovery/selectedItinerary';

interface TimelinePlannerProps {
  trip: LocalItinerary;
  activeDay: number;
  activeSchedule: DaySchedule | undefined;
  onDayChange: (day: number) => void;
  onSelectStop: (stop: ScheduledStop) => void;
  onMoveStop: (index: number, direction: -1 | 1) => void;
  onRemoveStop: (index: number) => void;
  onSwapStop: (index: number) => void;
  onChangeTransport: (
    from: ScheduledStop,
    to: ScheduledStop,
    choice: TransportChoice,
  ) => string | undefined;
  venues: Venue[];
  visitedIds: string[];
  nearbyDiscovery?: ReactNode;
  onAddVenue: (venue: Venue) => boolean;
  venueCatalogRef: RefObject<VenueCatalogHandle | null>;
  availabilityByVenue?: Record<string, ManualVenueAvailability>;
}

const dayDateFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

export function TimelinePlanner({
  trip,
  activeDay,
  activeSchedule,
  onDayChange,
  onSelectStop,
  onMoveStop,
  onRemoveStop,
  onSwapStop,
  onChangeTransport,
  venues,
  visitedIds,
  onAddVenue,
  nearbyDiscovery,
  venueCatalogRef,
  availabilityByVenue,
}: TimelinePlannerProps) {
  const visits = new Map<string, { name: string; days: number[] }>();
  for (const day of trip.days) {
    for (const stop of day.stops) {
      const visit = visits.get(stop.venueId);
      if (visit) visit.days.push(day.dayNumber);
      else
        visits.set(stop.venueId, {
          name: stop.venue.name,
          days: [day.dayNumber],
        });
    }
  }
  const repeats = [...visits].filter(([, { days }]) => days.length > 1);
  const mealLabel = (stop: ScheduledStop) =>
    'destination' in trip
      ? stop.id.endsWith('-lunch')
        ? 'Lunch'
        : 'Dinner'
      : stop.timeBlock === 'Morning'
        ? 'Breakfast'
        : stop.timeBlock === 'Afternoon'
          ? 'Lunch'
          : 'Dinner';

  function renderTravelLeg(from: ScheduledStop | undefined, to: ScheduledStop) {
    if (!from) return null;

    const choice = transportChoiceFor(
      trip.transportation,
      from.venue,
      to.venue,
      to.dayNumber,
    );
    const leg = transportLegKey(from.venue, to.venue, to.dayNumber);
    return (
      <TransitDivider
        key={`${leg}:${choice?.mode ?? 'walk'}:${choice?.minutes ?? ''}`}
        from={from}
        to={to}
        estimate={to.travelFromPrevious}
        choice={choice}
        onApply={(nextChoice) => onChangeTransport(from, to, nextChoice)}
      />
    );
  }

  return (
    <main className="planner">
      <section className="planner-heading">
        <div>
          <p className="eyebrow">YOUR ITINERARY · {trip.city.toUpperCase()}</p>
          <h1>A little more living.</h1>
          <p className="hero-text">
            {'destination' in trip
              ? `${trip.durationDays}-day plan · ${trip.destination.timeZone ?? 'Destination local time (time zone unverified)'}`
              : `A ${trip.pacing.toLowerCase()} ${trip.durationDays}-day plan, tailored to your interests.`}
          </p>
          {repeats.length > 0 && (
            <details className="hero-text">
              <summary>Repeated venues</summary>
              <ul>
                {repeats.map(([id, { name, days }]) => (
                  <li key={id}>
                    {name} · Days {days.join(', ')}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <VenueCatalog
          nearbyDiscovery={nearbyDiscovery}
          venues={venues}
          visitedIds={visitedIds}
          dayNumber={activeSchedule?.dayNumber ?? activeDay}
          onAdd={onAddVenue}
          ref={venueCatalogRef}
          availabilityByVenue={availabilityByVenue}
        />
      </section>
      <div className="day-tabs">
        {trip.days.map((day) => {
          const date =
            trip.startDate && tripDateAt(trip.startDate, day.dayNumber - 1);
          const isActive = activeDay === day.dayNumber;
          return (
            <button
              key={day.dayNumber}
              className={isActive ? 'day-tab active' : 'day-tab'}
              aria-pressed={isActive}
              onClick={() => onDayChange(day.dayNumber)}
            >
              Day {day.dayNumber}
              {date && (
                <time dateTime={date}>
                  {dayDateFormatter.format(new Date(`${date}T00:00:00Z`))}
                </time>
              )}
              <span>{day.stops.length} stops</span>
            </button>
          );
        })}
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
      {activeSchedule?.stops.some((stop) => isLiveVenue(stop.venue)) && (
        <p className="hero-text">
          {!('destination' in trip) &&
            'Check cross-borough walking estimates against bridge access, waterways and ferry routes. '}
          <LiveVenueAttribution />
        </p>
      )}
      <PlanningAdjustments
        trip={trip}
        availabilityByVenue={availabilityByVenue}
      />
      <section className="timeline">
        {activeSchedule?.stops.map((stop, index) => (
          <div key={stop.id}>
            {renderTravelLeg(activeSchedule.stops[index - 1], stop)}
            <article className="stop-card">
              <div className="time-column">
                <strong>{stop.arrivalTime}</strong>
                <span>{stop.timeBlock}</span>
              </div>
              <div className="stop-content">
                <div className="stop-topline">
                  <div className="stop-labels">
                    {stop.isMealSlot && (
                      <span className="category-label">{mealLabel(stop)}</span>
                    )}
                    {!stop.isMealSlot && (
                      <span className="category-label">
                        {stop.venue.category}
                      </span>
                    )}
                    <span className="cost">
                      {isLiveVenue(stop.venue)
                        ? 'Price unknown'
                        : stop.venue.costTier}
                    </span>
                  </div>
                </div>
                <h2>{stop.venue.name}</h2>
                <p className="stop-address">
                  <MapPin size={15} aria-hidden="true" />
                  <span>{stop.venue.address}</span>
                </p>
                {isLiveVenue(stop.venue) && (
                  <p>
                    {hasReportedHours(stop.venue) ||
                    availabilityByVenue?.[stop.venueId]?.status === 'reported'
                      ? 'Provider-reported hours'
                      : 'Hours unverified'}{' '}
                    · Estimated visit {stop.venue.dwellTimeMinutes} min
                  </p>
                )}
                <div className="stop-actions">
                  <button onClick={() => onSelectStop(stop)}>Details</button>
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
            <h2>Your day is wide open.</h2>
            <p>Add a stop or start a new trip.</p>
            <button
              className="primary-button compact"
              onClick={() => venueCatalogRef.current?.open()}
            >
              Add a stop
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
