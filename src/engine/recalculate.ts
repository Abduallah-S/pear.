import type { DaySchedule, ScheduledStop } from '../types/trip';
import { calculateDayMetrics } from './metrics';
import {
  scheduleOrderedStops,
  SchedulingError,
  type ScheduleOptions,
} from './scheduleConstraints';
export { formatTime } from './scheduleConstraints';

export function recalculateStops(
  stops: ScheduledStop[],
  startMinutes?: number,
  options: ScheduleOptions = {},
): ScheduledStop[] {
  const context = {
    ...options,
    startMinutes: startMinutes ?? options.startMinutes ?? 540,
  };
  const meals = stops.filter((stop) => stop.isMealSlot);
  if (!meals.length) return scheduleOrderedStops(stops, context);
  if (meals.length !== 2)
    throw new SchedulingError('Both meal anchors are required.');
  const lunch = meals.find((stop) => stop.id.endsWith('-lunch')) ?? meals[0];
  const dinner = meals.find((stop) => stop.id.endsWith('-dinner')) ?? meals[1];
  const activities = stops.filter((stop) => !stop.isMealSlot);
  // Keep meals chronological and retain the requested primary activity order.
  for (let lunchIndex = activities.length; lunchIndex >= 0; lunchIndex--) {
    for (
      let dinnerIndex = activities.length;
      dinnerIndex >= lunchIndex;
      dinnerIndex--
    ) {
      const ordered = [
        ...activities.slice(0, lunchIndex),
        lunch,
        ...activities.slice(lunchIndex, dinnerIndex),
        dinner,
        ...activities.slice(dinnerIndex),
      ];
      try {
        return scheduleOrderedStops(ordered, context);
      } catch (error) {
        if (!(error instanceof SchedulingError)) throw error;
      }
    }
  }
  throw new SchedulingError(
    'This edit cannot fit around meals and opening hours.',
  );
}
export function recalculateDaySchedule(
  day: DaySchedule,
  startMinutes?: number,
  options: ScheduleOptions = {},
): DaySchedule {
  const stops = recalculateStops(
    day.stops.map((stop) => ({ ...stop, dayNumber: day.dayNumber })),
    startMinutes,
    options,
  );
  const metrics = calculateDayMetrics(stops);
  return {
    ...day,
    stops,
    totalWalkingMiles: metrics.totalWalkingMiles,
    totalDwellHours: metrics.totalDwellHours,
  };
}
