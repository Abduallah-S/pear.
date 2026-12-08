import { ArrowLeft, User } from 'lucide-react';
import { PearBrand } from './PearBrand';

interface AppHeaderProps {
  view: 'plan' | 'itinerary' | 'explore' | 'account' | 'shared';
  hasTrip: boolean;
  signedIn: boolean;
  onPlan: () => void;
  onItinerary: () => void;
  onExplore: () => void;
  onAccount: () => void;
}

export function AppHeader({
  view,
  hasTrip,
  signedIn,
  onPlan,
  onItinerary,
  onExplore,
  onAccount,
}: AppHeaderProps) {
  return (
    <header className="topbar">
      <button
        type="button"
        className="brand-home"
        aria-label="Pear home"
        onClick={onPlan}
      >
        <PearBrand />
      </button>
      {view !== 'shared' && (
        <nav aria-label="Primary" className="workspace-nav">
          <button
            type="button"
            aria-current={view === 'plan' ? 'page' : undefined}
            onClick={onPlan}
          >
            Plan
          </button>
          {hasTrip && (
            <button
              type="button"
              aria-current={view === 'itinerary' ? 'page' : undefined}
              onClick={onItinerary}
            >
              Itinerary
            </button>
          )}
          <button
            type="button"
            aria-current={view === 'explore' ? 'page' : undefined}
            onClick={onExplore}
          >
            Explore
          </button>
        </nav>
      )}
      <div className="account-nav">
        {view !== 'account' && signedIn && (
          <button type="button" className="my-trips-nav" onClick={onAccount}>
            My trips
          </button>
        )}
        <button type="button" className="ghost-button" onClick={onAccount}>
          {view === 'account' ? (
            <ArrowLeft size={16} aria-hidden="true" />
          ) : (
            <User size={16} aria-hidden="true" />
          )}
          {view === 'account'
            ? 'Back'
            : signedIn
              ? 'Account'
              : 'Sign up / Sign in'}
        </button>
      </div>
    </header>
  );
}
