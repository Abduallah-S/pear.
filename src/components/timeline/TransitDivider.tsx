import {
  Bike,
  BusFront,
  CarFront,
  ExternalLink,
  Footprints,
  TrainFront,
  TriangleAlert,
} from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import {
  estimateTransportMinutes,
  type TransportChoice,
} from '../../engine/recalculate';
import type { ScheduledStop, TravelEstimate, Venue } from '../../types/trip';
import './TransitDivider.css';

interface TransitDividerProps {
  estimate?: TravelEstimate;
  from?: ScheduledStop;
  to?: ScheduledStop;
  choice?: TransportChoice;
  onApply?: (choice: TransportChoice) => string | undefined;
}

const modes = {
  walk: { label: 'Walk', maps: 'walking', icon: Footprints },
  subway: { label: 'Subway', maps: 'transit', icon: TrainFront },
  bus: { label: 'Bus', maps: 'transit', icon: BusFront },
  bike: { label: 'Bike', maps: 'bicycling', icon: Bike },
  drive: { label: 'Drive', maps: 'driving', icon: CarFront },
};

function directionsUrl(from: Venue, to: Venue, mode: TransportChoice['mode']) {
  const url = new URL('https://www.google.com/maps/dir/');
  url.search = new URLSearchParams({
    api: '1',
    origin: `${from.lat},${from.lng}`,
    destination: `${to.lat},${to.lng}`,
    travelmode: modes[mode].maps,
  }).toString();
  return url.href;
}

function formatTravelDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours} hour${hours === 1 ? '' : 's'} ${remainingMinutes} min`;
}

export function TransitDivider({
  estimate,
  from,
  to,
  choice,
  onApply,
}: TransitDividerProps) {
  const editorId = useId();
  const [draftMode, setDraftMode] = useState<TransportChoice['mode'] | null>(
    null,
  );
  const [draftMinutes, setDraftMinutes] = useState(
    choice?.minutes?.toString() ?? '',
  );
  const [error, setError] = useState<string>();
  const mode = choice?.mode ?? 'walk';
  const selectedMode = draftMode ?? mode;
  const isEditing = draftMode !== null;
  const route = from && to ? { from: from.venue, to: to.venue } : undefined;
  const directions = route && directionsUrl(route.from, route.to, selectedMode);
  const minutes =
    choice?.minutes ??
    estimate?.durationMinutes ??
    (route && estimateTransportMinutes(route.from, route.to, mode));

  if (minutes === undefined) return null;

  function toggleEditor() {
    setError(undefined);
    setDraftMinutes(choice?.minutes?.toString() ?? '');
    setDraftMode(isEditing ? null : mode);
  }

  function applyTravel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onApply) return;
    const failure = onApply({
      mode: selectedMode,
      minutes: draftMinutes === '' ? undefined : Number(draftMinutes),
    });
    setError(failure);
    if (!failure) setDraftMode(null);
  }

  const ModeIcon = modes[mode].icon;

  return (
    <div
      role={route ? 'group' : undefined}
      aria-label={route && `Travel from ${route.from.name} to ${route.to.name}`}
    >
      <div className="transit-divider">
        <span className="transit-line" />
        <div className="flex min-w-0 flex-wrap items-center justify-center gap-2">
          <span className="transit-badge">
            <ModeIcon aria-hidden="true" size={14} />
            {modes[mode].label} · {formatTravelDuration(minutes)}{' '}
            {choice?.minutes === undefined ? 'estimated' : 'entered'}
            {mode === 'walk' &&
              estimate &&
              ` · ${estimate.distanceMiles.toFixed(1)} mi`}
            {' · 15 min buffer'}
          </span>
          {directions && (
            <a
              className="inline-flex min-h-9 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-sm font-medium text-slate-900 hover:bg-slate-100"
              href={directions}
              target="_blank"
              rel="noopener noreferrer"
            >
              Directions <ExternalLink aria-hidden="true" size={13} />
            </a>
          )}
          {route && onApply && (
            <button
              type="button"
              className="min-h-9 rounded border border-slate-300 bg-white px-2 text-sm font-medium text-slate-900 hover:bg-slate-100"
              aria-controls={editorId}
              aria-expanded={isEditing}
              onClick={toggleEditor}
            >
              {isEditing ? 'Cancel' : 'Edit travel'}
            </button>
          )}
        </div>
        <span className="transit-line" />
      </div>
      {route && onApply && (
        <div id={editorId} hidden={!isEditing}>
          <form
            className="mx-3 mb-3 flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3 text-slate-900 sm:mx-8"
            onSubmit={applyTravel}
          >
            <label className="flex grow flex-col gap-1 text-sm font-medium">
              Travel mode
              <select
                className="min-h-10 rounded border border-slate-400 bg-white px-2"
                value={selectedMode}
                onChange={(event) => {
                  const nextMode = event.target
                    .value as TransportChoice['mode'];
                  setDraftMode(nextMode);
                  setDraftMinutes(
                    nextMode === mode
                      ? (choice?.minutes?.toString() ?? '')
                      : '',
                  );
                  setError(undefined);
                }}
              >
                {Object.entries(modes).map(([value, details]) => (
                  <option key={value} value={value}>
                    {details.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex grow flex-col gap-1 text-sm font-medium">
              Travel time (minutes)
              <input
                aria-describedby={`${editorId}-help`}
                className="min-h-10 w-full min-w-0 rounded border border-slate-400 px-2"
                type="number"
                inputMode="numeric"
                min="0"
                max="1440"
                step="1"
                value={draftMinutes}
                placeholder={String(
                  estimateTransportMinutes(route.from, route.to, selectedMode),
                )}
                onChange={(event) => {
                  setDraftMinutes(event.target.value);
                  setError(undefined);
                }}
              />
            </label>
            <button
              type="submit"
              className="primary-button compact mb-0! min-h-10"
            >
              Apply
            </button>
            <p
              id={`${editorId}-help`}
              className="w-full text-sm text-slate-600"
            >
              Leave blank to use Pear’s rough estimate. Enter a time from
              Directions to use it in your schedule.
              {modes[selectedMode].maps === 'transit' &&
                ' Google Maps may suggest multiple transit options.'}
            </p>
            {error && (
              <p
                role="alert"
                className="w-full text-sm font-medium text-red-800"
              >
                {error}
              </p>
            )}
          </form>
        </div>
      )}
      {mode === 'walk' && minutes > 45 && (
        <p className="transit-warning">
          <TriangleAlert aria-hidden="true" size={15} />
          <span>
            Long walk: allow {formatTravelDuration(minutes)} for this leg.
          </span>
        </p>
      )}
    </div>
  );
}
