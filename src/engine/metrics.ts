import type { ScheduledStop } from '../types/trip';

/** Estimated walking miles; dwell includes meals. Round only the daily totals. */
export function calculateDayMetrics(stops: ScheduledStop[]) {
  const travelMinutes = stops.reduce(
    (sum, stop) => sum + (stop.travelFromPrevious?.durationMinutes ?? 0),
    0,
  );
  const transitionMinutes = stops.reduce(
    (sum, stop) => sum + stop.transitBufferMinutes,
    0,
  );
  return {
    totalWalkingMiles: Number(
      stops
        .reduce(
          (sum, stop) => sum + (stop.travelFromPrevious?.distanceMiles ?? 0),
          0,
        )
        .toFixed(1),
    ),
    totalDwellHours: Number(
      (
        stops.reduce((sum, stop) => sum + stop.venue.dwellTimeMinutes, 0) / 60
      ).toFixed(1),
    ),
    travelMinutes,
    bufferMinutes: transitionMinutes - travelMinutes,
    transitionMinutes,
  };
}
