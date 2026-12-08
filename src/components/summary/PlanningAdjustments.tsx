import type { TripState } from '../../types/trip';
import {
  PACE_ACTIVITY_TARGETS,
  PREFERRED_MEAL_WALKING_MILES,
} from '../../engine/planningPolicy';
import { manualGeographyWarnings } from '../../engine/geography';
import type { ManualVenueAvailability } from '../../lib/venueFilters';
import { reportedAvailability } from '../../lib/discovery/reportedHours';

interface PlanningAdjustmentsProps {
  trip: Pick<TripState, 'days' | 'pacing' | 'startDate'>;
  availabilityByVenue?: Record<string, ManualVenueAvailability>;
}

/** Derive disclosures from saved stops so they survive edits and offline reloads. */
export function PlanningAdjustments({
  trip,
  availabilityByVenue,
}: PlanningAdjustmentsProps) {
  const visits = new Map<string, { name: string; days: number[] }>();
  const compromises: { day: number; note: string }[] = [];
  const warnings: { day: number; note: string }[] = [];

  for (const day of trip.days) {
    const activities = day.stops.filter((stop) => !stop.isMealSlot).length;
    const target = PACE_ACTIVITY_TARGETS[trip.pacing];
    if (activities !== target)
      compromises.push({
        day: day.dayNumber,
        note: `${activities} activities (${trip.pacing} normally targets ${target}).`,
      });
    for (const warning of manualGeographyWarnings(day.stops)) {
      compromises.push({ day: day.dayNumber, note: warning });
    }
    for (const stop of day.stops) {
      const visit = visits.get(stop.venueId);
      if (visit) visit.days.push(day.dayNumber);
      else
        visits.set(stop.venueId, {
          name: stop.venue.name,
          days: [day.dayNumber],
        });
      const distance = stop.travelFromPrevious?.distanceMiles ?? 0;
      if (stop.isMealSlot && distance > PREFERRED_MEAL_WALKING_MILES) {
        compromises.push({
          day: day.dayNumber,
          note: `${stop.venue.name} is ${distance.toFixed(1)} mi from the previous stop. The preferred meal walk is ${PREFERRED_MEAL_WALKING_MILES} mi.`,
        });
      }
      const availability =
        reportedAvailability(stop.venue, trip.startDate, day.dayNumber) ??
        availabilityByVenue?.[stop.venueId];
      if (
        availability?.status === 'closed' ||
        availability?.status === 'provisional'
      ) {
        warnings.push({
          day: day.dayNumber,
          note: `${stop.venue.name}. ${availability.label}. ${availability.message}`,
        });
      }
    }
  }

  const repeats = [...visits.values()].filter(({ days }) => days.length > 1);
  const groups = [
    { title: 'Availability warnings', notes: warnings },
    { title: 'Schedule adjustments', notes: compromises },
  ].filter(({ notes }) => notes.length);
  if (!groups.length && !repeats.length) return null;

  return (
    <aside className="planning-adjustments" aria-label="Planning adjustments">
      {groups.map(({ title, notes }) => (
        <details
          className={
            title === 'Availability warnings'
              ? 'availability-warnings'
              : undefined
          }
          key={title}
        >
          <summary>
            {title} <span>({notes.length})</span>
          </summary>
          <ul>
            {notes.map(({ day, note }, index) => (
              <li key={`${day}-${index}`}>
                <strong>Day {day}</strong> {note}
              </li>
            ))}
          </ul>
        </details>
      ))}
      {repeats.length > 0 && (
        <details>
          <summary>
            Repeated venues <span>({repeats.length})</span>
          </summary>
          <ul>
            {repeats.map(({ name, days }) => (
              <li key={name}>
                {name} · days {days.join(', ')}
              </li>
            ))}
          </ul>
        </details>
      )}
    </aside>
  );
}
