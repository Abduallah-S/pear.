import { commonWeeklyHours } from '../../data/nycVenues';
import type { Venue } from '../../types/trip';
import type { ManualVenueAvailability } from '../venueFilters';
import { tripDateAt } from '../storage/tripDates';
import type { OpeningInterval } from '../../engine/scheduleConstraints';

const days = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function parseMinutes(time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours <= 24 && minutes < 60 && (hours !== 24 || minutes === 0)
    ? hours * 60 + minutes
    : NaN;
}

function parseReportedWeek(text: string): OpeningInterval[][] | undefined {
  if (text.length > 256) return undefined;
  if (text.trim() === '24/7') return days.map(() => [[0, 1440]]);
  const weekly: OpeningInterval[][] = days.map(() => []);
  const assigned = new Set<number>();
  for (const rule of text.trim().split(/\s*;\s*/)) {
    const match =
      /^(?:(?<weekdays>(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:(?:-|,)(?:Mo|Tu|We|Th|Fr|Sa|Su))*)\s+)?(?<hours>off|\d{2}:\d{2}-\d{2}:\d{2}(?:\s*,\s*\d{2}:\d{2}-\d{2}:\d{2})*)$/.exec(
        rule,
      );
    if (!match?.groups) return undefined;
    const { weekdays, hours } = match.groups;
    const indices = (weekdays ?? 'Mo-Su').split(',').flatMap((range) => {
      const [from, to = from] = range.split('-');
      const start = days.indexOf(from);
      const end = days.indexOf(to);
      return Array.from(
        { length: ((end - start + 7) % 7) + 1 },
        (_, index) => (start + index) % 7,
      );
    });
    if (
      indices.some((day) => assigned.has(day)) ||
      new Set(indices).size !== indices.length
    )
      return undefined;
    for (const day of indices) assigned.add(day);
    if (hours === 'off') continue;
    for (const period of hours.split(/\s*,\s*/)) {
      const [open, end] = period.split('-').map(parseMinutes);
      if (
        !Number.isFinite(open) ||
        !Number.isFinite(end) ||
        open === end ||
        open === 1440
      )
        return undefined;
      const close = end === 0 ? 1440 : end;
      for (const day of indices) {
        weekly[day].push([open, close < open ? 1440 : close]);
        if (close < open) weekly[(day + 1) % 7].push([0, close]);
      }
    }
  }
  return weekly.map((intervals) => {
    const merged: OpeningInterval[] = [];
    for (const [open, close] of intervals.sort(([a], [b]) => a - b)) {
      const previous = merged.at(-1);
      if (previous && open <= previous[1])
        previous[1] = Math.max(previous[1], close);
      else merged.push([open, close]);
    }
    return merged;
  });
}

export function commonReportedHours(text: string): OpeningInterval[] {
  const weekly = parseReportedWeek(text);
  if (!weekly) return [];
  return commonWeeklyHours(weekly)
    .map(([open, close]): OpeningInterval => [
      Math.ceil(open / 60) * 60,
      Math.floor(close / 60) * 60,
    ])
    .filter(([open, close]) => open < close)
    .sort(([first], [second]) => first - second);
}

export interface VenueWithReportedHours extends Venue {
  reportedOpeningHours: string;
  reportedHoursExpireAt: number;
}

export function withReportedOpeningHours(
  venue: Venue,
  hours: string | null,
  expiresAt = Date.now() + 15 * 60_000,
): VenueWithReportedHours | undefined {
  if (!hours || !parseReportedWeek(hours)) return;
  return {
    ...venue,
    reportedOpeningHours: hours,
    reportedHoursExpireAt: expiresAt,
    description:
      'Opening hours are provider-reported. Admission prices and ticket requirements have not been verified.',
  };
}

export function freshReportedHours(venue: Venue) {
  if (
    'reportedOpeningHours' in venue &&
    typeof venue.reportedOpeningHours === 'string' &&
    'reportedHoursExpireAt' in venue &&
    typeof venue.reportedHoursExpireAt === 'number' &&
    venue.reportedHoursExpireAt > Date.now()
  )
    return {
      hours: venue.reportedOpeningHours,
      expiresAt: venue.reportedHoursExpireAt,
    };
}

export function reportedIntervals(
  text: string,
  startDate?: string,
  dayNumber = 1,
): OpeningInterval[] {
  if (!startDate) return commonReportedHours(text);
  const day = tripDateAt(startDate, dayNumber - 1);
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return parseReportedWeek(text)?.[weekday] ?? [];
}

export function reportedAvailability(
  venue: Venue,
  startDate?: string,
  dayNumber = 1,
): ManualVenueAvailability | undefined {
  if (
    !('reportedOpeningHours' in venue) ||
    typeof venue.reportedOpeningHours !== 'string'
  )
    return;
  const intervals = reportedIntervals(
    venue.reportedOpeningHours,
    startDate,
    dayNumber,
  );
  return intervals.length
    ? {
        status: 'reported',
        label: 'Provider-reported hours',
        message: startDate
          ? 'Hours apply to this itinerary day. Confirm any exceptions before visiting.'
          : 'This window is common to all seven days in the provider data.',
        intervals,
      }
    : {
        status: 'closed',
        label: 'No reported availability',
        message: startDate
          ? 'The provider reports no opening window for this itinerary day.'
          : 'The provider reports no common opening window across the week.',
        intervals,
      };
}
