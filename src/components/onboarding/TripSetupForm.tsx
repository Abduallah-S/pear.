import { AlertCircle, Sparkles } from 'lucide-react';
import {
  TRIP_DURATIONS,
  type Category,
  type PacingStyle,
  type TripDuration,
} from '../../types/trip';
import {
  tripDateAt,
  tripDateDuration,
  type TripDateRange,
} from '../../lib/storage/tripDates';
import { TripDatePicker } from './TripDatePicker';
import './TripSetupForm.css';

interface TripSetupFormProps {
  durationDays: TripDuration;
  tripDates: TripDateRange;
  invalidDateRange: boolean;
  pacing: PacingStyle;
  selectedCategories: Category[];
  onDurationChange: (duration: TripDuration) => void;
  onDatesChange: (dates: TripDateRange) => void;
  onPacingChange: (pacing: PacingStyle) => void;
  onCategoriesChange: (categories: Category[]) => void;
  onGenerate: () => void;
  onGenerateLive: () => void;
  onCancelLive: () => void;
  liveLoading: boolean;
  liveAnchorLabel: string;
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
  durationDays,
  tripDates,
  invalidDateRange,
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
  liveAnchorLabel,
  liveDisabledReason,
}: TripSetupFormProps) {
  const hasDates = Boolean(tripDates.start || tripDates.end);
  const changeStartDate = (start: string) => {
    const end = tripDateDuration(start, tripDates.end) ? tripDates.end : '';
    onDatesChange({ start, end });
  };
  const toggleCategory = (category: Category) => {
    onCategoriesChange(
      selectedCategories.includes(category)
        ? selectedCategories.filter((item) => item !== category)
        : [...selectedCategories, category],
    );
  };

  return (
    <section className="setup-card">
      <div className="section-heading">
        <div>
          <h2>Tell us what sounds good.</h2>
        </div>
      </div>
      <label>
        Destination
        <input value="New York City" disabled />
      </label>
      <fieldset className="mt-5 min-w-0">
        <legend className="text-sm font-bold text-slate-900">
          Trip dates (optional)
        </legend>
        <div className="grid min-w-0 gap-x-3 sm:grid-cols-2">
          <TripDatePicker
            label="Start date"
            value={tripDates.start}
            onChange={changeStartDate}
          />
          <TripDatePicker
            key={tripDates.start}
            label="End date"
            value={tripDates.end}
            range={{
              start: tripDates.start,
              end:
                tripDateAt(tripDates.start, TRIP_DURATIONS.length - 1) ||
                '9999-12-31',
            }}
            onChange={(end) => onDatesChange({ ...tripDates, end })}
          />
        </div>
        {hasDates && (
          <button
            type="button"
            className="text-sm font-semibold text-slate-700 underline"
            onClick={() => onDatesChange({ start: '', end: '' })}
          >
            Clear dates
          </button>
        )}
      </fieldset>
      {invalidDateRange && (
        <p className="validation mt-2" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          {tripDates.start && tripDates.end
            ? 'Choose an end date on or after the start date, with up to 7 days total.'
            : 'Choose an end date to complete your trip dates.'}
        </p>
      )}
      {hasDates && !invalidDateRange && (
        <p className="mt-2 text-sm text-slate-700" role="status">
          {durationDays} {durationDays === 1 ? 'day' : 'days'} selected
        </p>
      )}
      {!hasDates && (
        <>
          <label>How many days?</label>
          <div className="choice-row">
            {TRIP_DURATIONS.map((days) => (
              <button
                key={days}
                className={durationDays === days ? 'choice active' : 'choice'}
                onClick={() => onDurationChange(days)}
              >
                {days} day{days > 1 ? 's' : ''}
              </button>
            ))}
          </div>
        </>
      )}
      <label>What's your pace?</label>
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
      <label>What are you into?</label>
      {!selectedCategories.length && (
        <p className="validation" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>Choose at least one interest to continue.</span>
        </p>
      )}
      <div className="category-grid">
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
      <button
        className="primary-button"
        disabled={!selectedCategories.length || liveLoading || invalidDateRange}
        onClick={onGenerate}
      >
        Generate my itinerary in NYC <Sparkles size={18} />
      </button>
      <p className="hero-text" id="live-generation-hint">
        Live generation uses reported opening hours in Manhattan.
        {!liveDisabledReason && (
          <span className="block">Search anchor: {liveAnchorLabel}</span>
        )}
        {liveDisabledReason && (
          <span className="block">{liveDisabledReason}</span>
        )}
      </p>
      {liveLoading ? (
        <div>
          <p role="status">
            Finding Manhattan venues and checking reported hours…
          </p>
          <button type="button" className="ghost-button" onClick={onCancelLive}>
            Cancel live search
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="ghost-button"
          aria-describedby="live-generation-hint"
          disabled={
            !selectedCategories.length ||
            invalidDateRange ||
            Boolean(liveDisabledReason)
          }
          onClick={onGenerateLive}
        >
          Generate with live venues
        </button>
      )}
    </section>
  );
}
