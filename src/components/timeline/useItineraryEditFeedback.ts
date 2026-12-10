import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { DaySchedule } from '../../types/trip';

export function useItineraryEditFeedback({
  day,
  rows,
  statistics,
  statusRef,
  movedStopRef,
}: {
  day: DaySchedule | undefined;
  rows: RefObject<Map<string, HTMLDivElement>>;
  statistics: RefObject<HTMLParagraphElement | null>;
  statusRef: RefObject<HTMLSpanElement | null>;
  movedStopRef: RefObject<string | undefined>;
}) {
  const previousDay = useRef<DaySchedule>(undefined);

  useLayoutEffect(() => {
    const previous = previousDay.current;
    previousDay.current = day;
    const movedId = movedStopRef.current;
    movedStopRef.current = undefined;
    if (!day || !previous || previous.dayNumber !== day.dayNumber) {
      if (statusRef.current) statusRef.current.textContent = '';
      return;
    }

    const animations: Animation[] = [];
    const reduce = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    const duration = Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue(
        '--pear-motion-reveal',
      ),
    );

    function emphasize(element: Element | null | undefined) {
      if (element && !reduce) {
        animations.push(
          element.animate(
            [{ backgroundColor: 'var(--pear-sage)' }, { backgroundColor: '' }],
            { duration, easing: 'ease-out' },
          ),
        );
      }
    }

    const before = new Map(previous.stops.map((stop) => [stop.id, stop]));
    const after = new Set(day.stops.map(({ id }) => id));
    const removed = previous.stops.find(({ id }) => !after.has(id));
    let message = removed ? `${removed.venue.name} removed.` : '';
    let arrivalsChanged = false;

    for (const [index, stop] of day.stops.entries()) {
      const earlier = before.get(stop.id);
      const row = rows.current.get(stop.id);
      if (stop.id === movedId) {
        message = `${stop.venue.name} moved to stop ${index + 1}.`;
        row
          ?.querySelector('.stop-card')
          ?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      } else if (!earlier) {
        message = `${stop.venue.name} added at stop ${index + 1}.`;
      } else if (earlier.venue.id !== stop.venue.id) {
        message = `Stop ${index + 1} changed to ${stop.venue.name}.`;
      }
      if (!earlier || earlier.venue.id !== stop.venue.id || stop.id === movedId)
        emphasize(row?.querySelector('.stop-card'));

      if (earlier && earlier.arrivalTime !== stop.arrivalTime) {
        arrivalsChanged = true;
        emphasize(row?.querySelector('.stop-clock'));
      }
    }

    if (
      previous.stops.length !== day.stops.length ||
      previous.totalDwellHours !== day.totalDwellHours ||
      previous.totalWalkingMiles !== day.totalWalkingMiles
    )
      emphasize(statistics.current);

    if (arrivalsChanged)
      message = [message, 'Arrival times updated.'].filter(Boolean).join(' ');
    if (statusRef.current) statusRef.current.textContent = message;

    return () => animations.forEach((animation) => animation.cancel());
  }, [day, movedStopRef, rows, statistics, statusRef]);
}
