import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import type { Category, Venue } from '../../types/trip';
import { filterVenuesByCategory } from '../../lib/venueFilters';

interface VenueCatalogProps {
  venues: Venue[];
  visitedIds: string[];
  dayNumber: number;
  onAdd: (venue: Venue) => void;
}

export interface VenueCatalogHandle {
  open: () => void;
}

export const VenueCatalog = forwardRef<VenueCatalogHandle, VenueCatalogProps>(
  function VenueCatalog({ venues, visitedIds, dayNumber, onAdd }, ref) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [category, setCategory] = useState<Category | ''>('');
  const [message, setMessage] = useState('');
  const available = venues.filter((venue) => !visitedIds.includes(venue.id));
  const filtered = filterVenuesByCategory(
    available,
    category ? [category] : [],
  );

  useImperativeHandle(ref, () => ({
    open: () => {
      setMessage('');
      dialog.current?.showModal();
    },
  }));

  return (
    <div className="venue-catalog-trigger">
      <button
        className="primary-button compact"
        onClick={() => {
          setMessage('');
          dialog.current?.showModal();
        }}
      >
        Add a stop
      </button>
      <dialog
        ref={dialog}
        className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-dvh w-full max-w-md overflow-y-auto border-0 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-black/40"
        aria-labelledby="catalog-title"
        onCancel={() => dialog.current?.close()}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            dialog.current?.close();
          }
        }}
      >
        <div className="flex items-center justify-between gap-4">
          <h2 id="catalog-title" className="text-xl font-bold">
            Add to Day {dayNumber}
          </h2>
          <button
            className="ghost-button"
            onClick={() => dialog.current?.close()}
          >
            Close
          </button>
        </div>
        <p className="my-4">
          Explore venues not already in your trip. New stops are added at the
          end of this day.
        </p>
        <label className="block" htmlFor="venue-category">
          Category
        </label>
        <select
          id="venue-category"
          className="my-2 w-full rounded border border-slate-300 p-3"
          value={category}
          onChange={(event) => setCategory(event.target.value as Category | '')}
        >
          <option value="">All categories</option>
          {(
            [
              'History',
              'Art',
              'Food',
              'Nature',
              'Architecture',
              'Nightlife',
            ] as Category[]
          ).map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <p role="status" className="my-3 text-green-800">
          {message}
        </p>
        {filtered.length === 0 && (
          <p>
            {available.length === 0
              ? 'All catalog venues are already in your trip.'
              : 'No unvisited venues in this category. Try another category.'}
          </p>
        )}
        <ul className="space-y-4">
          {filtered.map((venue) => (
            <li
              key={venue.id}
              className="rounded-lg border border-slate-200 p-4"
            >
              <h3 className="font-bold">{venue.name}</h3>
              <p className="my-2">
                {venue.category} · {venue.costTier} · {venue.dwellTimeMinutes}{' '}
                min
              </p>
              <p>{venue.description}</p>
              <button
                className="primary-button compact mt-3"
                aria-label={`Add ${venue.name} to Day ${dayNumber}`}
                onClick={() => {
                  onAdd(venue);
                  setMessage(`${venue.name} added to Day ${dayNumber}.`);
                }}
              >
                Add venue
              </button>
            </li>
          ))}
        </ul>
      </dialog>
    </div>
  );
  },
);
