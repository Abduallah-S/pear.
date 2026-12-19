import { geoapifyDiscovery } from './lib/discovery/geoapify';
import { isInManhattan, isInNewYorkCity } from './lib/discovery/nycBoundary';
import {
  DEFAULT_GENERATION_ANCHOR,
  generateFromLivePool,
  generateWorldwideTrip,
  prepareLiveCandidates,
  type WorldwideGenerationProgress,
} from './lib/discovery/prepareGeneration';
import {
  freshReportedHours,
  reportedAvailability,
  withReportedOpeningHours,
} from './lib/discovery/reportedHours';
import type { LocationSuggestion } from './lib/discovery/types';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  LogOut,
  MapPin,
  Plus,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  Category,
  DaySchedule,
  PacingStyle,
  ScheduledStop,
  TripDuration,
  TripState,
  Venue,
} from './types/trip';
import {
  loadVenueCatalog,
  type VenueCatalog as LoadedVenueCatalog,
} from './data/nycVenues';
import {
  recalculateEditedDay,
  recalculateTransportationDay,
  retainTransportation,
  transportChoiceFor,
  transportLegKey,
  transportScheduleOptions,
  venueDuplicateScope,
  type TransportChoice,
} from './engine/recalculate';
import { generateTrip } from './engine/scheduler';
import { ACTIVE_PLANNING_POLICY } from './engine/planningPolicy';
import {
  validateSavedSchedule,
  type ScheduleOptions,
} from './engine/scheduleConstraints';
import { buildManualAvailability } from './lib/venueFilters';
import { loadTrip, saveTrip } from './lib/storage/dexieStorage';
import { restoreTripPreferences } from './lib/storage/tripPreferences';
import {
  tripDateAt,
  tripDateDuration,
  type TripDateRange,
} from './lib/storage/tripDates';
import {
  createSharedTrip,
  describeSharedStatus,
  sharedTripUrl,
} from './lib/storage/sharedTrip';
import {
  deleteAccountItinerary,
  listAccountItineraries,
  saveAccountItinerary,
  type SavedAccountItinerary,
} from './lib/storage/accountItineraries';
import { AuthModal } from './lib/storage/AuthModal';
import { supabase } from './lib/storage/supabase';
import { useSharedTrip } from './lib/storage/useSharedTrip';
import { ActionMenu } from './components/shell/ActionMenu';
import { AppHeader } from './components/shell/AppHeader';
import { PearBrand } from './components/shell/PearBrand';
import { ResumeTrip } from './components/onboarding/ResumeTrip';
import { ConfirmationDialog } from './components/onboarding/ConfirmationDialog';
import { TripSetupForm } from './components/onboarding/TripSetupForm';
import {
  LeaveSharedTripDialog,
  SharedTripEntry,
  ShareTripButton,
  ShareTripDialog,
  TripSyncStatus,
} from './components/sharing/TripSharing';

import { SwapStopDialog } from './components/venues/SwapStopDialog';
import { VenueModal } from './components/venues/VenueModal';
import {
  isLiveVenue,
  normalizeDiscoveredVenue,
  sameVenue,
} from './lib/discovery/liveVenue';
import { getManualVenueAvailability } from './lib/venueFilters';
import { NearbyDiscovery } from './components/venues/discovery/NearbyDiscovery';
import {
  selectedPlacesStore,
  type SelectedPlace,
} from './lib/storage/selectedPlaces';
import type { DiscoveryPlace } from './lib/discovery/types';
import {
  createSelectedItinerary,
  draftStop,
  fitsDestination,
  insertSelectedVenue,
  type LocalItinerary,
  type PlannedPlace,
  type SelectedItinerary,
} from './lib/discovery/selectedItinerary';
import { SelectedTripDraft } from './components/onboarding/SelectedTripDraft';
import type { AddStopSlideoutHandle } from './components/venues/AddStopSlideout';
import './styles/layout.css';
import './styles/shared.css';
import './styles/responsive.css';
const loadTimelinePlanner = () =>
  import('./components/timeline/TimelinePlanner');
const TimelinePlanner = lazy(async () => ({
  default: (await loadTimelinePlanner()).TimelinePlanner,
}));
const DestinationMap = lazy(
  () => import('./components/onboarding/DestinationMap'),
);
const emptyDates: TripDateRange = { start: '', end: '' };
const nycDestination: LocationSuggestion = {
  ...DEFAULT_GENERATION_ANCHOR,
  id: 'flatiron',
  label: 'New York City',
  city: 'New York City',
  countryCode: 'us',
};

const generationStages: Record<WorldwideGenerationProgress['stage'], string> = {
  searching: 'Finding nearby places…',
  'checking-hours': 'Checking opening hours…',
  building: 'Building your itinerary…',
  retrying: 'Retrying venue requests…',
  expanding: 'Looking farther for venues…',
};

type GenerationProgress =
  | { source: 'curated' }
  | {
      source: 'live';
      stage: WorldwideGenerationProgress['stage'] | 'curated-fallback';
    };

// Let the browser present the pending state before synchronous planning work.
function beforeLocalPlanning() {
  if (document.hidden) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const finish = () => {
      document.removeEventListener('visibilitychange', finish);
      resolve();
    };
    document.addEventListener('visibilitychange', finish, { once: true });
    requestAnimationFrame(() => window.setTimeout(finish, 0));
  });
}

function rateLimitMessage(retryAt: number | undefined) {
  return retryAt && retryAt > Date.now()
    ? `Geoapify’s request limit was reached. Try again in about ${Math.ceil((retryAt - Date.now()) / 1000)} seconds.`
    : 'Geoapify’s request limit was reached. Try again later.';
}

function createIdSuffix(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const editFailureMessage =
  'That change does not fit the schedule. Try another venue or a different stop order.';

type TripConfirmation =
  | { kind: 'replace'; existing: LocalItinerary; candidate: LocalItinerary }
  | {
      kind: 'open';
      existing: LocalItinerary;
      saved: SavedAccountItinerary;
      userId: string;
    }
  | { kind: 'delete'; saved: SavedAccountItinerary; userId: string };

function App() {
  const [localTrip, setLocalTrip] = useState<LocalItinerary | null>(null);
  const [localSave, setLocalSave] = useState<{
    trip: LocalItinerary;
    status: 'saved' | 'failed';
  }>();
  const [localSaveAttempt, setLocalSaveAttempt] = useState(0);
  const [planningSelected, setPlanningSelected] = useState(false);
  const [showLocalItinerary, setShowLocalItinerary] = useState(false);
  const [editingPreferences, setEditingPreferences] = useState(false);
  const [explore, setExplore] = useState<'unopened' | 'open' | 'collapsed'>(
    'unopened',
  );
  const [savingGenerated, setSavingGenerated] = useState(false);
  const generatedSaveLock = useRef(false);
  const [confirmation, setConfirmation] = useState<TripConfirmation | null>(
    null,
  );
  const [confirmationError, setConfirmationError] = useState<string | null>(
    null,
  );
  const [confirmationBusy, setConfirmationBusy] = useState(false);
  const confirmationLock = useRef(false);
  const [replacementSignIn, setReplacementSignIn] = useState(false);
  useEffect(() => {
    if (explore === 'open')
      document.getElementById('explore-places')?.scrollIntoView();
  }, [explore]);
  const persistedTrip = useRef<LocalItinerary | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<LoadedVenueCatalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [planningError, setPlanningError] = useState<string | null>(null);
  const [generationNeedsInterests, setGenerationNeedsInterests] =
    useState(false);
  const [planningNotice, setPlanningNotice] = useState('');
  const [undatedDuration, setUndatedDuration] = useState<TripDuration>();
  const [tripDates, setTripDates] = useState<TripDateRange>(emptyDates);
  const datedDuration = tripDateDuration(tripDates.start, tripDates.end);
  const plannedDuration =
    tripDates.start || tripDates.end ? datedDuration : undatedDuration;
  const [useOfflineCatalog, setUseOfflineCatalog] = useState(false);
  const [discoveryAnchor, setDiscoveryAnchor] =
    useState<LocationSuggestion | null>(null);
  const globeSelection = useRef<
    ((suggestion: LocationSuggestion) => void) | null
  >(null);
  const onGlobeSelectionReady = useCallback(
    (select: ((suggestion: LocationSuggestion) => void) | null) => {
      globeSelection.current = select;
    },
    [],
  );
  const [selectedPlaces, setSelectedPlaces] = useState<SelectedPlace[]>(() =>
    selectedPlacesStore.load(),
  );
  const selectedPlacesChanged = useRef(false);
  const [generationProgress, setGenerationProgress] =
    useState<GenerationProgress>();
  const generationRequest = useRef<{
    source: GenerationProgress['source'];
    controller: AbortController;
  } | null>(null);
  const [revealedTripId, setRevealedTripId] = useState<string>();
  const liveEditRequest = useRef<AbortController | null>(null);
  const [pacing, setPacing] = useState<PacingStyle | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<Category[]>([]);
  const [activeDay, setActiveDay] = useState(1);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [swappingStopId, setSwappingStopId] = useState<string | null>(null);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [savingToAccount, setSavingToAccount] = useState(false);
  const [accountItineraries, setAccountItineraries] = useState<
    SavedAccountItinerary[]
  >([]);
  const [accountItinerariesUserId, setAccountItinerariesUserId] = useState<
    string | null
  >(null);
  const [loadingAccountItineraries, setLoadingAccountItineraries] =
    useState(false);
  const [accountItinerariesError, setAccountItinerariesError] = useState<
    string | null
  >(null);
  const [deletingAccountItineraryId, setDeletingAccountItineraryId] = useState<
    string | null
  >(null);
  const [openingAccountItineraryId, setOpeningAccountItineraryId] = useState<
    string | null
  >(null);
  const accountItinerariesRequest = useRef(0);
  const [accountSavedSnapshot, setAccountSavedSnapshot] = useState<{
    userId: string;
    itinerary: LocalItinerary;
  } | null>(null);
  const [creatingShare, setCreatingShare] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const shared = useSharedTrip(offline);
  const hasEditLink = shared.linkId !== null;
  const viewingItinerary = hasEditLink || showLocalItinerary;
  const sharedStatus = hasEditLink
    ? describeSharedStatus({
        offline,
        saving: shared.saving,
        isHost: shared.isHost,
        presencePeers: shared.presencePeers,
        snapshot: shared.snapshot,
        notice: shared.notice,
      })
    : undefined;
  const accountUserId = shared.session?.user.id ?? null;
  const trip: LocalItinerary | null = hasEditLink
    ? (shared.snapshot?.trip ?? null)
    : localTrip;
  const localStatus =
    localSave?.trip !== localTrip
      ? 'Saving locally…'
      : localSave?.status === 'failed'
        ? 'Local save failed'
        : 'Saved locally';
  const accountTripIsSaved = Boolean(
    trip &&
    shared.session &&
    accountSavedSnapshot?.userId === shared.session.user.id &&
    accountSavedSnapshot.itinerary === trip,
  );
  const worldwideAutomatic =
    trip && 'destination' in trip && trip.planningMode === 'automatic'
      ? trip
      : null;
  const selectedStop = selectedStopId
    ? trip?.days
        .flatMap((day) => day.stops)
        .find((stop) => stop.id === selectedStopId)
    : undefined;
  const manualAvailability = useMemo(
    () =>
      buildManualAvailability(
        [
          ...(catalog?.venues ?? []),
          ...(trip?.days
            .flatMap((day) => day.stops.map((stop) => stop.venue))
            .filter(isLiveVenue) ?? []),
        ],
        catalog?.details ?? {},
      ),
    [catalog, trip],
  );
  const manualOptions: ScheduleOptions = {
    validationMode: 'manual',
    optionalMeals: Boolean(
      trip && 'destination' in trip && !worldwideAutomatic,
    ),
    hoursByVenue: catalog?.hoursByVenue,
    policy: ACTIVE_PLANNING_POLICY,
    manualAvailability,
  };
  const addStopSlideoutRef = useRef<AddStopSlideoutHandle>(null);

  useEffect(() => {
    if (selectedPlaces.length === 0 && !selectedPlacesChanged.current) return;
    selectedPlacesChanged.current = true;
    selectedPlacesStore.save(selectedPlaces).catch(() => {
      setStorageError(
        'Selected places could not be saved. Your changes may be lost when you reload.',
      );
    });
  }, [selectedPlaces]);

  function toggleSelectedPlace(
    place: DiscoveryPlace,
    destination: LocationSuggestion,
  ) {
    setSelectedPlaces((current) =>
      current.some((item) => item.place.id === place.id)
        ? current.filter((item) => item.place.id !== place.id)
        : [...current, { place, destination }],
    );
  }

  const selectionProps = {
    selectedPlaces,
    onPlanSelected: () => {
      cancelGeneration();
      setPlanningSelected(true);
    },
    onTogglePlace: toggleSelectedPlace,
    onRemovePlace: (id: string) =>
      setSelectedPlaces((current) =>
        current.filter((item) => item.place.id !== id),
      ),
    onClearDestination: (id: string) =>
      setSelectedPlaces((current) =>
        current.filter((item) => item.destination.id !== id),
      ),
  };

  useEffect(() => {
    let isMounted = true;
    loadTrip()
      .then((savedTrip) => {
        if (!isMounted) return;
        if (savedTrip) {
          const preferences = restoreTripPreferences(savedTrip);
          const restored = { ...savedTrip, ...preferences };
          persistedTrip.current = restored;
          setLocalTrip(restored);
          setLocalSave({ trip: restored, status: 'saved' });
        }
      })
      .catch((error) => {
        console.error('Pear could not load the saved trip.', error);
        if (isMounted) {
          setStorageError('Could not load saved trip from storage.');
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsInitializing(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadVenueCatalog()
      .then((loaded) => {
        if (active) {
          setCatalog(loaded);
          setCatalogError(null);
        }
      })
      .catch((error: unknown) => {
        if (active)
          setCatalogError(
            error instanceof Error
              ? error.message
              : 'Could not load the venue catalog.',
          );
      });
    return () => {
      active = false;
    };
  }, [catalogAttempt]);

  useEffect(() => {
    const handleOnline = () => setOffline(false);
    const handleOffline = () => {
      setOffline(true);
      liveEditRequest.current?.abort();
      if (generationRequest.current?.source === 'live') {
        generationRequest.current.controller.abort();
        generationRequest.current = null;
        setGenerationProgress(undefined);
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!supabase) return;

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== 'SIGNED_IN' || !session) return;

      setAccountOpen(false);
    });

    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (isInitializing || !localTrip || localTrip === persistedTrip.current)
      return;
    let current = true;
    saveTrip(localTrip)
      .then(() => {
        if (current) setLocalSave({ trip: localTrip, status: 'saved' });
      })
      .catch((error) => {
        console.error('Pear could not save the current trip.', error);
        if (current) setLocalSave({ trip: localTrip, status: 'failed' });
      });
    return () => {
      current = false;
    };
  }, [localTrip, isInitializing, localSaveAttempt]);

  useEffect(() => {
    if (!selectedStop) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        setSelectedStopId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedStop]);

  useEffect(() => {
    if (!planningNotice) return;

    const timer = window.setTimeout(() => {
      setPlanningNotice('');
    }, 2000);

    return () => window.clearTimeout(timer);
  }, [planningNotice]);

  const activeSchedule = useMemo(
    () =>
      trip?.days.find((day) => day.dayNumber === activeDay) ?? trip?.days[0],
    [activeDay, trip],
  );

  const lastActiveVenue = activeSchedule?.stops.at(-1)?.venue;
  const activeAvailability = optionsForStops(
    [],
    activeSchedule?.dayNumber ?? 1,
  ).manualAvailability;

  useEffect(
    () => () => liveEditRequest.current?.abort(),
    [trip, activeDay, swappingStopId, viewingItinerary, accountOpen],
  );

  const existingStops =
    trip && venueDuplicateScope(trip, manualOptions) === 'trip'
      ? trip.days.flatMap((day) => day.stops)
      : (activeSchedule?.stops ?? []);

  const swapIndex =
    activeSchedule?.stops.findIndex((stop) => stop.id === swappingStopId) ?? -1;

  function openShareDialog() {
    setShareError(null);
    setShareDialogOpen(true);
  }

  async function shareLocalTrip() {
    if (
      !supabase ||
      !shared.session ||
      !localTrip ||
      offline ||
      creatingShare ||
      hasEditLink
    )
      return;
    setCreatingShare(true);
    setShareError(null);
    try {
      const snapshot = await createSharedTrip(supabase, localTrip);
      shared.openCreatedTrip(snapshot);
      setSelectedStopId(null);
      setSwappingStopId(null);
      setPlanningError(null);
      setPlanningNotice('');
    } catch (error) {
      console.error('Pear could not create the edit link.', error);
      const detail =
        error &&
        typeof error === 'object' &&
        'message' in error &&
        typeof error.message === 'string'
          ? error.message
          : null;
      setShareError(
        detail
          ? `Pear could not create the edit link: ${detail}`
          : 'Pear could not create the edit link. Try again in a moment.',
      );
    } finally {
      setCreatingShare(false);
    }
  }

  async function persistAccountCopy(
    itinerary: LocalItinerary,
    client: NonNullable<typeof supabase>,
    userId: string,
  ) {
    await saveAccountItinerary(client, userId, itinerary);
    setAccountSavedSnapshot({ userId, itinerary });
  }

  async function saveCurrentTripToAccount() {
    const tripToSave = trip;
    const session = shared.session;
    if (!tripToSave) return;
    if (!supabase || !session) {
      setPlanningNotice('Sign in to save this itinerary to your account.');
      setRevealedTripId(undefined);
      setAccountOpen(true);
      return;
    }
    if (offline || savingToAccount) return;

    setSavingToAccount(true);
    setPlanningError(null);
    try {
      await persistAccountCopy(tripToSave, supabase, session.user.id);
      setPlanningNotice('Itinerary saved to your account.');
    } catch (error) {
      console.error('Pear could not save the itinerary to Supabase.', error);
      setPlanningError('Could not save to your account. Please try again.');
    } finally {
      setSavingToAccount(false);
    }
  }

  async function refreshAccountItineraries() {
    const client = supabase;
    const session = shared.session;
    if (!client || !session || deletingAccountItineraryId) return;
    if (offline) {
      setAccountItinerariesError(
        'Connect to the internet to refresh your saved trips.',
      );
      return;
    }

    const requestId = ++accountItinerariesRequest.current;
    const userId = session.user.id;
    setLoadingAccountItineraries(true);
    setAccountItinerariesError(null);
    try {
      const saved = await listAccountItineraries(client, userId);
      if (
        requestId !== accountItinerariesRequest.current ||
        shared.session?.user.id !== userId
      ) {
        return;
      }
      setAccountItineraries(saved);
      setAccountItinerariesUserId(userId);
    } catch (error) {
      if (
        requestId !== accountItinerariesRequest.current ||
        shared.session?.user.id !== userId
      ) {
        return;
      }
      console.error('Pear could not load account itineraries.', error);
      setAccountItinerariesError(
        'Could not load your saved trips. Please try again.',
      );
    } finally {
      if (requestId === accountItinerariesRequest.current) {
        setLoadingAccountItineraries(false);
      }
    }
  }

  async function deleteSavedAccountItinerary(saved: SavedAccountItinerary) {
    const client = supabase;
    const session = shared.session;
    if (!client || !session || offline || deletingAccountItineraryId) return;
    const userId = session.user.id;
    setDeletingAccountItineraryId(saved.itinerary.id);
    setAccountItinerariesError(null);
    try {
      await deleteAccountItinerary(client, userId, saved.itinerary.id);
      if (shared.session?.user.id !== userId) return;
      setAccountItineraries((current) =>
        current.filter(({ itinerary }) => itinerary.id !== saved.itinerary.id),
      );
      setAccountSavedSnapshot((current) =>
        current?.userId === userId &&
        current.itinerary.id === saved.itinerary.id
          ? null
          : current,
      );
      return true;
    } catch (error) {
      if (shared.session?.user.id !== userId) return;
      console.error(
        'Pear could not delete the saved account itinerary.',
        error,
      );
      setAccountItinerariesError(
        'Could not delete this saved trip. Please try again.',
      );
    } finally {
      setDeletingAccountItineraryId(null);
    }
  }

  async function openSavedAccountItinerary(saved: SavedAccountItinerary) {
    const nextTrip = saved.itinerary;
    if (openingAccountItineraryId) return;

    setOpeningAccountItineraryId(nextTrip.id);
    cancelGeneration();
    liveEditRequest.current?.abort();
    try {
      await saveTrip(nextTrip);
      persistedTrip.current = nextTrip;
      setLocalSave({ trip: nextTrip, status: 'saved' });
      showGeneratedTrip(nextTrip, false);
      if (accountUserId) {
        setAccountSavedSnapshot({ userId: accountUserId, itinerary: nextTrip });
      }
      setAccountOpen(false);
      return true;
    } catch (error) {
      console.error('Pear could not open the saved account itinerary.', error);
      setAccountItinerariesError(
        'Could not open this saved trip on this device. Please try again.',
      );
    } finally {
      setOpeningAccountItineraryId(null);
    }
  }

  function leaveSharedTrip() {
    shared.leave();
    setShareDialogOpen(false);
    setLeaveDialogOpen(false);
    setShowLocalItinerary(Boolean(localTrip));
    setSelectedStopId(null);
    setSwappingStopId(null);
    setPlanningError(null);
    setPlanningNotice(
      localTrip
        ? 'You left the shared trip. You are now viewing your local itinerary.'
        : 'You left the shared trip.',
    );
    setActiveDay(1);
  }

  useEffect(() => () => generationRequest.current?.controller.abort(), []);

  function cancelGeneration() {
    generationRequest.current?.controller.abort();
    generationRequest.current = null;
    setGenerationProgress(undefined);
  }

  function restoreDraft(savedTrip: LocalItinerary) {
    const end = savedTrip.startDate
      ? tripDateAt(savedTrip.startDate, savedTrip.durationDays - 1)
      : undefined;
    setTripDates(
      savedTrip.startDate && end
        ? { start: savedTrip.startDate, end }
        : emptyDates,
    );
    setUndatedDuration(
      savedTrip.startDate ? undefined : savedTrip.durationDays,
    );
    setDiscoveryAnchor(
      'destination' in savedTrip ? savedTrip.destination : nycDestination,
    );
    setUseOfflineCatalog(false);
    setPacing(savedTrip.pacing);
    setSelectedCategories(savedTrip.selectedCategories);
  }

  function resetDraft() {
    setTripDates(emptyDates);
    setUndatedDuration(undefined);
    setDiscoveryAnchor(null);
    setUseOfflineCatalog(false);
    setPacing(null);
    setSelectedCategories([]);
    setEditingPreferences(false);
  }

  function showPlan() {
    cancelGeneration();
    if (hasEditLink) shared.closeLink();
    if (editingPreferences) resetDraft();
    setAccountOpen(false);
    setRevealedTripId(undefined);
    setShowLocalItinerary(false);
    setExplore((current) => (current === 'open' ? 'collapsed' : current));
    setPlanningError(null);
    setPlanningNotice('');
    setSelectedStopId(null);
    setSwappingStopId(null);
    window.scrollTo(0, 0);
  }

  function startNewTrip() {
    showPlan();
    setExplore('unopened');
    resetDraft();
  }

  function editTripPreferences() {
    if (!trip) return;
    showPlan();
    setExplore('unopened');
    restoreDraft(trip);
    setEditingPreferences(true);
  }

  function showItinerary() {
    cancelGeneration();
    setAccountOpen(false);
    setShowLocalItinerary(true);
    setExplore('unopened');
    setPlanningError(null);
  }

  function openExplore() {
    cancelGeneration();
    if (trip && viewingItinerary) {
      if (accountOpen) {
        showPlan();
        setExplore('open');
      } else {
        addStopSlideoutRef.current?.open();
      }
      return;
    }
    setAccountOpen(false);
    setExplore('open');
  }

  function showGeneratedTrip(nextTrip: LocalItinerary, reveal = true) {
    if (hasEditLink) shared.leave();
    setShareDialogOpen(false);
    setLeaveDialogOpen(false);
    setLocalTrip(nextTrip);
    setRevealedTripId(reveal ? nextTrip.id : undefined);
    resetDraft();
    setShowLocalItinerary(true);
    setExplore('unopened');
    setSelectedStopId(null);
    setPlanningError(null);
    setPlanningNotice('');
    setActiveDay(1);
    setSwappingStopId(null);
    window.scrollTo(0, 0);
  }

  async function persistGeneratedTrip(candidate: LocalItinerary) {
    if (generatedSaveLock.current) return;
    generatedSaveLock.current = true;
    setSavingGenerated(true);
    try {
      await saveTrip(candidate);
      persistedTrip.current = candidate;
      setLocalSave({ trip: candidate, status: 'saved' });
      showGeneratedTrip(candidate, !planningSelected);
      setPlanningSelected(false);
    } finally {
      generatedSaveLock.current = false;
      setSavingGenerated(false);
    }
  }

  function finishGeneration(nextTrip: LocalItinerary, startDate?: string) {
    const candidate = startDate ? { ...nextTrip, startDate } : nextTrip;
    if (localTrip) {
      setConfirmation({ kind: 'replace', existing: localTrip, candidate });
      return;
    }
    showGeneratedTrip(candidate);
  }

  function closeConfirmation() {
    setConfirmation(null);
    setConfirmationError(null);
    setReplacementSignIn(false);
  }

  async function confirmTripAction() {
    if (!confirmation || confirmationLock.current) return;
    confirmationLock.current = true;
    setConfirmationBusy(true);
    setConfirmationError(null);
    try {
      if (
        confirmation.kind !== 'replace' &&
        shared.session?.user.id !== confirmation.userId
      ) {
        setConfirmationError('Your account changed. Cancel and try again.');
        return;
      }
      if (
        confirmation.kind !== 'delete' &&
        localTrip !== confirmation.existing
      ) {
        setConfirmationError(
          'The current itinerary changed. Cancel and try again.',
        );
        return;
      }
      if (confirmation.kind === 'replace') {
        await persistGeneratedTrip(confirmation.candidate);
      } else if (confirmation.kind === 'open') {
        if (!(await openSavedAccountItinerary(confirmation.saved)))
          throw new Error(
            'Could not open this saved trip on this device. Try again.',
          );
      } else if (!(await deleteSavedAccountItinerary(confirmation.saved))) {
        throw new Error('Could not delete this saved trip. Try again.');
      }
      closeConfirmation();
    } catch (error) {
      setConfirmationError(
        confirmation.kind === 'replace'
          ? 'Pear could not save the new itinerary. Try again.'
          : error instanceof Error
            ? error.message
            : 'Could not update your saved trip. Try again.',
      );
    } finally {
      confirmationLock.current = false;
      setConfirmationBusy(false);
    }
  }

  async function saveReplacementCopy() {
    if (
      confirmation?.kind !== 'replace' ||
      !supabase ||
      !shared.session ||
      offline ||
      confirmationLock.current ||
      confirmation.existing !== localTrip
    )
      return;
    confirmationLock.current = true;
    setConfirmationBusy(true);
    setConfirmationError(null);
    try {
      await persistAccountCopy(
        confirmation.existing,
        supabase,
        shared.session.user.id,
      );
    } catch {
      setConfirmationError(
        'Could not save the existing trip to your account. Try again.',
      );
    } finally {
      confirmationLock.current = false;
      setConfirmationBusy(false);
    }
  }

  const generationContext = () => ({
    hoursByVenue: catalog?.planningHoursByVenue,
    policy: ACTIVE_PLANNING_POLICY,
    tripId: `trip-${createIdSuffix()}`,
    timestamp: new Date().toISOString(),
  });

  const canShorten = Boolean(plannedDuration && plannedDuration > 1);
  const scheduleRecovery = [
    'Change your interests',
    canShorten && 'choose fewer days',
    pacing !== 'Relaxed' && 'choose a more relaxed pace',
  ].filter(Boolean);
  const recoveryMessage = `${new Intl.ListFormat('en', {
    type: 'disjunction',
  }).format(
    scheduleRecovery.filter((choice): choice is string => Boolean(choice)),
  )}.`;

  function beginGeneration(progress: GenerationProgress) {
    const controller = new AbortController();
    generationRequest.current = { source: progress.source, controller };
    setGenerationProgress(progress);
    setGenerationNeedsInterests(false);
    void loadTimelinePlanner().catch(() => {});
    setPlanningError(null);
    setPlanningNotice('');
    return controller;
  }

  function endGeneration(controller: AbortController) {
    if (generationRequest.current?.controller === controller) {
      generationRequest.current = null;
      setGenerationProgress(undefined);
    }
  }

  const generate = async () => {
    if (
      !catalog ||
      confirmation ||
      generatedSaveLock.current ||
      generationRequest.current ||
      !plannedDuration ||
      !pacing ||
      !selectedCategories.length
    )
      return;
    const controller = beginGeneration({ source: 'curated' });
    try {
      await beforeLocalPlanning();
      if (controller.signal.aborted) return;
      finishGeneration(
        generateTrip(
          catalog.venues,
          plannedDuration,
          pacing,
          selectedCategories,
          generationContext(),
        ),
        datedDuration ? tripDates.start : undefined,
      );
    } catch (error) {
      console.error('Pear could not generate the itinerary.', error);
      setGenerationNeedsInterests(true);
      setPlanningError(
        `The offline NYC catalog could not fill this itinerary. ${recoveryMessage}`,
      );
    } finally {
      endGeneration(controller);
    }
  };

  const worldwideDestination =
    discoveryAnchor && !isInManhattan(discoveryAnchor) ? discoveryAnchor : null;
  const liveDisabledReason = offline
    ? 'Live generation requires a connection. The offline NYC catalog is available below.'
    : !import.meta.env.VITE_GEOAPIFY_API_KEY?.trim()
      ? 'Live search is unavailable because the provider is not configured.'
      : worldwideDestination && !worldwideDestination.countryCode
        ? 'Choose a verified destination from the location suggestions.'
        : discoveryAnchor && !worldwideDestination && !catalog
          ? 'The Manhattan planner needs the local catalog.'
          : undefined;

  async function generateLive() {
    if (
      generationRequest.current ||
      liveDisabledReason ||
      confirmation ||
      generatedSaveLock.current ||
      !plannedDuration ||
      !discoveryAnchor ||
      !pacing ||
      !selectedCategories.length
    )
      return;
    const controller = beginGeneration({ source: 'live', stage: 'searching' });
    const context = generationContext();
    const reportStage = (
      stage: Extract<GenerationProgress, { source: 'live' }>['stage'],
    ) => {
      if (!controller.signal.aborted)
        setGenerationProgress({ source: 'live', stage });
    };
    try {
      if (worldwideDestination?.countryCode) {
        const result = await generateWorldwideTrip(
          geoapifyDiscovery,
          {
            destination: {
              ...worldwideDestination,
              countryCode: worldwideDestination.countryCode,
            },
            anchor: worldwideDestination,
            startDate: datedDuration ? tripDates.start : undefined,
            duration: plannedDuration,
            pace: pacing,
            interests: selectedCategories,
            onProgress: ({ stage }) => reportStage(stage),
            knownVenues:
              worldwideAutomatic?.destination.id === worldwideDestination.id
                ? worldwideAutomatic.days.flatMap((day) =>
                    day.stops.map((stop) => stop.venue),
                  )
                : undefined,
          },
          controller.signal,
          context,
        );
        if (controller.signal.aborted || result.kind === 'aborted') return;
        if (result.kind === 'generated') {
          finishGeneration(result.trip);
        } else {
          const reasons = {
            'missing-key':
              'Live search is not configured. You can still plan NYC with the curated catalog.',
            unauthorized:
              'Geoapify rejected the site’s key. Try the curated NYC planner.',
            'rate-limited': rateLimitMessage(result.measurements.retryAt),
            'timed-out': 'The venue provider timed out. Retry the search.',
            'generation-timeout': `The itinerary could not be completed in the time allowed. ${recoveryMessage}`,
            'partial-provider-failure':
              'Some venue requests failed and the results received could not fill this itinerary. Retry the search for missing results.',
            'credit-limit': `The live search reached its request budget. ${recoveryMessage}`,
            unavailable:
              'Live venue data is unavailable. Check your connection and try again.',
            'invalid-destination':
              'Choose a verified destination and valid dates, then try again.',
            'insufficient-coverage': `There were too few nearby activities or restaurants for a complete trip. ${recoveryMessage}`,
            'missing-hours': datedDuration
              ? `Too few nearby places had usable reported hours for these dates. Try other dates.`
              : 'Too few nearby places had hours that work every day of the week. Select travel dates to check availability for those weekdays.',
            infeasible: `The available venues could not fit the meal windows, travel limits, and pace together. ${recoveryMessage}`,
            'search-limit': `The planner reached its search limit. ${recoveryMessage}`,
          };
          const alternatives = [
            'insufficient-coverage',
            'missing-hours',
            'infeasible',
            'search-limit',
            'credit-limit',
            'partial-provider-failure',
            'generation-timeout',
          ];
          setGenerationNeedsInterests(
            [
              'insufficient-coverage',
              'infeasible',
              'search-limit',
              'credit-limit',
            ].includes(result.kind),
          );
          setPlanningError(
            `${reasons[result.kind]}${alternatives.includes(result.kind) ? ' You can also build a trip manually from selected places under Other ways to plan.' : ''}`,
          );
        }
        return;
      }
      if (!catalog) return;
      const pool = await prepareLiveCandidates(
        geoapifyDiscovery,
        discoveryAnchor,
        selectedCategories,
        catalog.venues,
        controller.signal,
        datedDuration
          ? { startDate: tripDates.start, duration: plannedDuration }
          : undefined,
        () => reportStage('checking-hours'),
      );
      if (controller.signal.aborted || pool.kind === 'aborted') return;
      reportStage(
        pool.kind === 'ready' && pool.venues.length
          ? 'building'
          : 'curated-fallback',
      );
      const result = generateFromLivePool(
        catalog.venues,
        pool.kind === 'ready' ? pool.venues : [],
        plannedDuration,
        pacing,
        selectedCategories,
        context,
        datedDuration ? tripDates.start : undefined,
      );
      if (!result.trip) {
        setGenerationNeedsInterests(true);
        const lookupFailure =
          pool.kind === 'rate-limited'
            ? rateLimitMessage(pool.retryAt)
            : 'Live venue lookup could not finish.';
        const failure =
          pool.kind === 'ready'
            ? 'The available live and offline NYC places could not fill this itinerary.'
            : `${lookupFailure} The offline NYC catalog could not fill this itinerary.`;
        setPlanningError(`${failure} ${recoveryMessage}`);
        return;
      }
      finishGeneration(
        result.trip,
        datedDuration ? tripDates.start : undefined,
      );
    } catch {
      if (!controller.signal.aborted)
        setPlanningError(
          'Pear could not finish generating this itinerary. Try again.',
        );
    } finally {
      endGeneration(controller);
    }
  }

  async function buildSelectedTrip(
    destination: LocationSuggestion,
    rows: readonly PlannedPlace[],
    duration: TripState['durationDays'],
  ) {
    let verified = destination;
    if (!verified.countryCode && !offline) {
      const result = await geoapifyDiscovery.reverseLocation(destination);
      if (result.kind === 'results' && result.suggestions[0]) {
        const match = result.suggestions[0];
        verified = {
          ...destination,
          countryCode: match.countryCode,
          country: destination.country ?? match.country,
          city: destination.city ?? match.city,
          region: destination.region ?? match.region,
          timeZone: destination.timeZone ?? match.timeZone,
        };
      }
    }
    if (!verified.countryCode)
      throw new Error(
        'Pear could not verify the destination country. Search for the city by name and select the places under that destination.',
      );
    return createSelectedItinerary(
      { ...verified, countryCode: verified.countryCode },
      rows,
      duration,
      `selected-${createIdSuffix()}`,
      new Date().toISOString(),
      catalog ?? undefined,
    );
  }

  async function saveSelectedTrip(candidate: SelectedItinerary) {
    const nextTrip = { ...candidate, lastUpdated: new Date().toISOString() };
    if (localTrip) {
      setConfirmation({
        kind: 'replace',
        existing: localTrip,
        candidate: nextTrip,
      });
      return;
    }
    await persistGeneratedTrip(nextTrip);
  }

  function optionsForStops(
    stops: ScheduledStop[],
    dayNumber: number,
  ): ScheduleOptions {
    const dayStops =
      trip?.days.find((day) => day.dayNumber === dayNumber)?.stops ?? [];
    const availability = [...dayStops, ...stops]
      .filter((stop) => isLiveVenue(stop.venue))
      .map(({ venue }) => [
        venue.id,
        reportedAvailability(venue, trip?.startDate, dayNumber) ??
          getManualVenueAvailability(venue),
      ]);
    return {
      ...manualOptions,
      manualAvailability: {
        ...manualAvailability,
        ...Object.fromEntries(availability),
      },
    };
  }

  const selectLiveVenue = useCallback(
    async (
      venue: Venue,
      dayNumber: number | undefined,
      select: (venue: Venue, day?: number) => boolean,
    ) => {
      if (!trip) return false;
      const requiresReportedHours =
        worldwideAutomatic || (trip.startDate && !('destination' in trip));
      if (!requiresReportedHours || !isLiveVenue(venue))
        return select(venue, dayNumber);
      if (freshReportedHours(venue)) return select(venue, dayNumber);
      const known = trip.days
        .flatMap((day) => day.stops)
        .find(
          (stop) => stop.venueId === venue.id && freshReportedHours(stop.venue),
        );
      if (known)
        return select({ ...known.venue, category: venue.category }, dayNumber);
      if (offline) return select(venue, dayNumber);
      liveEditRequest.current?.abort();
      const controller = new AbortController();
      liveEditRequest.current = controller;
      const hours = await geoapifyDiscovery.placeHours(
        venue.id.slice('geoapify:'.length),
        controller.signal,
      );
      if (controller.signal.aborted) return false;
      const detailedVenue =
        hours.kind === 'details' && hours.description
          ? { ...venue, description: hours.description }
          : venue;
      const verified =
        hours.kind === 'details'
          ? withReportedOpeningHours(
              detailedVenue,
              hours.openingHours,
              hours.hoursExpireAt,
              hours.description,
            )
          : undefined;
      return select(verified ?? detailedVenue, dayNumber);
    },
    [trip, worldwideAutomatic, offline],
  );

  function applyDay(
    dayNumber: number,
    edit: () => DaySchedule,
    transportation = trip?.transportation,
  ): string | undefined {
    if (!trip) return editFailureMessage;
    if (hasEditLink && offline)
      return 'Reconnect to the internet to edit this shared trip.';
    try {
      const recalculatedDay = edit();
      const days = trip.days.map((day) =>
        day.dayNumber === dayNumber ? recalculatedDay : day,
      );
      const changes = {
        days,
        transportation: retainTransportation(days, transportation),
        lastUpdated: new Date().toISOString(),
      };
      if (hasEditLink) {
        if (!shared.commit({ ...trip, ...changes }))
          return 'Wait for the current shared edit to finish saving.';
      } else {
        setLocalTrip({ ...trip, ...changes });
        setPlanningNotice('Your itinerary has been updated.');
      }
      setPlanningError(null);
      setSelectedStopId(null);
    } catch (error) {
      return error instanceof Error ? error.message : editFailureMessage;
    }
  }

  const updateStops = (nextStops: ScheduledStop[]) => {
    if (!trip || !activeSchedule) return false;
    const day = activeSchedule.dayNumber;
    const options = transportScheduleOptions(
      optionsForStops(nextStops, day),
      trip.transportation,
      day,
    );
    const error = applyDay(day, () =>
      recalculateEditedDay(trip, day, nextStops, options, 'prefer'),
    );
    if (error) setPlanningError(error);
    return !error;
  };

  const changeTransport = (
    from: ScheduledStop,
    to: ScheduledStop,
    choice: TransportChoice,
  ) => {
    if (!trip || !activeSchedule)
      return 'These stops have changed. Choose a current route.';
    const index = activeSchedule.stops.indexOf(from);
    if (index < 0 || activeSchedule.stops[index + 1] !== to)
      return 'These stops have changed. Choose a current route.';

    const day = activeSchedule.dayNumber;
    const key = transportLegKey(from.venue, to.venue, day);
    const transportation = { ...trip.transportation };
    const legacyChoice = transportChoiceFor(
      transportation,
      from.venue,
      to.venue,
    );
    if (
      choice.mode === 'walk' &&
      choice.minutes === undefined &&
      !legacyChoice
    ) {
      delete transportation[key];
    } else {
      // A scoped walk overrides a legacy choice without changing other days.
      transportation[key] = choice;
    }
    return applyDay(
      day,
      () =>
        recalculateTransportationDay(
          activeSchedule,
          transportation,
          optionsForStops([], day),
          index + 1,
        ),
      transportation,
    );
  };

  function proposedMove(index: number, direction: -1 | 1) {
    if (!activeSchedule || !trip) return { error: editFailureMessage };
    if (hasEditLink && offline)
      return { error: 'Reconnect to the internet to edit this shared trip.' };
    const { stops, dayNumber } = activeSchedule;
    const exact = stops[index].isMealSlot;
    let nextIndex = index + direction;
    if (!exact) while (stops[nextIndex]?.isMealSlot) nextIndex += direction;
    const next = stops[nextIndex];
    if (!next)
      return {
        error:
          direction < 0
            ? 'There is no earlier stop to move past.'
            : 'There is no later stop to move past.',
      };
    if (exact && next.isMealSlot)
      return { error: 'Lunch must stay before dinner.' };
    const nextStops = [...stops];
    [nextStops[index], nextStops[nextIndex]] = [next, nextStops[index]];
    const options = transportScheduleOptions(
      optionsForStops(nextStops, dayNumber),
      trip.transportation,
      dayNumber,
    );
    try {
      return {
        schedule: recalculateEditedDay(
          trip,
          dayNumber,
          nextStops,
          options,
          exact ? 'exact' : 'prefer',
        ),
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : editFailureMessage,
      };
    }
  }

  function moveStop(index: number, direction: -1 | 1) {
    const { schedule, error } = proposedMove(index, direction);
    const failure = schedule
      ? applyDay(schedule.dayNumber, () => schedule)
      : error;
    if (failure) setPlanningError(failure);
    return !failure;
  }

  const addVenue = (venue: Venue, dayNumber = activeSchedule?.dayNumber) => {
    if (!trip || dayNumber === undefined) return false;
    const stop = draftStop(
      venue,
      dayNumber,
      `${venue.id}-day-${dayNumber}-manual-${createIdSuffix()}`,
    );
    const options = transportScheduleOptions(
      optionsForStops([stop], dayNumber),
      trip.transportation,
      dayNumber,
    );
    const error = applyDay(dayNumber, () =>
      insertSelectedVenue(trip, dayNumber, stop, options),
    );
    if (error) setPlanningError(error);
    return !error;
  };

  function resolvePlace(place: DiscoveryPlace, category: Category) {
    const compatible =
      trip && 'destination' in trip
        ? fitsDestination(trip.destination, place)
        : isInNewYorkCity(place);
    if (!compatible) return;
    const venue = normalizeDiscoveredVenue(
      place,
      category,
      worldwideAutomatic ? [] : (catalog?.venues ?? []),
    );
    if (venue && worldwideAutomatic && place.hoursExpireAt)
      return (
        withReportedOpeningHours(
          venue,
          place.openingHours ?? null,
          place.hoursExpireAt,
        ) ?? venue
      );
    return venue;
  }

  const removeStop = (index: number) => {
    if (!activeSchedule) return;
    updateStops(
      activeSchedule.stops.filter((_, stopIndex) => stopIndex !== index),
    );
  };

  const activeSwapStop = activeSchedule?.stops[swapIndex];
  const existingStopIds = new Set(existingStops.map((stop) => stop.venueId));

  const alternativeVenues =
    catalog && activeSwapStop && trip && !('destination' in trip)
      ? catalog.venues.filter(
          (venue) =>
            (!activeSwapStop.isMealSlot || venue.category === 'Food') &&
            !existingStopIds.has(venue.id),
        )
      : [];

  const handleSelectAlternative = (newVenue: Venue) => {
    if (
      !activeSwapStop ||
      !activeSchedule ||
      (activeSwapStop.isMealSlot && newVenue.category !== 'Food') ||
      existingStops.some((stop) => sameVenue(stop.venue, newVenue))
    )
      return false;
    const nextStops = [...activeSchedule.stops];
    nextStops[swapIndex] = {
      ...activeSwapStop,
      venueId: newVenue.id,
      venue: activeSwapStop.isMealSlot
        ? {
            ...newVenue,
            dwellTimeMinutes: activeSwapStop.venue.dwellTimeMinutes,
          }
        : newVenue,
    };
    if (!updateStops(nextStops)) return false;
    setSwappingStopId(null);
    return true;
  };

  if (isInitializing) {
    return (
      <div className={offline ? 'app-shell has-offline-banner' : 'app-shell'}>
        {offline && (
          <div className="offline-banner">
            <WifiOff size={16} /> You are offline. Your itineraries remain
            accessible.
          </div>
        )}
        <header className="topbar">
          <PearBrand />
        </header>
        <p className="workspace-width setup-help" role="status">
          Opening Pear and checking for saved trips…
        </p>
      </div>
    );
  }

  const showSetup =
    !accountOpen && !hasEditLink && (!trip || !viewingItinerary);
  const app = (
    <div
      inert={savingGenerated}
      className={offline ? 'app-shell has-offline-banner' : 'app-shell'}
    >
      {catalogError && (
        <div className="error-banner" role="alert">
          {catalogError}{' '}
          <button
            type="button"
            onClick={() => {
              setCatalogError(null);
              setCatalogAttempt((attempt) => attempt + 1);
            }}
          >
            Retry catalog
          </button>
        </div>
      )}
      {planningError && !activeSwapStop && !showSetup && (
        <div className="error-banner" role="alert">
          {planningError}
        </div>
      )}
      {planningNotice && !planningNotice.startsWith('Welcome,') && (
        <div className="planning-toast" role="status" aria-live="polite">
          {planningNotice}
        </div>
      )}
      {trip &&
        (catalog || worldwideAutomatic) &&
        trip.days.some(
          (day) =>
            !validateSavedSchedule(
              day,
              transportScheduleOptions(
                optionsForStops([], day.dayNumber),
                trip.transportation,
                day.dayNumber,
              ),
            ),
        ) && (
          <div className="error-banner" role="status">
            This saved itinerary needs attention. Your stops are preserved; edit
            a stop or start a new trip to refresh the schedule.
          </div>
        )}
      {offline && (
        <div className="offline-banner">
          <WifiOff size={16} /> You are offline. Your itineraries remain
          accessible.
        </div>
      )}
      {storageError && (
        <div className="error-banner" role="alert">
          <AlertCircle size={16} />
          <span>{storageError}</span>
          <button
            type="button"
            onClick={() => setStorageError(null)}
            aria-label="Dismiss alert"
            style={{
              marginLeft: 'auto',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'inherit',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}
      {trip && hasEditLink && (shared.error || shared.saveError) && (
        <div className="error-banner" role="alert">
          {shared.error || shared.saveError}
          {shared.error && <button onClick={shared.retry}>Try again</button>}
        </div>
      )}
      <AppHeader
        view={
          accountOpen
            ? 'account'
            : hasEditLink && !trip
              ? 'shared'
              : showSetup
                ? explore === 'open'
                  ? 'explore'
                  : 'plan'
                : 'itinerary'
        }
        hasTrip={Boolean(trip)}
        signedIn={Boolean(shared.session)}
        onPlan={showPlan}
        onItinerary={showItinerary}
        onExplore={openExplore}
        onAccount={() => {
          cancelGeneration();
          const opening = !accountOpen;
          if (opening) setRevealedTripId(undefined);
          setAccountOpen(opening);
          if (opening) void refreshAccountItineraries();
        }}
      />

      {accountOpen ? (
        <main className="mx-auto mt-8 grid w-[calc(100%-2rem)] max-w-2xl gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <h1 className="editorial-heading">Your Pear account</h1>
            <p className="mt-2 text-slate-700">
              {shared.session
                ? 'Your account and saved itineraries.'
                : 'Create an account or sign in with Supabase.'}
            </p>
          </div>
          {shared.session && (
            <section
              className="grid gap-3 border-t border-slate-200 pt-4"
              aria-labelledby="account-saved-trips-heading"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="account-saved-trips-heading"
                  className="text-lg font-bold text-slate-900"
                >
                  Saved trips
                </h2>
                <button
                  type="button"
                  className="ghost-button"
                  disabled={
                    offline ||
                    loadingAccountItineraries ||
                    deletingAccountItineraryId !== null
                  }
                  onClick={() => void refreshAccountItineraries()}
                >
                  {loadingAccountItineraries ? 'Refreshing…' : 'Refresh'}
                </button>
              </div>
              {offline && accountItinerariesUserId !== accountUserId && (
                <p role="status" className="text-sm text-slate-700">
                  Connect to the internet to load your account-saved trips.
                </p>
              )}
              {offline && accountItinerariesUserId === accountUserId && (
                <p role="status" className="text-sm text-slate-700">
                  Offline — showing trips loaded previously.
                </p>
              )}
              {accountItinerariesError && (
                <p role="alert" className="text-sm text-red-800">
                  {accountItinerariesError}
                </p>
              )}
              {loadingAccountItineraries &&
                accountItinerariesUserId !== accountUserId && (
                  <p role="status" className="text-sm text-slate-700">
                    Loading saved trips…
                  </p>
                )}
              {accountItinerariesUserId === accountUserId &&
                accountItineraries.length > 0 && (
                  <ul className="grid gap-2">
                    {accountItineraries.map((saved) => (
                      <li
                        key={saved.itinerary.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                      >
                        <div className="min-w-0">
                          <h3 className="font-semibold text-slate-900">
                            {saved.itinerary.city}
                          </h3>
                          <p className="text-sm text-slate-700">
                            {saved.itinerary.durationDays}{' '}
                            {saved.itinerary.durationDays === 1
                              ? 'day'
                              : 'days'}
                            {' · Saved '}
                            {new Date(saved.updatedAt).toLocaleDateString()}
                          </p>
                        </div>
                        <div className="account-trip-actions">
                          <button
                            type="button"
                            className="primary-button compact"
                            disabled={
                              openingAccountItineraryId !== null ||
                              deletingAccountItineraryId !== null
                            }
                            onClick={() => {
                              if (!accountUserId) return;
                              if (
                                localTrip &&
                                JSON.stringify(localTrip) !==
                                  JSON.stringify(saved.itinerary)
                              )
                                setConfirmation({
                                  kind: 'open',
                                  existing: localTrip,
                                  saved,
                                  userId: accountUserId,
                                });
                              else void openSavedAccountItinerary(saved);
                            }}
                          >
                            {openingAccountItineraryId === saved.itinerary.id
                              ? 'Opening…'
                              : 'Open'}
                          </button>
                          <ActionMenu
                            label={`Actions for ${saved.itinerary.city}`}
                          >
                            <button
                              type="button"
                              className="context-destructive"
                              aria-label={`Delete ${saved.itinerary.city} from saved trips`}
                              title="Delete saved trip"
                              disabled={
                                offline ||
                                loadingAccountItineraries ||
                                deletingAccountItineraryId !== null ||
                                openingAccountItineraryId !== null
                              }
                              onClick={() => {
                                if (accountUserId)
                                  setConfirmation({
                                    kind: 'delete',
                                    saved,
                                    userId: accountUserId,
                                  });
                              }}
                            >
                              <Trash2 size={17} aria-hidden="true" /> Delete
                              saved trip
                            </button>
                          </ActionMenu>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              {!offline &&
                !loadingAccountItineraries &&
                !accountItinerariesError &&
                accountItinerariesUserId === accountUserId &&
                accountItineraries.length === 0 && (
                  <p className="text-sm text-slate-700">
                    No trips saved yet. Save an itinerary to add it to your
                    account.
                  </p>
                )}
            </section>
          )}
          {supabase ? (
            <AuthModal client={supabase} session={shared.session} />
          ) : (
            <p role="alert" className="text-red-800">
              Account access is unavailable. Check the Supabase URL and
              publishable key in .env.local, then restart the app.
            </p>
          )}
        </main>
      ) : hasEditLink && !trip ? (
        <SharedTripEntry
          client={supabase}
          session={shared.session}
          authReady={shared.authReady}
          offline={offline}
          error={shared.error}
          onRetry={shared.retry}
          onClose={leaveSharedTrip}
        />
      ) : !trip || !viewingItinerary ? (
        <main
          className="setup-layout workspace-width"
          hidden={explore === 'open'}
        >
          <TripSetupForm
            editingPreferences={editingPreferences}
            resumeTrip={
              localTrip && !editingPreferences ? (
                <ResumeTrip
                  destination={localTrip.city}
                  days={localTrip.durationDays}
                  status={localStatus}
                  onResume={showItinerary}
                />
              ) : undefined
            }
            curatedAvailable={Boolean(catalog)}
            useOfflineCatalog={useOfflineCatalog}
            hasDestination={Boolean(discoveryAnchor)}
            durationDays={plannedDuration}
            tripDates={tripDates}
            pacing={pacing}
            selectedCategories={selectedCategories}
            onDurationChange={(value) => {
              cancelGeneration();
              setPlanningError(null);
              setUndatedDuration(value);
            }}
            onDatesChange={(value) => {
              cancelGeneration();
              setPlanningError(null);
              setTripDates(value);
            }}
            onPacingChange={(value) => {
              cancelGeneration();
              setPlanningError(null);
              setPacing(value);
            }}
            onCategoriesChange={(value) => {
              cancelGeneration();
              setPlanningError(null);
              setSelectedCategories(value);
            }}
            onGenerate={generate}
            onGenerateLive={() => void generateLive()}
            onCancelGeneration={() => {
              cancelGeneration();
              setPlanningNotice('Generation cancelled.');
            }}
            generating={generationProgress?.source}
            generationLabel={
              generationProgress?.source === 'curated'
                ? 'Building your NYC itinerary…'
                : generationProgress?.stage === 'curated-fallback'
                  ? 'Using the offline NYC catalog…'
                  : generationProgress &&
                    generationStages[generationProgress.stage]
            }
            planningError={planningError}
            reviewInterests={generationNeedsInterests}
            destination={
              <NearbyDiscovery
                destinationOnly
                offline={offline}
                offlineDestination={catalog ? nycDestination : undefined}
                onChooseOfflineDestination={() => setUseOfflineCatalog(true)}
                initialAnchor={discoveryAnchor ?? undefined}
                {...selectionProps}
                onGlobeSelectionReady={onGlobeSelectionReady}
                onAnchorChange={(value) => {
                  if (!value || value.id !== discoveryAnchor?.id) {
                    cancelGeneration();
                    setPlanningError(null);
                  }
                  setDiscoveryAnchor(value);
                  setUseOfflineCatalog(false);
                }}
              />
            }
            onExplore={openExplore}
            liveDisabledReason={liveDisabledReason}
          />
          <Suspense
            fallback={
              <div className="workspace-map setup-map-loading" role="status">
                Loading destination map…
              </div>
            }
          >
            {explore !== 'open' && (
              <DestinationMap
                destination={discoveryAnchor}
                offline={offline || useOfflineCatalog}
                onSelectLocation={(location) =>
                  globeSelection.current?.(location)
                }
              />
            )}
          </Suspense>
        </main>
      ) : (
        <Suspense
          fallback={
            <p className="workspace-width setup-help" role="status">
              Opening your itinerary…
            </p>
          }
        >
          <TimelinePlanner
            key={shared.snapshot?.id ?? trip.id}
            trip={trip}
            revealed={trip.id === revealedTripId}
            availabilityByVenue={activeAvailability}
            offline={offline}
            tripActions={
              <div className="trip-actions">
                {hasEditLink ? (
                  <TripSyncStatus hasEditLink status={sharedStatus} />
                ) : (
                  <p role="status" className="trip-local-status">
                    {localStatus === 'Local save failed'
                      ? 'Local save failed. Keep this tab open to retain your changes.'
                      : localStatus}
                  </p>
                )}
                <div className="trip-action-buttons">
                  {!hasEditLink && localStatus === 'Local save failed' && (
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => {
                        setLocalSave(undefined);
                        setLocalSaveAttempt((attempt) => attempt + 1);
                      }}
                    >
                      Retry local save
                    </button>
                  )}
                  <button
                    type="button"
                    className="ghost-button"
                    disabled={offline || savingToAccount || accountTripIsSaved}
                    title={
                      accountTripIsSaved
                        ? 'Saved to your account'
                        : shared.session
                          ? 'Save a copy to your account'
                          : 'Sign in to save to your account'
                    }
                    onClick={() => void saveCurrentTripToAccount()}
                  >
                    {accountTripIsSaved ? (
                      <>
                        <Check size={14} aria-hidden="true" />
                        <span>Saved to account</span>
                      </>
                    ) : (
                      <>
                        <Bookmark size={14} aria-hidden="true" />
                        <span>
                          {savingToAccount
                            ? 'Saving to account…'
                            : 'Save to account'}
                        </span>
                      </>
                    )}
                  </button>
                  <ShareTripButton onClick={openShareDialog} />
                  <ActionMenu label="Trip actions">
                    <button type="button" onClick={startNewTrip}>
                      <Plus size={15} aria-hidden="true" /> New trip
                    </button>
                    <button type="button" onClick={editTripPreferences}>
                      Edit trip preferences
                    </button>
                    {hasEditLink && (
                      <button
                        type="button"
                        onClick={() => setLeaveDialogOpen(true)}
                      >
                        <LogOut size={15} aria-hidden="true" /> Leave shared
                        trip
                      </button>
                    )}
                  </ActionMenu>
                </div>
              </div>
            }
            activeDay={activeSchedule?.dayNumber ?? activeDay}
            activeSchedule={activeSchedule}
            onDayChange={(day) => {
              setActiveDay(day);
              setSwappingStopId(null);
            }}
            onSelectStop={(stop) => setSelectedStopId(stop.id)}
            onMoveStop={moveStop}
            moveUnavailable={(index, direction) =>
              proposedMove(index, direction).error
            }
            onRemoveStop={removeStop}
            onChangeTransport={changeTransport}
            onSwapStop={(index) => {
              setPlanningError(null);
              setSwappingStopId(activeSchedule?.stops[index]?.id ?? null);
            }}
            nearbyDiscovery={
              <NearbyDiscovery
                className="nearby-discovery--slideout"
                offline={offline}
                searchOnOpen
                {...selectionProps}
                initialAnchor={
                  'destination' in trip
                    ? trip.destination
                    : lastActiveVenue
                      ? { ...lastActiveVenue, label: lastActiveVenue.name }
                      : (discoveryAnchor ?? undefined)
                }
                action={{
                  label: 'Add',
                  error: planningError,
                  dayNumbers: trip.days.map((day) => day.dayNumber),
                  activeDay: activeSchedule?.dayNumber,
                  resolve: resolvePlace,
                  availability: (venue) =>
                    worldwideAutomatic
                      ? undefined
                      : activeAvailability?.[venue.id],
                  select: (venue, day) => selectLiveVenue(venue, day, addVenue),
                }}
              />
            }
            addStopSlideoutRef={addStopSlideoutRef}
          />
        </Suspense>
      )}
      {showSetup && explore !== 'unopened' && (
        <div
          id="explore-places"
          hidden={explore !== 'open'}
          className="workspace-width explore-workspace"
        >
          <h1 className="editorial-heading">Explore places</h1>
          <NearbyDiscovery
            key={trip?.id ?? 'setup'}
            offline={offline}
            searchOnOpen={explore === 'open'}
            {...selectionProps}
            initialAnchor={discoveryAnchor ?? undefined}
          />
        </div>
      )}
      {planningSelected && (
        <SelectedTripDraft
          selections={selectedPlaces}
          build={buildSelectedTrip}
          save={saveSelectedTrip}
          close={() => setPlanningSelected(false)}
        />
      )}
      {shareDialogOpen && trip && (
        <ShareTripDialog
          client={supabase}
          session={shared.session}
          authReady={shared.authReady}
          offline={offline}
          busy={creatingShare}
          error={shareError}
          link={shared.snapshot ? sharedTripUrl(shared.snapshot.id) : null}
          status={sharedStatus}
          onCreate={() => void shareLocalTrip()}
          onClose={() => {
            if (!creatingShare) setShareDialogOpen(false);
          }}
        />
      )}
      {leaveDialogOpen && hasEditLink && trip && (
        <LeaveSharedTripDialog
          isHost={shared.isHost}
          offline={offline}
          canSaveCopy={Boolean(supabase && shared.session)}
          isSavedToAccount={accountTripIsSaved}
          savingCopy={savingToAccount}
          onSaveCopy={() => void saveCurrentTripToAccount()}
          onConfirmLeave={leaveSharedTrip}
          onClose={() => setLeaveDialogOpen(false)}
        />
      )}
      {selectedStop && (
        <VenueModal
          stop={selectedStop}
          onClose={() => setSelectedStopId(null)}
          availability={
            optionsForStops([], selectedStop.dayNumber).manualAvailability?.[
              selectedStop.venueId
            ]
          }
        />
      )}

      {activeSwapStop && (
        <SwapStopDialog
          stop={activeSwapStop}
          catalogState={
            catalog
              ? null
              : (catalogError ?? 'Loading the local venue catalog…')
          }
          alternatives={alternativeVenues}
          availability={manualAvailability}
          error={planningError}
          onSwap={handleSelectAlternative}
          onClose={() => setSwappingStopId(null)}
        >
          <NearbyDiscovery
            key={activeSwapStop.id}
            className="nearby-discovery--slideout"
            offline={offline}
            initialAnchor={{
              ...activeSwapStop.venue,
              label: activeSwapStop.venue.name,
            }}
            foodOnly={activeSwapStop.isMealSlot}
            {...selectionProps}
            action={{
              label: 'Swap in',
              resolve: resolvePlace,
              availability: (venue) => activeAvailability?.[venue.id],
              select: (venue) =>
                selectLiveVenue(venue, activeDay, handleSelectAlternative),
            }}
          />
        </SwapStopDialog>
      )}
    </div>
  );

  return (
    <>
      {savingGenerated && (
        <p className="planning-notice" role="status">
          Saving your itinerary…
        </p>
      )}
      {app}
      {confirmation && (
        <ConfirmationDialog
          title={
            confirmation.kind === 'replace'
              ? 'Ready for a new adventure?'
              : confirmation.kind === 'open'
                ? 'Open saved trip?'
                : 'Delete saved trip?'
          }
          description={
            confirmation.kind === 'replace'
              ? 'Creating a new trip will replace the current itinerary on this device.'
              : confirmation.kind === 'open'
                ? `Opening ${confirmation.saved.itinerary.city} will replace ${confirmation.existing.city} on this device. The account copy will stay saved.`
                : `Delete ${confirmation.saved.itinerary.city} from your account? This cannot be undone.`
          }
          confirmLabel={
            confirmation.kind === 'replace'
              ? 'Create new trip'
              : confirmation.kind === 'open'
                ? 'Open saved trip'
                : 'Delete saved trip'
          }
          busy={confirmationBusy}
          confirmDisabled={replacementSignIn && !shared.session}
          error={confirmationError}
          onCancel={closeConfirmation}
          onConfirm={() => void confirmTripAction()}
        >
          {confirmation.kind === 'replace' && (
            <div className="mt-4 grid gap-3">
              <div className="flex items-center gap-3 rounded-xl border border-[var(--pear-border)] bg-white p-3">
                <MapPin
                  size={22}
                  className="shrink-0 text-[var(--pear-forest)]"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">{confirmation.existing.city}</p>
                  <p className="text-sm text-[var(--pear-muted)]">
                    {confirmation.existing.durationDays}-day trip · Saved
                    locally
                  </p>
                </div>
              </div>
              {supabase &&
                shared.authReady &&
                !offline &&
                (shared.session ? (
                  accountSavedSnapshot?.userId === shared.session.user.id &&
                  accountSavedSnapshot.itinerary === confirmation.existing ? (
                    <p role="status">Existing trip saved to your account.</p>
                  ) : (
                    <button
                      type="button"
                      className="ghost-button justify-center"
                      disabled={confirmationBusy}
                      onClick={() => void saveReplacementCopy()}
                    >
                      Save existing trip to account
                    </button>
                  )
                ) : replacementSignIn ? (
                  <div className="grid gap-2">
                    <AuthModal client={supabase} session={null} />
                    <button
                      type="button"
                      className="ghost-button justify-self-start"
                      onClick={() => setReplacementSignIn(false)}
                    >
                      Back to replacement options
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="ghost-button justify-center"
                    onClick={() => setReplacementSignIn(true)}
                  >
                    Sign in &amp; save existing trip
                  </button>
                ))}
            </div>
          )}
        </ConfirmationDialog>
      )}
    </>
  );
}

export default App;
