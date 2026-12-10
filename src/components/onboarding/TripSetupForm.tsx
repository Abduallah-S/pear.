import { useRef, type ReactNode } from 'react';
import { AlertCircle, Route } from 'lucide-react';
import {
  TRIP_DURATIONS,
  type Category,
  type PacingStyle,
  type TripDuration,
} from '../../types/trip';
import type { TripDateRange } from '../../lib/storage/tripDates';
import { categoryIcons } from '../venues/categoryIcons';
import { TripDatePicker } from './TripDatePicker';
import './TripSetupForm.css';

interface TripSetupFormProps {
  resumeTrip?: ReactNode;
  editingPreferences?: boolean;
  curatedAvailable?: boolean;
  durationDays: TripDuration | undefined;
  tripDates: TripDateRange;
  pacing: PacingStyle | null;
  selectedCategories: Category[];
  onDurationChange: (duration: TripDuration) => void;
  onDatesChange: (dates: TripDateRange) => void;
  onPacingChange: (pacing: PacingStyle) => void;
  onCategoriesChange: (categories: Category[]) => void;
  onGenerate: () => void;
  onGenerateLive: () => void;
  onCancelGeneration?: () => void;
  generating?: 'live' | 'curated';
  generationLabel?: string;
  useOfflineCatalog?: boolean;
  planningError?: string | null;
  reviewInterests?: boolean;
  destination?: ReactNode;
  hasDestination: boolean;
  onExplore?: () => void;
  liveDisabledReason?: string;
}

const categories: Category[] = [
  'Food',
  'Art',
  'History',
  'Nature',
  'Architecture',
  'Nightlife',
];
const paces: { pace: PacingStyle; description: string }[] = [
  { pace: 'Relaxed', description: 'More time at each stop' },
  { pace: 'Moderate', description: 'A balanced day' },
  { pace: 'Packed', description: 'Fit more into the day' },
];

export function TripSetupForm({
  resumeTrip,
  editingPreferences,
  curatedAvailable = true,
  durationDays,
  tripDates,
  pacing,
  selectedCategories,
  onDurationChange,
  onDatesChange,
  onPacingChange,
  onCategoriesChange,
  onGenerate,
  onGenerateLive,
  onCancelGeneration,
  generating,
  generationLabel,
  useOfflineCatalog,
  planningError,
  reviewInterests,
  destination,
  hasDestination,
  onExplore,
  liveDisabledReason,
}: TripSetupFormProps) {
  const hasDates = Boolean(tripDates.start || tripDates.end);
  const canGenerate = Boolean(
    durationDays && pacing && selectedCategories.length,
  );
  const missing = [
    !hasDestination && 'a destination',
    !durationDays && (hasDates ? 'valid trip dates' : 'a trip length'),
    !pacing && 'a pace',
    !selectedCategories.length && 'at least one interest',
  ].filter(Boolean);

  function toggleCategory(category: Category) {
    onCategoriesChange(
      selectedCategories.includes(category)
        ? selectedCategories.filter((item) => item !== category)
        : [...selectedCategories, category],
    );
  }

  const liveLabel = 'Generate my itinerary';
  const curatedLabel = 'Generate NYC from the offline catalog';
  const primaryButton = useRef<HTMLButtonElement>(null);
  const offlineButton = useRef<HTMLButtonElement>(null);
  const interests = useRef<HTMLFieldSetElement>(null);
  const primarySource = useOfflineCatalog ? 'curated' : 'live';
  const primaryLabel = useOfflineCatalog ? curatedLabel : liveLabel;

  return (
    <section className="setup-card">
      <p className="setup-tagline">Good trips grow here.</p>
      <h1 className="editorial-heading">
        {editingPreferences ? 'Edit trip preferences' : 'Where to next?'}
      </h1>
      {resumeTrip && (
        <>
          {resumeTrip}
          <h2 className="new-trip-heading">Plan a new adventure</h2>
        </>
      )}
      {destination}
      <div className="setup-section">
        <TripDatePicker
          value={tripDates}
          maxDays={TRIP_DURATIONS.length}
          onChange={onDatesChange}
        />
      </div>
      {hasDates && !durationDays && (
        <p className="validation">
          <AlertCircle size={16} aria-hidden="true" />
          {tripDates.start && tripDates.end
            ? 'Choose an end date on or after the start date, with up to 7 days total.'
            : 'Choose an end date to complete your trip dates.'}
        </p>
      )}
      {!hasDates && (
        <fieldset className="setup-section">
          <legend>Trip length</legend>
          <div className="duration-choices">
            {TRIP_DURATIONS.map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={durationDays === days}
                className={durationDays === days ? 'choice active' : 'choice'}
                onClick={() => onDurationChange(days)}
              >
                <span aria-hidden="true">{days}d</span>
                <span className="sr-only">
                  {days} {days === 1 ? 'day' : 'days'}
                </span>
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset className="setup-section">
        <legend>Your pace</legend>
        <div className="pace-choices">
          {paces.map(({ pace, description }) => (
            <button
              key={pace}
              type="button"
              className={pacing === pace ? 'choice active' : 'choice'}
              aria-pressed={pacing === pace}
              aria-label={pace}
              onClick={() => onPacingChange(pace)}
            >
              <strong>{pace}</strong>
              <small>{description}</small>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="setup-section" ref={interests}>
        <legend>What do you love?</legend>
        <div className="category-grid">
          {categories.map((category) => {
            const Icon = categoryIcons[category];
            const selected = selectedCategories.includes(category);
            return (
              <button
                key={category}
                type="button"
                className={selected ? 'category selected' : 'category'}
                aria-pressed={selected}
                onClick={() => toggleCategory(category)}
              >
                <Icon size={20} aria-hidden="true" />
                {category}
              </button>
            );
          })}
        </div>
      </fieldset>
      {liveDisabledReason && !useOfflineCatalog && (
        <p className="setup-help" role="status">
          {liveDisabledReason}
        </p>
      )}
      <div className="setup-submit">
        {missing.length > 0 && (
          <p className="setup-help" id="setup-missing">
            {missing.length === 1
              ? `Choose ${missing[0]}.`
              : `Choose ${missing.slice(0, -1).join(', ')} and ${missing.at(-1)}.`}
          </p>
        )}
        <button
          type="button"
          ref={primaryButton}
          className="primary-button setup-generate-button"
          aria-label={primaryLabel}
          aria-describedby={missing.length ? 'setup-missing' : undefined}
          aria-busy={generating === primarySource || undefined}
          aria-disabled={Boolean(generating) || undefined}
          disabled={
            !canGenerate ||
            (useOfflineCatalog
              ? !curatedAvailable
              : !hasDestination || Boolean(liveDisabledReason))
          }
          onClick={useOfflineCatalog ? onGenerate : onGenerateLive}
        >
          {generating === primarySource && (
            <Route size={18} aria-hidden="true" />
          )}
          <span aria-hidden="true">
            {generating === primarySource ? generationLabel : primaryLabel}
          </span>
        </button>
        <span className="sr-only" role="status">
          {generationLabel}
        </span>
      </div>
      {planningError && (
        <div className="error-banner">
          <p role="alert">{planningError}</p>
          {reviewInterests && (
            <button
              type="button"
              className="ghost-button"
              onClick={() =>
                interests.current?.querySelector('button')?.focus()
              }
            >
              Review interests
            </button>
          )}
        </div>
      )}
      <div className="setup-generation-options">
        {generating && onCancelGeneration && (
          <button
            type="button"
            className="ghost-button setup-cancel"
            onClick={() => {
              onCancelGeneration();
              (generating === primarySource
                ? primaryButton
                : offlineButton
              ).current?.focus();
            }}
          >
            Cancel generation
          </button>
        )}
        <details className="setup-secondary">
          <summary>Other ways to plan</summary>
          <div className="choice-row">
            {!useOfflineCatalog && (
              <button
                type="button"
                ref={offlineButton}
                className="ghost-button setup-generate-alternative"
                aria-label={curatedLabel}
                aria-busy={generating === 'curated' || undefined}
                aria-disabled={Boolean(generating) || undefined}
                disabled={!curatedAvailable || !canGenerate}
                onClick={onGenerate}
              >
                <span aria-hidden="true" className="setup-offline-label">
                  {curatedLabel}
                </span>
                {generating === 'curated' && (
                  <span aria-hidden="true">{generationLabel}</span>
                )}
              </button>
            )}
            {onExplore && (
              <button
                type="button"
                className="ghost-button"
                onClick={onExplore}
              >
                Explore and plan selected places
              </button>
            )}
          </div>
        </details>
      </div>
    </section>
  );
}
