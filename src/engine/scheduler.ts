import type {
  Category,
  DaySchedule,
  PacingStyle,
  ScheduledStop,
  TripState,
  Venue,
} from '../types/trip';
import { recalculateDaySchedule } from './recalculate';

const paceStopCounts: Record<PacingStyle, number> = {
  Relaxed: 2,
  Moderate: 3,
  Packed: 4,
};

export function generateTrip(
  venues: Venue[],
  durationDays: 1 | 2 | 3,
  pacing: PacingStyle,
  selectedCategories: Category[],
): TripState {
  const matchingVenues = venues.filter((venue) =>
    selectedCategories.includes(venue.category),
  );
  const stopsPerDay = paceStopCounts[pacing];
  const days: DaySchedule[] = Array.from(
    { length: durationDays },
    (_, dayIndex) => {
      const selected = Array.from({ length: stopsPerDay }, (_, stopIndex) => {
        return matchingVenues[
          (dayIndex * stopsPerDay + stopIndex) % matchingVenues.length
        ];
      });
      const stops: ScheduledStop[] = selected.map((venue, stopIndex) => {
        return {
          id: `${venue.id}-day-${dayIndex + 1}-${stopIndex}`,
          venueId: venue.id,
          venue,
          dayNumber: dayIndex + 1,
          timeBlock:
            stopIndex === 0
              ? 'Morning'
              : stopIndex === 1
                ? 'Afternoon'
                : 'Evening',
          arrivalTime: '',
          departureTime: '',
          transitBufferMinutes: 0,
        };
      });
      return recalculateDaySchedule({
        dayNumber: dayIndex + 1,
        stops,
        totalWalkingMiles: 0,
        totalDwellHours: 0,
      });
    },
  );
  const now = new Date().toISOString();
  return {
    id: `trip-${Date.now()}`,
    city: 'New York City',
    durationDays,
    pacing,
    selectedCategories,
    days,
    createdAt: now,
    lastUpdated: now,
  };
}
