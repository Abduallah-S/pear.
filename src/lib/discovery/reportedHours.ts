import { commonWeeklyHours } from '../../data/nycVenues';
import type { OpeningInterval } from '../../engine/scheduleConstraints';

const days = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function parseMinutes(time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours <= 24 && minutes < 60 && (hours !== 24 || minutes === 0)
    ? hours * 60 + minutes
    : NaN;
}

export function commonReportedHours(text: string): OpeningInterval[] {
  if (text.length > 256) return [];
  if (text.trim() === '24/7') return [[0, 1440]];
  const weekly: OpeningInterval[][] = days.map(() => []);
  const assigned = new Set<number>();
  for (const rule of text.trim().split(/\s*;\s*/)) {
    const match =
      /^(?:(?<weekdays>(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:(?:-|,)(?:Mo|Tu|We|Th|Fr|Sa|Su))*)\s+)?(?<hours>off|\d{2}:\d{2}-\d{2}:\d{2}(?:\s*,\s*\d{2}:\d{2}-\d{2}:\d{2})*)$/.exec(
        rule,
      );
    if (!match?.groups) return [];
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
      return [];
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
        return [];
      const close = end === 0 ? 1440 : end;
      for (const day of indices) {
        weekly[day].push([open, close < open ? 1440 : close]);
        if (close < open) weekly[(day + 1) % 7].push([0, close]);
      }
    }
  }
  // A single whole-hour planning window can be saved in the existing Venue fields.
  return commonWeeklyHours(weekly)
    .map(([open, close]): OpeningInterval => [
      Math.ceil(open / 60) * 60,
      Math.floor(close / 60) * 60,
    ])
    .filter(([open, close]) => open < close)
    .sort(([first], [second]) => first - second);
}
