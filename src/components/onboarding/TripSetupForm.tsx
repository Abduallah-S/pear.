import type { ReactNode } from 'react';
import { AlertCircle, Sparkles } from 'lucide-react';
import {
  TRIP_DURATIONS,
  type Category,
  type PacingStyle,
  type TripDuration,
} from '../../types/trip';
import { type TripDateRange } from '../../lib/storage/tripDates';
import { TripDatePicker } from './TripDatePicker';
import './TripSetupForm.css';

interface TripSetupFormProps {
  curatedAvailable?: boolean;
  liveWorldwide?: boolean;
  durationDays: TripDuration | undefined;
  tripDates: TripDateRange;
  pacing: PacingStyle;
  selectedCategories: Category[];
  onDurationChange?: (duration: TripDuration) => void;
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
  onExplore?: () => void;
  liveDisabledReason?: string;
}

const categories: Category[] = [
  'History',
  'Art',
  'Food',
  'Nature',
  'Architecture',
  'Nightlife',
];
const paces: PacingStyle[] = ['Relaxed', 'Moderate', 'Packed'];

export function TripSetupForm({
  curatedAvailable = true,
  durationDays,
  tripDates,
  pacing,
  selectedCategories,
  onDatesChange,
  onPacingChange,
  onCategoriesChange,
  onGenerate,
  onGenerateLive,
  liveLoading,
  planningError,
  destination,
  onExplore,
  liveDisabledReason,
}: TripSetupFormProps) {
  const hasDates = Boolean(tripDates.start || tripDates.end);
  const canGenerate = Boolean(durationDays && selectedCategories.length);
  const toggleCategory = (category: Category) => {
    onCategoriesChange(
      selectedCategories.includes(category)
        ? selectedCategories.filter((item) => item !== category)
        : [...selectedCategories, category],
    );
  };

  return (
    <section className="setup-card">
      {destination}
      <div className="mt-4 min-w-0">
        <TripDatePicker
          value={tripDates}
          maxDays={TRIP_DURATIONS.length}
          onChange={onDatesChange}
        />
      </div>
      {hasDates && !durationDays && (
        <p className="validation" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          {tripDates.start && tripDates.end
            ? 'Choose an end date on or after the start date, with up to 7 days total.'
            : 'Choose an end date to complete your trip dates.'}
        </p>
      )}
      <label>Pace</label>
      <div className="choice-row">
        {paces.map((pace) => (
          <button
            key={pace}
            className={pacing === pace ? 'choice active' : 'choice'}
            onClick={() => onPacingChange(pace)}
          >
            {pace}
          </button>
        ))}
      </div>
      <label>Preferences</label>
      {!selectedCategories.length && (
        <p className="validation" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>Choose at least one interest to continue.</span>
        </p>
      )}
      <div className="choice-row">
        {categories.map((category) => (
          <button
            key={category}
            className={
              selectedCategories.includes(category)
                ? 'category selected'
                : 'category'
            }
            onClick={() => toggleCategory(category)}
          >
            {category}
          </button>
        ))}
      </div>
      {liveDisabledReason && (
        <p className="hero-text mt-4">{liveDisabledReason}</p>
      )}
      {planningError && (
        <p className="error-banner mt-4" role="alert">
          {planningError}
        </p>
      )}
      <button
        type="button"
        className="primary-button setup-generate-button"
        aria-busy={liveLoading || undefined}
        disabled={liveLoading || !canGenerate || Boolean(liveDisabledReason)}
        onClick={onGenerateLive}
      >
        {liveLoading ? (
          <>
            <span className="setup-spinner" aria-hidden="true" />
            <span>Generating…</span>
          </>
        ) : (
          <>
            Generate my itinerary <Sparkles size={18} aria-hidden="true" />
          </>
        )}
      </button>
      <details className="mt-5 border-t border-slate-200 pt-3">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">
          Other ways to plan
        </summary>
        <div className="mt-3 flex flex-wrap gap-3">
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
