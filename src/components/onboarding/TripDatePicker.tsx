import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  tripDateAt,
  tripDateDuration,
  type TripDateRange,
} from '../../lib/storage/tripDates';

interface TripDatePickerProps {
  value: TripDateRange;
  maxDays?: number;
  onChange: (dates: TripDateRange) => void;
}

const weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const monthLabel = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const dayLabel = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'full',
  timeZone: 'UTC',
});
const monthNames = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  timeZone: 'UTC',
});
const months = Array.from({ length: 12 }, (_, index) => ({
  value: String(index + 1).padStart(2, '0'),
  label: monthNames.format(new Date(Date.UTC(2000, index, 1))),
}));

function dateFromISO(value: string) {
  return new Date(`${value}T00:00:00Z`);
}

function localMonth() {
  const today = new Date();
  return `${String(today.getFullYear()).padStart(4, '0')}-${String(today.getMonth() + 1).padStart(2, '0')}`;
}

function adjacentMonth(firstDay: Date, offset: number) {
  const date = new Date(firstDay);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function formatShortDate(isoDate: string) {
  return `${isoDate.slice(5, 7)}/${isoDate.slice(8, 10)}/${isoDate.slice(0, 4)}`;
}

function calendarDates(firstDay: Date) {
  const lastDay = new Date(firstDay);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  const daysBefore = firstDay.getUTCDay();
  const cellCount = Math.ceil((daysBefore + lastDay.getUTCDate()) / 7) * 7;

  return Array.from({ length: cellCount }, (_, index) => {
    const date = new Date(firstDay);
    date.setUTCDate(index - daysBefore + 1);
    return date;
  });
}

export function TripDatePicker({
  value,
  maxDays = 7,
  onChange,
}: TripDatePickerProps) {
  const fieldId = useId();
  const popupId = `${fieldId}-calendar`;
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const focusedDay = useRef<HTMLButtonElement>(null);
  const [openMonth, setOpenMonth] = useState<string>();
  const [jump, setJump] = useState<{ month: string; year: string }>();

  const start = tripDateAt(value.start, 0);
  const end =
    start && value.end && tripDateDuration(start, value.end) ? value.end : '';
  const duration = start && end ? tripDateDuration(start, end) : undefined;
  const hasDates = Boolean(value.start || value.end);
  const selectingEnd = Boolean(start && !end);

  const firstDate = selectingEnd ? start : '0001-01-01';
  const lastDate = selectingEnd
    ? tripDateAt(start, maxDays - 1) || '9999-12-31'
    : '9999-12-31';
  const firstMonth = firstDate.slice(0, 7);
  const lastMonth = lastDate.slice(0, 7);
  const initialMonth = (start || '').slice(0, 7);
  const month = openMonth ?? initialMonth;
  const firstDay = month ? dateFromISO(`${month}-01`) : undefined;
  const focusDate =
    start && start.startsWith(month)
      ? start
      : month === firstMonth
        ? firstDate
        : `${month}-01`;
  const jumpMonth =
    jump && /^\d{1,4}$/.test(jump.year) && Number(jump.year) > 0
      ? `${jump.year.padStart(4, '0')}-${jump.month}`
      : undefined;
  const isJumping = Boolean(jump);

  const hideCalendar = useCallback(() => {
    setOpenMonth(undefined);
    setJump(undefined);
  }, []);

  useEffect(() => {
    if (!openMonth) return;
    if (!isJumping) focusedDay.current?.focus({ preventScroll: true });
    const closeOnOutsidePress = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !container.current?.contains(event.target)
      ) {
        hideCalendar();
      }
    };
    document.addEventListener('pointerdown', closeOnOutsidePress);
    return () =>
      document.removeEventListener('pointerdown', closeOnOutsidePress);
  }, [hideCalendar, isJumping, openMonth]);

  function showMonth(next: string) {
    setJump(undefined);
    setOpenMonth(next);
  }

  function close() {
    hideCalendar();
    trigger.current?.focus({ preventScroll: true });
  }

  const displayValue =
    start && end && duration
      ? `${formatShortDate(start)} – ${formatShortDate(end)} (${duration} day${duration > 1 ? 's' : ''})`
      : start
        ? `${formatShortDate(start)} – Select end date`
        : 'Select dates';

  return (
    <div
      ref={container}
      className="relative min-w-0"
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          hideCalendar();
      }}
      onKeyDown={(event) => {
        if (openMonth && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <label htmlFor={fieldId}>Trip dates (optional)</label>
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          id={fieldId}
          type="button"
          ref={trigger}
          className="trip-date-trigger"
          aria-haspopup="dialog"
          aria-expanded={Boolean(openMonth)}
          aria-controls={firstDay ? popupId : undefined}
          aria-describedby={`${fieldId}-value`}
          onClick={() =>
            openMonth ? close() : showMonth(initialMonth || localMonth())
          }
        >
          <span id={`${fieldId}-value`} className="truncate">
            {displayValue}
          </span>
          <CalendarDays size={16} className="shrink-0" aria-hidden="true" />
        </button>
        {hasDates && (
          <button
            type="button"
            className="ghost-button min-h-11 shrink-0"
            onClick={() => {
              hideCalendar();
              onChange({ start: '', end: '' });
            }}
          >
            <X size={16} aria-hidden="true" />
            Clear dates
          </button>
        )}
      </div>
      {firstDay && (
        <div
          id={popupId}
          role="dialog"
          aria-label="Choose trip dates"
          hidden={!openMonth}
          className="absolute left-0 top-full z-20 mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 shadow-xl sm:w-80"
        >
          <div className="mb-2 flex items-center gap-1 px-1">
            <div className="mr-auto min-w-0 font-semibold" aria-live="polite">
              {selectingEnd ? (
                monthLabel.format(firstDay)
              ) : (
                <button
                  type="button"
                  className="flex items-center gap-1 rounded text-left hover:text-green-800"
                  aria-label={`Change month and year, ${monthLabel.format(firstDay)}`}
                  aria-expanded={isJumping}
                  onClick={() =>
                    setJump(
                      jump
                        ? undefined
                        : {
                            month: month.slice(5, 7),
                            year: month.slice(0, 4),
                          },
                    )
                  }
                >
                  {monthLabel.format(firstDay)}
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label="Previous month"
              className="grid size-9 place-items-center rounded enabled:hover:bg-slate-100 disabled:text-slate-300"
              disabled={month === firstMonth}
              onClick={() => showMonth(adjacentMonth(firstDay, -1))}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Next month"
              className="grid size-9 place-items-center rounded enabled:hover:bg-slate-100 disabled:text-slate-300"
              disabled={month === lastMonth}
              onClick={() => showMonth(adjacentMonth(firstDay, 1))}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
          {selectingEnd && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
              <span>Select end date (up to {maxDays} days)</span>
              <button
                type="button"
                className="font-semibold text-green-800 hover:underline"
                onClick={() => onChange({ start: '', end: '' })}
              >
                Reset
              </button>
            </div>
          )}
          {jump && !selectingEnd && (
            <div className="mb-2 grid grid-cols-[minmax(0,1fr)_4.25rem_auto] gap-1 px-1">
              <select
                aria-label="Month"
                className="min-w-0 rounded border border-slate-300 bg-white p-1"
                value={jump.month}
                onChange={(event) =>
                  setJump({ ...jump, month: event.target.value })
                }
              >
                {months.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <input
                aria-label="Year"
                type="text"
                inputMode="numeric"
                maxLength={4}
                className="trip-calendar-year"
                value={jump.year}
                onChange={(event) =>
                  setJump({ ...jump, year: event.target.value })
                }
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && jumpMonth) {
                    event.preventDefault();
                    showMonth(jumpMonth);
                  }
                }}
              />
              <button
                type="button"
                className="rounded bg-green-800 px-2 font-semibold text-white disabled:opacity-50"
                disabled={!jumpMonth}
                onClick={() => jumpMonth && showMonth(jumpMonth)}
              >
                Go
              </button>
            </div>
          )}
          <div className="grid grid-cols-7 text-center">
            {weekdays.map((day) => (
              <span
                key={day}
                className="py-2 text-xs font-medium text-slate-600"
                aria-hidden="true"
              >
                {day}
              </span>
            ))}
            {calendarDates(firstDay).map((date) => {
              const iso = date.toISOString().split('T')[0];
              const enabled = iso >= firstDate && iso <= lastDate;
              const isSelected = iso === start || iso === end;
              return (
                <button
                  key={iso}
                  type="button"
                  ref={iso === focusDate ? focusedDay : undefined}
                  aria-label={dayLabel.format(date)}
                  aria-pressed={isSelected}
                  disabled={!enabled}
                  className="h-10 rounded text-sm enabled:hover:bg-green-50 aria-pressed:bg-green-800 aria-pressed:font-semibold aria-pressed:text-white aria-pressed:hover:bg-green-900 disabled:text-slate-300 sm:h-8"
                  onClick={() => {
                    if (!selectingEnd) {
                      onChange({ start: iso, end: '' });
                      if (!openMonth) setOpenMonth(iso.slice(0, 7));
                    } else {
                      onChange({ start, end: iso });
                      close();
                    }
                  }}
                >
                  {date.getUTCDate()}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
