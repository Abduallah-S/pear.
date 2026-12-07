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
  const notes = trip.days.flatMap((day) => {
    const activities = day.stops.filter((stop) => !stop.isMealSlot).length;
    const target = PACE_ACTIVITY_TARGETS[trip.pacing];
    const details: string[] = [];
    if (activities !== target)
      details.push(
        `${activities} activities (${trip.pacing} normally targets ${target}).`,
      );
    const longerMeals = day.stops.filter(
      (stop) =>
        stop.isMealSlot &&
        (stop.travelFromPrevious?.distanceMiles ?? 0) >
          PREFERRED_MEAL_WALKING_MILES,
    );
    if (longerMeals.length)
      details.push(
        `Meal walks over the preferred 0.5 mi: ${longerMeals.map((stop) => `${stop.venue.name} ${stop.travelFromPrevious!.distanceMiles.toFixed(1)} mi`).join('; ')}.`,
      );
    details.push(...manualGeographyWarnings(day.stops));
    for (const stop of day.stops) {
      const availability =
        reportedAvailability(stop.venue, trip.startDate, day.dayNumber) ??
        availabilityByVenue?.[stop.venueId];
      if (availability && availability.status !== 'published')
        details.push(
          `${stop.venue.name}: ${availability.label}. ${availability.message}`,
        );
    }
    return details.length
      ? [{ dayNumber: day.dayNumber, text: details.join(' ') }]
      : [];
  });
  if (!notes.length) return null;
  return (
    <aside
      className="mx-auto max-w-5xl rounded-xl border border-amber-300 bg-amber-50 p-4 text-slate-900"
      aria-label="Planning adjustments"
      role="status"
    >
      <h2 className="font-semibold">Planning adjustments</h2>
      <ul className="mt-2 list-disc space-y-2 pl-5">
        {notes.map((note) => (
          <li key={note.dayNumber}>
            <strong>Day {note.dayNumber}:</strong> {note.text}
          </li>
        ))}
      </ul>
    </aside>
  );
}
