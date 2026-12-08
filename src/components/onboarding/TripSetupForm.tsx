import type { ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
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
  onCancelLive?: () => void;
  liveLoading: boolean;
  liveProgress?: string;
  planningError?: string | null;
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
  onCancelLive,
  liveLoading,
  liveProgress,
  planningError,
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
      <fieldset className="setup-section">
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
      {liveDisabledReason && (
        <p className="setup-help" role="status">
          {liveDisabledReason}
        </p>
      )}
      {planningError && (
        <p className="error-banner" role="alert">
          {planningError}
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
        {liveLoading && (
          <p className="setup-help" role="status">
            {liveProgress ?? 'Generating your itinerary…'}
          </p>
        )}
        <button
          type="button"
          className="primary-button setup-generate-button"
          aria-describedby={missing.length ? 'setup-missing' : undefined}
          aria-busy={liveLoading || undefined}
          disabled={
            liveLoading ||
            !canGenerate ||
            !hasDestination ||
            Boolean(liveDisabledReason)
          }
          onClick={onGenerateLive}
        >
          Generate my itinerary
        </button>
        {liveLoading && onCancelLive && (
          <button type="button" className="ghost-button" onClick={onCancelLive}>
            Cancel generation
          </button>
        )}
      </div>
      <details className="setup-secondary">
        <summary>Other ways to plan</summary>
        <div className="choice-row">
          <button
            type="button"
            className="ghost-button"
            disabled={!curatedAvailable || !canGenerate || liveLoading}
            onClick={onGenerate}
          >
            Generate NYC from the offline catalog
          </button>
          {onExplore && (
            <button type="button" className="ghost-button" onClick={onExplore}>
              Explore and plan selected places
            </button>
          )}
        </div>
      </details>
    </section>
  );
}
