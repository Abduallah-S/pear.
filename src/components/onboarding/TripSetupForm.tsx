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
        disabled={!selectedCategories.length}
        onClick={onGenerate}
      >
        Generate my itinerary <Sparkles size={18} />
      </button>
    </section>
  );
}
