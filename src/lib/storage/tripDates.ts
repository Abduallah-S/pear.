import { isTripDuration, type TripDuration } from '../../types/trip';

const millisecondsPerDay = 86_400_000;

export interface TripDateRange {
  start: string;
  end: string;
}

function dateTimestamp(value: string): number {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith('0000')
  ) {
    return NaN;
  }
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().startsWith(`${value}T`)
    ? timestamp
    : NaN;
}

export function tripDateAt(startDate: string, dayOffset: number): string {
  const timestamp = dateTimestamp(startDate) + dayOffset * millisecondsPerDay;
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toISOString().match(/^\d{4}-\d{2}-\d{2}(?=T)/)?.[0] ?? '';
}

export function tripDateDuration(
  startDate: string,
  endDate: string,
): TripDuration | undefined {
  const days =
    (dateTimestamp(endDate) - dateTimestamp(startDate)) / millisecondsPerDay +
    1;
  return isTripDuration(days) ? days : undefined;
}
