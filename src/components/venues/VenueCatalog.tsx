import { useRef, useState } from 'react';
import type { Category, Venue } from '../../types/trip';
import { filterVenuesByCategory } from '../../lib/venueFilters';
import type { ManualVenueAvailability } from '../../lib/venueFilters';
import { VenueAvailabilityNotice } from './VenueAvailabilityNotice';

interface VenueCatalogProps {
  venues: Venue[];
  visitedIds: string[];
  dayNumber: number;
  onAdd: (venue: Venue) => boolean;
  availabilityByVenue?: Record<string, ManualVenueAvailability>;
  error?: string | null;
}

export function VenueCatalog({
  venues,
  visitedIds,
  dayNumber,
  onAdd,
  availabilityByVenue,
  error,
}: VenueCatalogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [category, setCategory] = useState<Category | ''>('');
  const [message, setMessage] = useState<{
    text: string;
    success: boolean;
  } | null>(null);
  const available = venues.filter((venue) => !visitedIds.includes(venue.id));
  const filtered = filterVenuesByCategory(
    available,
    category ? [category] : [],
  );
  return (
    <section className="mx-auto max-w-5xl px-5 py-4">
      <button
        className="primary-button compact"
        onClick={() => {
          setMessage(null);
          dialog.current?.showModal();
        }}
      >
        Add a venue to Day {dayNumber}
      </button>
      <dialog
        ref={dialog}
        className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-dvh w-full max-w-md overflow-y-auto border-0 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-black/40"
        aria-labelledby="catalog-title"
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
          end of the activity order; protected meals stay within their windows.
          Unverified visits have provisional arrival and departure times.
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
        {message && (
          <p
            role={message.success ? 'status' : 'alert'}
            className={`my-3 ${message.success ? 'text-green-800' : 'text-red-800'}`}
          >
            {message.success ? message.text : (error ?? message.text)}
          </p>
        )}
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
              <VenueAvailabilityNotice
                availability={availabilityByVenue?.[venue.id]}
              />
              <button
                className="primary-button compact mt-3"
                aria-label={`Add ${venue.name} to Day ${dayNumber}`}
                disabled={availabilityByVenue?.[venue.id]?.status === 'closed'}
                onClick={() => {
                  const success = onAdd(venue);
                  setMessage({
                    success,
                    text: success
                      ? `${venue.name} added to Day ${dayNumber}.`
                      : `Could not add ${venue.name} within the schedule constraints. Your itinerary is unchanged. Try another venue.`,
                  });
                }}
              >
                Add venue
              </button>
            </li>
          ))}
        </ul>
      </dialog>
    </section>
  );
}
