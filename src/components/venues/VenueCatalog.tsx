import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import type { Category, Venue } from '../../types/trip';
import {
  filterVenuesByCategory,
  formatVenueHour,
  isVenueOpen,
} from '../../lib/venueFilters';
import type { ManualVenueAvailability } from '../../lib/venueFilters';
import './VenueCatalog.css';

interface VenueCatalogProps {
  venues: Venue[];
  selectedCategories: Category[];
  visitedIds: string[];
  dayNumber: number;
  onAdd: (venue: Venue) => boolean;
  availabilityByVenue?: Record<string, ManualVenueAvailability>;
}

export interface VenueCatalogHandle {
  open: () => void;
}

function formatHours(open: number, close: number) {
  const closingLabel =
    close % 1440 === 0 && close > open
      ? 'midnight'
      : formatVenueHour(close / 60);
  return `${formatVenueHour(open / 60)}–${closingLabel}`;
}

function closureMessage(message: string) {
  const reopening = /reopening listed for ([^.]+)\./i.exec(message)?.[1];
  return reopening
    ? 'Temporarily closed — reopens ' + `${reopening}.`
    : 'Temporarily closed.';
}

export const VenueCatalog = forwardRef<VenueCatalogHandle, VenueCatalogProps>(
  function VenueCatalog(
    {
      venues,
      selectedCategories,
      visitedIds,
      dayNumber,
      onAdd,
      availabilityByVenue,
    },
    ref,
  ) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [category, setCategory] = useState<Category | ''>('');
    const [message, setMessage] = useState<{
      text: string;
      success: boolean;
    } | null>(null);
    const [now, setNow] = useState(() => new Date());
    const available = venues.filter((venue) => !visitedIds.includes(venue.id));
    const filtered = filterVenuesByCategory(
      available,
      category ? [category] : [],
    );
    useEffect(() => {
      const timer = window.setInterval(() => setNow(new Date()), 1000);
      return () => window.clearInterval(timer);
    }, []);

    useImperativeHandle(ref, () => ({
      open: () => {
        setMessage(null);
        dialog.current?.showModal();
      },
    }));

    return (
      <div className="venue-catalog-trigger">
        <button
          className="primary-button compact"
          onClick={() => {
            setMessage(null);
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
          <p className="catalog-instructions">
            New stops are added to the end of the day. Meal times stay
            protected. You can browse every category, but only add venues
            matching your trip interests: {selectedCategories.join(', ')}.
          </p>
          <label className="block" htmlFor="venue-category">
            Category
          </label>
          <select
            id="venue-category"
            className="my-2 w-full rounded border border-slate-300 p-3"
            value={category}
            onChange={(event) =>
              setCategory(event.target.value as Category | '')
            }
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
              {message.text}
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
                className="catalog-card rounded-lg border border-slate-200 p-4"
              >
                <h3 className="font-bold">{venue.name}</h3>
                <p className="catalog-description">{venue.description}</p>
                {(() => {
                  const availability = availabilityByVenue?.[venue.id];
                  if (!availability || availability.status === 'provisional')
                    return (
                      <p className="my-2">
                        <strong>Hours:</strong>{' '}
                        {formatHours(
                          venue.openingHour * 60,
                          venue.closingHour * 60,
                        )}
                      </p>
                    );
                  if (availability.status === 'closed')
                    return (
                      <p className="my-2">
                        {availability.message.includes(
                          'reopening listed for',
                        ) ? (
                          <>
                            <strong className="text-red-800">
                              Temporarily closed
                            </strong>
                            <span>
                              {' '}
                              —{' '}
                              {closureMessage(availability.message).replace(
                                'Temporarily closed — ',
                                '',
                              )}
                            </span>
                          </>
                        ) : (
                          'Hours unavailable'
                        )}
                      </p>
                    );
                  const open = isVenueOpen(venue, now, availability.intervals);
                  return (
                    <p className="my-2">
                      <span>
                        <strong>Hours:</strong>{' '}
                        {availability.intervals
                          .map(([openTime, close]) =>
                            formatHours(openTime, close),
                          )
                          .join(', ')}
                      </span>
                      <span
                        className={open ? 'text-green-800' : 'text-red-800'}
                      >
                        {open ? ' · Open now' : ' · Closed now'}
                      </span>
                    </p>
                  );
                })()}
                <div className="my-3 flex flex-wrap gap-2">
                  <span className="category-label">{venue.category}</span>
                  <span className="category-label">
                    {venue.dwellTimeMinutes} min visit
                  </span>
                  <span className="cost">{venue.costTier}</span>
                </div>
                <button
                  className="primary-button compact"
                  aria-label={`Add ${venue.name} to Day ${dayNumber}`}
                  disabled={
                    availabilityByVenue?.[venue.id]?.status === 'closed'
                  }
                  onClick={() => {
                    if (!selectedCategories.includes(venue.category)) {
                      setMessage({
                        success: false,
                        text: `Could not add ${venue.name}. ${venue.category} is outside your selected trip interests (${selectedCategories.join(', ')}). Choose a venue matching your interests.`,
                      });
                      return;
                    }
                    const success = onAdd(venue);
                    setMessage({
                      success,
                      text: success
                        ? `${venue.name} added to Day ${dayNumber}.`
                        : `Could not add ${venue.name} within the schedule constraints. Your itinerary is unchanged. Try another venue.`,
                    });
                  }}
                >
                  Add stop
                </button>
              </li>
            ))}
          </ul>
        </dialog>
      </div>
    );
  },
);
