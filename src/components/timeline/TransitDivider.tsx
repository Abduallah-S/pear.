import {
  Bike,
  BusFront,
  CarFront,
  ChevronDown,
  ExternalLink,
  Footprints,
  TrainFront,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  estimateTransportMinutes,
  type TransportChoice,
} from '../../engine/recalculate';
import { parseTime } from '../../engine/scheduleConstraints';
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

function waitingMinutes(from?: ScheduledStop, to?: ScheduledStop) {
  if (!from || !to?.travelFromPrevious) return 0;
  try {
    return Math.max(
      0,
      parseTime(to.arrivalTime) -
        parseTime(from.departureTime) -
        to.transitBufferMinutes,
    );
  } catch {
    return 0;
  }
}

export function TransitDivider({
  estimate,
  from,
  to,
  choice,
  onApply,
}: TransitDividerProps) {
  const editorId = useId();
  const modeMenuId = useId();
  const modeButtonRef = useRef<HTMLButtonElement>(null);
  const timeButtonRef = useRef<HTMLButtonElement>(null);
  const timeEditorRef = useRef<HTMLFormElement>(null);
  const [isModeMenuOpen, setIsModeMenuOpen] = useState(false);
  const [isEditingTime, setIsEditingTime] = useState(false);
  const [draftMinutes, setDraftMinutes] = useState('');
  const [error, setError] = useState<string>();
  const mode = choice?.mode ?? 'walk';
  const route = from && to ? { from: from.venue, to: to.venue } : undefined;
  const directions = route && directionsUrl(route.from, route.to, mode);
  const minutes =
    choice?.minutes ??
    estimate?.durationMinutes ??
    (route && estimateTransportMinutes(route.from, route.to, mode));

  useEffect(() => {
    if (!isEditingTime) return;

    function closeOnOutsideClick(event: PointerEvent) {
      const target = event.target;
      if (
        target instanceof Node &&
        !timeEditorRef.current?.contains(target) &&
        !timeButtonRef.current?.contains(target)
      ) {
        setIsEditingTime(false);
        setError(undefined);
      }
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsEditingTime(false);
        setError(undefined);
        timeButtonRef.current?.focus();
      }
    }

    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isEditingTime]);

  if (minutes === undefined) return null;

  function changeMode(nextMode: TransportChoice['mode']) {
    if (!onApply) return;
    const failure = onApply({ mode: nextMode });
    setError(failure);
    if (!failure) {
      setIsModeMenuOpen(false);
      setIsEditingTime(false);
      setDraftMinutes('');
      modeButtonRef.current?.focus();
    }
  }

  function toggleTimeEditor() {
    setIsModeMenuOpen(false);
    setError(undefined);
    setDraftMinutes('');
    setIsEditingTime((wasEditing) => !wasEditing);
  }

  function toggleModeMenu() {
    setIsEditingTime(false);
    setError(undefined);
    setIsModeMenuOpen((wasOpen) => !wasOpen);
  }

  function applyTravel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onApply) return;
    const failure = onApply({
      mode,
      minutes: draftMinutes === '' ? undefined : Number(draftMinutes),
    });
    setError(failure);
    if (!failure) setIsEditingTime(false);
  }

  const ModeIcon = modes[mode].icon;
  const wait = waitingMinutes(from, to);
  const buffer = to?.travelFromPrevious
    ? Math.max(
        0,
        to.transitBufferMinutes - to.travelFromPrevious.durationMinutes,
      )
    : 15;

  return (
    <div
      role={route ? 'group' : undefined}
      aria-label={route && `Travel from ${route.from.name} to ${route.to.name}`}
    >
      <div className="transit-divider">
        <span className="transit-line" />
        <div className="transit-control">
          <div className="transit-pill">
            <div className="transit-pill-segment">
              <span className="transit-mode-control">
                <ModeIcon aria-hidden="true" size={15} />
                {route && onApply ? (
                  <span className="transit-mode-dropdown">
                    <button
                      ref={modeButtonRef}
                      type="button"
                      className="transit-mode-trigger"
                      aria-controls={modeMenuId}
                      aria-expanded={isModeMenuOpen}
                      aria-label={`Travel mode: ${modes[mode].label}`}
                      onClick={toggleModeMenu}
                    >
                      {modes[mode].label}
                      <ChevronDown aria-hidden="true" size={13} />
                    </button>
                    <div
                      id={modeMenuId}
                      className="transit-mode-menu"
                      role="group"
                      aria-label="Choose travel mode"
                      hidden={!isModeMenuOpen}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          setIsModeMenuOpen(false);
                          modeButtonRef.current?.focus();
                        }
                      }}
                    >
                      {Object.entries(modes).map(([value, details]) => {
                        const OptionIcon = details.icon;
                        return (
                          <button
                            key={value}
                            type="button"
                            className={`transit-mode-option${mode === value ? ' is-selected' : ''}`}
                            aria-pressed={mode === value}
                            onClick={() =>
                              changeMode(value as TransportChoice['mode'])
                            }
                          >
                            <OptionIcon aria-hidden="true" size={14} />
                            {details.label}
                          </button>
                        );
                      })}
                    </div>
                  </span>
                ) : (
                  <span>{modes[mode].label}</span>
                )}
              </span>
            </div>
            <div className="transit-pill-segment">
              <span className="transit-separator" aria-hidden="true">
                ·
              </span>
              <span className="transit-time-control">
                {route && onApply ? (
                  <button
                    ref={timeButtonRef}
                    type="button"
                    className="transit-time-button"
                    aria-controls={editorId}
                    aria-expanded={isEditingTime}
                    aria-label={`Edit travel time: ${formatTravelDuration(minutes)} ${choice?.minutes === undefined ? 'estimated' : 'entered'}`}
                    onClick={toggleTimeEditor}
                  >
                    {formatTravelDuration(minutes)}{' '}
                    {choice?.minutes === undefined ? 'estimated' : 'entered'}
                  </button>
                ) : (
                  <span>
                    {formatTravelDuration(minutes)}{' '}
                    {choice?.minutes === undefined ? 'estimated' : 'entered'}
                  </span>
                )}
              </span>
            </div>
            {mode === 'walk' && estimate && (
              <div className="transit-pill-segment">
                <span className="transit-separator" aria-hidden="true">
                  ·
                </span>
                <span className="transit-detail">
                  {estimate.distanceMiles.toFixed(1)} mi
                </span>
              </div>
            )}
            <div className="transit-pill-segment">
              <span className="transit-separator" aria-hidden="true">
                ·
              </span>
              <span className="transit-detail">{buffer} min buffer</span>
            </div>
            {wait > 0 && (
              <div className="transit-pill-segment">
                <span className="transit-separator" aria-hidden="true">
                  ·
                </span>
                <span className="transit-detail">
                  {formatTravelDuration(wait)} wait
                </span>
              </div>
            )}
            {directions && (
              <div className="transit-pill-segment">
                <span className="transit-separator" aria-hidden="true">
                  ·
                </span>
                <a
                  className="transit-directions"
                  href={directions}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Directions <ExternalLink aria-hidden="true" size={13} />
                </a>
              </div>
            )}
          </div>
          {route && onApply && (
            <form
              ref={timeEditorRef}
              id={editorId}
              className="transit-time-editor"
              hidden={!isEditingTime}
              onSubmit={applyTravel}
            >
              <div className="transit-time-row">
                <span className="transit-minute-input">
                  <input
                    aria-label="Travel time in minutes"
                    aria-describedby={`${editorId}-help`}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    max="1440"
                    step="1"
                    value={draftMinutes}
                    placeholder={String(
                      estimateTransportMinutes(route.from, route.to, mode),
                    )}
                    onChange={(event) => {
                      setDraftMinutes(event.target.value);
                      setError(undefined);
                    }}
                  />
                  <span>min</span>
                </span>
                <div className="transit-time-actions">
                  <button
                    type="button"
                    className="transit-cancel"
                    onClick={toggleTimeEditor}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="transit-apply">
                    Apply
                  </button>
                </div>
              </div>
              <p id={`${editorId}-help`} className="transit-time-help">
                Leave blank to use the estimate.
              </p>
              {isEditingTime && error && (
                <p role="alert" className="transit-error">
                  {error}
                </p>
              )}
            </form>
          )}
          {!isEditingTime && error && (
            <p role="alert" className="transit-error">
              {error}
            </p>
          )}
        </div>
        <span className="transit-line" />
      </div>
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
