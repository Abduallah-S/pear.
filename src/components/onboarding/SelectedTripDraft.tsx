import { useEffect, useRef, useState } from 'react';
import type {
  PlannedPlace,
  SelectedItinerary,
} from '../../lib/discovery/selectedItinerary';
import type { LocationSuggestion } from '../../lib/discovery/types';
import type { SelectedPlace } from '../../lib/storage/selectedPlaces';
import {
  isTripDuration,
  TRIP_DURATIONS,
  type TripState,
} from '../../types/trip';

interface SelectedTripDraftProps {
  selections: readonly SelectedPlace[];
  replacing?: string;
  build: (
    destination: LocationSuggestion,
    stops: readonly PlannedPlace[],
    days: TripState['durationDays'],
  ) => Promise<SelectedItinerary>;
  save: (trip: SelectedItinerary) => Promise<void>;
  close: () => void;
}

export function SelectedTripDraft({
  selections,
  replacing,
  build,
  save,
  close,
}: SelectedTripDraftProps) {
  const [rows, setRows] = useState<PlannedPlace[]>(() =>
    selections.map((item) => ({ ...item, day: 1, meal: '' })),
  );
  const [duration, setDuration] = useState<TripState['durationDays']>(1);
  const [destinationId, setDestinationId] = useState(
    selections[0]?.destination.id,
  );
  const [proposal, setProposal] = useState<SelectedItinerary>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const destinations = [
    ...new Map(
      selections.map(({ destination }) => [destination.id, destination]),
    ).values(),
  ];
  const destination = destinations.find(({ id }) => id === destinationId);
  const group = rows.filter((row) => row.destination.id === destinationId);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function update(index: number, fields: Partial<PlannedPlace>) {
    setRows((current) =>
      current.map((row, at) => (at === index ? { ...row, ...fields } : row)),
    );
  }

  function move(index: number, other: number) {
    setRows((current) => {
      const next = [...current];
      [next[index], next[other]] = [next[other], next[index]];
      return next;
    });
  }

  async function submit() {
    if (!destination || busy) return;
    setBusy(true);
    setError('');
    try {
      const candidate = proposal ?? (await build(destination, group, duration));
      if (replacing && !proposal) setProposal(candidate);
      else await save(candidate);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Pear could not create this itinerary.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="selected-trip-title"
      className="mx-auto my-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 backdrop:bg-black/40"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <h2 id="selected-trip-title" className="text-xl font-bold">
        Plan selected places
      </h2>
      {proposal ? (
        <p className="my-4">
          Replace your itinerary for {replacing} with {proposal.city}? Your
          saved place selections will still be available.
        </p>
      ) : (
        <fieldset disabled={busy} className="my-4 grid gap-3">
          <label className="grid gap-1">
            Destination
            <select
              className="rounded border p-2"
              value={destinationId}
              onChange={(event) => setDestinationId(event.target.value)}
            >
              {destinations.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            Trip duration
            <select
              className="rounded border p-2"
              value={duration}
              onChange={(event) => {
                const days = Number(event.target.value);
                if (isTripDuration(days)) {
                  setDuration(days);
                  setRows((current) =>
                    current.map((row) =>
                      row.day > days ? { ...row, day: days } : row,
                    ),
                  );
                }
              }}
            >
              {TRIP_DURATIONS.map((days) => (
                <option key={days} value={days}>
                  {days} {days === 1 ? 'day' : 'days'}
                </option>
              ))}
            </select>
          </label>
          {Array.from({ length: duration }, (_, day) => day + 1).map((day) => {
            const dayRows = group.filter((row) => row.day === day);
            return (
              <section key={day} aria-label={`Draft day ${day}`}>
                <h3 className="mb-2 font-semibold">Day {day}</h3>
                {dayRows.map((row, position) => {
                  const index = rows.indexOf(row);
                  return (
                    <div
                      key={row.place.id}
                      className="mb-2 grid gap-2 rounded border border-slate-200 p-3"
                    >
                      <strong>{row.place.name}</strong>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Day for ${row.place.name}`}
                          className="rounded border p-2"
                          value={row.day}
                          onChange={(event) =>
                            update(index, { day: Number(event.target.value) })
                          }
                        >
                          {Array.from({ length: duration }, (_, offset) => (
                            <option key={offset} value={offset + 1}>
                              Day {offset + 1}
                            </option>
                          ))}
                        </select>
                        {row.place.categories.includes('Food') && (
                          <select
                            aria-label={`Meal for ${row.place.name}`}
                            className="rounded border p-2"
                            value={row.meal}
                            onChange={(event) => {
                              const meal = event.target.value;
                              if (
                                meal === '' ||
                                meal === 'lunch' ||
                                meal === 'dinner'
                              )
                                update(index, { meal });
                            }}
                          >
                            <option value="">Activity</option>
                            <option value="lunch">Protected lunch</option>
                            <option value="dinner">Protected dinner</option>
                          </select>
                        )}
                        <button
                          type="button"
                          className="ghost-button"
                          disabled={!position}
                          aria-label={`Move ${row.place.name} up`}
                          onClick={() =>
                            move(index, rows.indexOf(dayRows[position - 1]))
                          }
                        >
                          Up
                        </button>
                        <button
                          type="button"
                          className="ghost-button"
                          disabled={position === dayRows.length - 1}
                          aria-label={`Move ${row.place.name} down`}
                          onClick={() =>
                            move(index, rows.indexOf(dayRows[position + 1]))
                          }
                        >
                          Down
                        </button>
                        <button
                          type="button"
                          className="ghost-button"
                          aria-label={`Remove ${row.place.name} from draft`}
                          onClick={() =>
                            setRows((current) =>
                              current.filter((item) => item !== row),
                            )
                          }
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </fieldset>
      )}
      {error && (
        <p role="alert" className="my-3 text-red-800">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className="primary-button compact"
          disabled={busy || !group.length}
          onClick={() => void submit()}
        >
          {busy
            ? 'Working…'
            : proposal
              ? 'Replace itinerary'
              : 'Create itinerary'}
        </button>
        <button
          type="button"
          className="ghost-button"
          disabled={busy}
          onClick={
            proposal
              ? () => {
                  setProposal(undefined);
                  setError('');
                }
              : close
          }
        >
          {proposal ? 'Back to draft' : 'Cancel'}
        </button>
      </div>
    </dialog>
  );
}
