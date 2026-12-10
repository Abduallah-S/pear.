import { List, Map as MapIcon } from 'lucide-react';
import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import type { DaySchedule, ScheduledStop } from '../../types/trip';
import {
  transportChoiceFor,
  type TransportChoice,
} from '../../engine/recalculate';
import { TransitDivider } from './TransitDivider';
import { StopCard } from './StopCard';
import {
  AddStopSlideout,
  type AddStopSlideoutHandle,
} from '../venues/AddStopSlideout';
import { isLiveVenue } from '../../lib/discovery/liveVenue';
import { tripDateAt } from '../../lib/storage/tripDates';
import { LiveVenueAttribution } from '../venues/discovery/LiveVenueAttribution';
import { PlanningAdjustments } from '../summary/PlanningAdjustments';
import type { LocalItinerary } from '../../lib/discovery/selectedItinerary';
import type { ManualVenueAvailability } from '../../lib/venueFilters';
import { abbreviateUnitedStates } from './formatStopAddress';
import ItineraryMap from './ItineraryMap';
import { useItineraryEditFeedback } from './useItineraryEditFeedback';
import './TimelinePlanner.css';

const noStops: readonly ScheduledStop[] = [];

interface TimelinePlannerProps {
  trip: LocalItinerary;
  revealed?: boolean;
  activeDay: number;
  activeSchedule: DaySchedule | undefined;
  onDayChange: (day: number) => void;
  onSelectStop: (stop: ScheduledStop) => void;
  onMoveStop: (index: number, direction: -1 | 1) => boolean | void;
  moveUnavailable?: (index: number, direction: -1 | 1) => string | undefined;
  onRemoveStop: (index: number) => void;
  onSwapStop: (index: number) => void;
  onChangeTransport: (
    from: ScheduledStop,
    to: ScheduledStop,
    choice: TransportChoice,
  ) => string | undefined;
  nearbyDiscovery: ReactNode;
  addStopSlideoutRef: RefObject<AddStopSlideoutHandle | null>;
  tripActions?: ReactNode;
  offline?: boolean;
  availabilityByVenue?: Record<string, ManualVenueAvailability>;
}

const dayDateFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const tripDateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

function tripCalendarLabel(trip: LocalItinerary) {
  const duration = `${trip.durationDays} ${trip.durationDays === 1 ? 'day' : 'days'}`;
  if (!trip.startDate) return duration;
  const end = tripDateAt(trip.startDate, trip.durationDays - 1);
  if (!end) return duration;
  const date = (iso: string) => new Date(`${iso}T00:00:00Z`);
  return tripDateFormatter.formatRange(date(trip.startDate), date(end));
}

export function TimelinePlanner({
  trip,
  revealed = false,
  activeDay,
  activeSchedule,
  onDayChange,
  onSelectStop,
  onMoveStop,
  moveUnavailable,
  onRemoveStop,
  onSwapStop,
  onChangeTransport,
  nearbyDiscovery,
  addStopSlideoutRef,
  tripActions,
  offline = false,
  availabilityByVenue,
}: TimelinePlannerProps) {
  const [mapStopId, setMapStopId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'list' | 'map'>('list');
  const stopRows = useRef(new Map<string, HTMLDivElement>());
  const heading = useRef<HTMLHeadingElement>(null);
  const statistics = useRef<HTMLParagraphElement>(null);
  const editStatus = useRef<HTMLSpanElement>(null);
  const movedStop = useRef<string>(undefined);
  const readyDescriptionId = useId();
  useItineraryEditFeedback({
    day: activeSchedule,
    rows: stopRows,
    statistics,
    statusRef: editStatus,
    movedStopRef: movedStop,
  });
  useLayoutEffect(() => {
    if (revealed) heading.current?.focus({ preventScroll: true });
  }, [revealed]);
  const stops = activeSchedule?.stops ?? noStops;
  const selectedId = stops.some(({ id }) => id === mapStopId)
    ? mapStopId
    : null;

  const selectFromMap = useCallback((id: string) => {
    setMapStopId(id);
    setMobileView('list');
    requestAnimationFrame(() => {
      const row = stopRows.current.get(id);
      row?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      row
        ?.querySelector<HTMLButtonElement>('.stop-select')
        ?.focus({ preventScroll: true });
    });
  }, []);

  function mealLabel(stop: ScheduledStop) {
    if ('destination' in trip)
      return stop.id.endsWith('-lunch') ? 'Lunch' : 'Dinner';
    if (stop.timeBlock === 'Morning') return 'Breakfast';
    return stop.timeBlock === 'Afternoon' ? 'Lunch' : 'Dinner';
  }

  function renderTravelLeg(from: ScheduledStop | undefined, to: ScheduledStop) {
    if (!from) return null;
    return (
      <TransitDivider
        from={from}
        to={to}
        estimate={to.travelFromPrevious}
        choice={transportChoiceFor(
          trip.transportation,
          from.venue,
          to.venue,
          to.dayNumber,
        )}
        onApply={(nextChoice) => onChangeTransport(from, to, nextChoice)}
      />
    );
  }

  return (
    <main className="planner" data-revealed={revealed || undefined}>
      <section className="planner-heading">
        <div className="planner-title">
          <h1
            className="editorial-heading"
            ref={heading}
            tabIndex={revealed ? -1 : undefined}
            aria-describedby={revealed ? readyDescriptionId : undefined}
          >
            {abbreviateUnitedStates(trip.city)}
          </h1>
          {revealed && (
            <span id={readyDescriptionId} className="sr-only">
              Itinerary ready. Day {activeDay} has {stops.length}{' '}
              {stops.length === 1 ? 'stop' : 'stops'}.
            </span>
          )}
          <p className="trip-meta">
            <span>{tripCalendarLabel(trip)}</span>
            <span>{trip.pacing} pace</span>
          </p>
        </div>
        {tripActions}
      </section>
      <nav className="day-tabs" aria-label="Itinerary days">
        {trip.days.map((day) => {
          const date =
            trip.startDate && tripDateAt(trip.startDate, day.dayNumber - 1);
          return (
            <button
              key={day.dayNumber}
              type="button"
              className={
                activeDay === day.dayNumber ? 'day-tab active' : 'day-tab'
              }
              aria-pressed={activeDay === day.dayNumber}
              onClick={() => {
                setMapStopId(null);
                onDayChange(day.dayNumber);
              }}
            >
              <strong>Day {day.dayNumber}</strong>
              {date && (
                <time dateTime={date}>
                  {dayDateFormatter.format(new Date(`${date}T00:00:00Z`))}
                </time>
              )}
              <span>
                {day.stops.length} {day.stops.length === 1 ? 'stop' : 'stops'}
              </span>
            </button>
          );
        })}
      </nav>
      <PlanningAdjustments
        trip={trip}
        availabilityByVenue={availabilityByVenue}
      />
      <span className="sr-only" role="status" ref={editStatus} />
      <div className="timeline-toolbar">
        <div className="timeline-day-summary">
          <h2>Day {activeDay}</h2>
          {activeSchedule && (
            <p ref={statistics}>
              {stops.length} {stops.length === 1 ? 'stop' : 'stops'} ·{' '}
              {activeSchedule.totalDwellHours} hrs of visits ·{' '}
              {activeSchedule.totalWalkingMiles} mi estimated walking
            </p>
          )}
        </div>
        <AddStopSlideout dayNumber={activeDay} ref={addStopSlideoutRef}>
          {nearbyDiscovery}
        </AddStopSlideout>
      </div>
      <div
        className="workspace-view-toggle"
        role="group"
        aria-label="Itinerary view"
      >
        <button
          type="button"
          aria-pressed={mobileView === 'list'}
          onClick={() => setMobileView('list')}
        >
          <List size={17} aria-hidden="true" /> List
        </button>
        <button
          type="button"
          aria-pressed={mobileView === 'map'}
          onClick={() => setMobileView('map')}
        >
          <MapIcon size={17} aria-hidden="true" /> Map
        </button>
      </div>
      <div className="planner-workspace" data-mobile-view={mobileView}>
        <section className="timeline" aria-label={`Stops for day ${activeDay}`}>
          {stops.some((stop) => isLiveVenue(stop.venue)) &&
            !('destination' in trip) && (
              <p className="hero-text">
                Check cross-borough walking estimates against bridge access,
                waterways and ferry routes.
              </p>
            )}
          {stops.map((stop, index) => (
            <div
              key={stop.id}
              ref={(element) => {
                if (element) stopRows.current.set(stop.id, element);
                else stopRows.current.delete(stop.id);
              }}
            >
              {renderTravelLeg(stops[index - 1], stop)}
              <StopCard
                stop={stop}
                number={index + 1}
                mealLabel={stop.isMealSlot ? mealLabel(stop) : undefined}
                selected={selectedId === stop.id}
                moveUpReason={moveUnavailable?.(index, -1)}
                moveDownReason={moveUnavailable?.(index, 1)}
                onFocus={() => setMapStopId(stop.id)}
                onDetails={() => onSelectStop(stop)}
                onSwap={() => onSwapStop(index)}
                onMove={(direction) => {
                  if (onMoveStop(index, direction) !== false)
                    movedStop.current = stop.id;
                }}
                onRemove={() => onRemoveStop(index)}
              />
            </div>
          ))}
          {stops.length === 0 && (
            <div className="empty-state">
              <h2>Your day is wide open.</h2>
              <p>Add a stop to start planning this day.</p>
            </div>
          )}
          {stops.some((stop) => isLiveVenue(stop.venue)) && (
            <footer className="timeline-attribution">
              <LiveVenueAttribution />
            </footer>
          )}
        </section>
        <div className="itinerary-map-panel">
          <ItineraryMap
            destination={'destination' in trip ? trip.destination : undefined}
            stops={stops}
            tripId={trip.id}
            transportation={trip.transportation}
            day={activeDay}
            selectedId={selectedId}
            onSelect={selectFromMap}
            offline={offline}
            mobileMapVisible={mobileView === 'map'}
          />
        </div>
      </div>
    </main>
  );
}
