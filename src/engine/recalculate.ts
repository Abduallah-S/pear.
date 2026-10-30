import type { DaySchedule, ScheduledStop } from '../types/trip';
import { estimateWalkingTravel } from './travelTime';

const DEFAULT_START_MINUTES = 9 * 60;

export function formatTime(totalMinutes: number) {
  const normalizedMinutes = Math.max(0, totalMinutes);
  const hour = Math.floor(normalizedMinutes / 60) % 24;
  const minutes = normalizedMinutes % 60;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 || 12;
  return `${displayHour}:${minutes.toString().padStart(2, '0')} ${suffix}`;
}

export function recalculateStops(
  stops: ScheduledStop[],
  startMinutes = DEFAULT_START_MINUTES,
) {
  let nextArrivalMinutes = startMinutes;

  return stops.map((stop, index) => {
    const previousStop = stops[index - 1];
    const travelFromPrevious = previousStop
      ? estimateWalkingTravel(previousStop.venue, stop.venue)
      : undefined;
    const arrivalMinutes = previousStop
      ? nextArrivalMinutes + (travelFromPrevious?.durationMinutes ?? 0)
      : nextArrivalMinutes;
    const departureMinutes = arrivalMinutes + stop.venue.dwellTimeMinutes;

    nextArrivalMinutes = departureMinutes;

    return {
      ...stop,
      arrivalTime: formatTime(arrivalMinutes),
      departureTime: formatTime(departureMinutes),
      transitBufferMinutes: travelFromPrevious?.durationMinutes ?? 0,
      travelFromPrevious,
    };
  });
}

export function recalculateDaySchedule(
  day: DaySchedule,
  startMinutes = DEFAULT_START_MINUTES,
): DaySchedule {
  const stops = recalculateStops(day.stops, startMinutes);

  return {
    ...day,
    stops,
    totalWalkingMiles: Number(
      stops
        .reduce(
          (total, stop) =>
            total + (stop.travelFromPrevious?.distanceMiles ?? 0),
          0,
        )
        .toFixed(1),
    ),
    totalDwellHours: Number(
      (
        stops.reduce((total, stop) => total + stop.venue.dwellTimeMinutes, 0) /
        60
      ).toFixed(1),
    ),
  };
}
