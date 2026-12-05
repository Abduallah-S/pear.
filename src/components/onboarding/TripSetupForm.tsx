import { AlertCircle, Sparkles } from 'lucide-react';
import type { Category, PacingStyle } from '../../types/trip';
import './TripSetupForm.css';

interface TripSetupFormProps {
  durationDays: 1 | 2 | 3;
  pacing: PacingStyle;
  selectedCategories: Category[];
  onDurationChange: (duration: 1 | 2 | 3) => void;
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
  pacing,
  selectedCategories,
  onDurationChange,
  onPacingChange,
  onCategoriesChange,
  onGenerate,
  onGenerateLive,
  onCancelLive,
  liveLoading,
  liveAnchorLabel,
  liveDisabledReason,
}: TripSetupFormProps) {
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
      <label>How many days?</label>
      <div className="choice-row">
        {([1, 2, 3] as const).map((days) => (
          <button
            key={days}
            className={durationDays === days ? 'choice active' : 'choice'}
            onClick={() => onDurationChange(days)}
          >
            {days} day{days > 1 ? 's' : ''}
          </button>
        ))}
      </div>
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
        disabled={!selectedCategories.length || liveLoading}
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
          disabled={!selectedCategories.length || Boolean(liveDisabledReason)}
          onClick={onGenerateLive}
        >
          Generate with live venues
        </button>
      )}
    </section>
  );
}
