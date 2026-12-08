import { geoapifyDiscovery } from './lib/discovery/geoapify';
import { isInManhattan, isInNewYorkCity } from './lib/discovery/nycBoundary';
import {
  DEFAULT_GENERATION_ANCHOR,
  generateFromLivePool,
  generateWorldwideTrip,
  prepareLiveCandidates,
} from './lib/discovery/prepareGeneration';
import {
  freshReportedHours,
  reportedAvailability,
  withReportedOpeningHours,
} from './lib/discovery/reportedHours';
import type { LocationSuggestion } from './lib/discovery/types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  Check,
  Plus,
  Trash2,
  User,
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
import { buildManualAvailability, formatVenueHour } from './lib/venueFilters';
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
import { TripSetupForm } from './components/onboarding/TripSetupForm';
import {
  LeaveSharedTripDialog,
  SharedTripEntry,
  ShareTripButton,
  ShareTripDialog,
  TripSyncStatus,
} from './components/sharing/TripSharing';
import { TimelinePlanner } from './components/timeline/TimelinePlanner';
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
const logoUrl = `${import.meta.env.BASE_URL}pear-logo.png`;

function createIdSuffix(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function planningMessage(action: 'generate' | 'edit') {
  return action === 'generate'
    ? 'We could not create a complete itinerary with those choices. Try a lighter pace, fewer days, or more interests.'
    : 'That change does not fit the schedule. Try another venue or a different stop order.';
}

function App() {
  const [localTrip, setLocalTrip] = useState<LocalItinerary | null>(null);
  const [planningSelected, setPlanningSelected] = useState(false);
  const [planningReplacement, setPlanningReplacement] = useState(false);
  const [explore, setExplore] = useState<'unopened' | 'open' | 'collapsed'>(
    'unopened',
  );
  const [savingGenerated, setSavingGenerated] = useState(false);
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
  const [planningNotice, setPlanningNotice] = useState('');
  const [undatedDuration, setUndatedDuration] = useState<TripDuration>(2);
  const [tripDates, setTripDates] = useState<TripDateRange>({
    start: '',
    end: '',
  });
  const datedDuration = tripDateDuration(tripDates.start, tripDates.end);
  const plannedDuration =
    tripDates.start || tripDates.end ? datedDuration : undatedDuration;
  const [discoveryAnchor, setDiscoveryAnchor] =
    useState<LocationSuggestion | null>(null);
  const [liveDestinationPending, setLiveDestinationPending] = useState(false);
  const [selectedPlaces, setSelectedPlaces] = useState<SelectedPlace[]>(() =>
    selectedPlacesStore.load(),
  );
  const selectedPlacesChanged = useRef(false);
  const [liveLoading, setLiveLoading] = useState(false);
  const liveRequest = useRef<AbortController | null>(null);
  const liveEditRequest = useRef<AbortController | null>(null);
  const [pacing, setPacing] = useState<PacingStyle>('Moderate');
  const [selectedCategories, setSelectedCategories] = useState<Category[]>([
    'History',
    'Food',
  ]);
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
      cancelLiveGeneration();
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
          setLocalTrip({ ...savedTrip, ...preferences });
          if (savedTrip.startDate) {
            const end = tripDateAt(
              savedTrip.startDate,
              preferences.durationDays - 1,
            );
            if (end) setTripDates({ start: savedTrip.startDate, end });
          } else {
            setUndatedDuration(preferences.durationDays);
          }
          setPacing(preferences.pacing);
          setSelectedCategories(preferences.selectedCategories);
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
      liveRequest.current?.abort();
      liveRequest.current = null;
      setLiveLoading(false);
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
    saveTrip(localTrip).catch((error) => {
      console.error('Pear could not save the current trip.', error);
      setStorageError('Failed to save trip updates to storage.');
    });
  }, [localTrip, isInitializing]);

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
    [trip, activeDay, swappingStopId, planningReplacement, accountOpen],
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

  async function saveCurrentTripToAccount() {
    const tripToSave = trip;
    const session = shared.session;
    if (!tripToSave) return;
    if (!supabase || !session) {
      setPlanningNotice('Sign in to save this itinerary to your account.');
      setAccountOpen(true);
      return;
    }
    if (offline || savingToAccount) return;

    setSavingToAccount(true);
    setPlanningError(null);
    try {
      await saveAccountItinerary(supabase, session.user.id, tripToSave);
      setAccountSavedSnapshot({
        userId: session.user.id,
        itinerary: tripToSave,
      });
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
    if (
      !window.confirm(
        `Delete ${saved.itinerary.city} from your saved trips? This cannot be undone.`,
      )
    )
      return;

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
    if (
      openingAccountItineraryId ||
      (localTrip &&
        JSON.stringify(localTrip) !== JSON.stringify(nextTrip) &&
        !window.confirm(
          `Open ${nextTrip.city} and replace the current trip on this device? The saved copy in your account will remain.`,
        ))
    ) {
      return;
    }

    setOpeningAccountItineraryId(nextTrip.id);
    cancelLiveGeneration();
    liveEditRequest.current?.abort();
    try {
      await saveTrip(nextTrip);
      persistedTrip.current = nextTrip;
      showGeneratedTrip(nextTrip);
      setTripDates(
        nextTrip.startDate
          ? {
              start: nextTrip.startDate,
              end:
                tripDateAt(nextTrip.startDate, nextTrip.durationDays - 1) ?? '',
            }
          : { start: '', end: '' },
      );
      setUndatedDuration(nextTrip.durationDays);
      setPacing(nextTrip.pacing);
      setSelectedCategories(nextTrip.selectedCategories);
      if (hasEditLink) shared.leave();
      if (accountUserId) {
        setAccountSavedSnapshot({ userId: accountUserId, itinerary: nextTrip });
      }
      setAccountOpen(false);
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
    setPlanningReplacement(false);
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

  useEffect(() => () => liveRequest.current?.abort(), []);

  function cancelLiveGeneration() {
    liveRequest.current?.abort();
    liveRequest.current = null;
    setLiveLoading(false);
  }

  function showGeneratedTrip(nextTrip: LocalItinerary) {
    if (hasEditLink) shared.leave();
    setShareDialogOpen(false);
    setLeaveDialogOpen(false);
    setLocalTrip(nextTrip);
    if (!nextTrip.startDate) setUndatedDuration(nextTrip.durationDays);
    setPlanningReplacement(false);
    setExplore('unopened');
    setSelectedStopId(null);
    setPlanningError(null);
    setPlanningNotice('');
    setActiveDay(1);
    setSwappingStopId(null);
    window.scrollTo(0, 0);
  }

  async function saveGeneratedTrip(
    nextTrip: LocalItinerary,
    startDate?: string,
  ) {
    if (
      localTrip &&
      !window.confirm(`Replace your saved itinerary for ${localTrip.city}?`)
    )
      return;
    const candidate = startDate ? { ...nextTrip, startDate } : nextTrip;
    setSavingGenerated(true);
    try {
      await saveTrip(candidate);
      persistedTrip.current = candidate;
      showGeneratedTrip(candidate);
    } catch {
      setPlanningError('Pear could not save the new itinerary. Try again.');
    } finally {
      setSavingGenerated(false);
    }
  }

  const generationContext = () => ({
    hoursByVenue: catalog?.planningHoursByVenue,
    policy: ACTIVE_PLANNING_POLICY,
    tripId: `trip-${createIdSuffix()}`,
    timestamp: new Date().toISOString(),
  });

  const generate = async () => {
    if (!catalog || liveRequest.current || !plannedDuration) return;
    try {
      await saveGeneratedTrip(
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
      setPlanningError(planningMessage('generate'));
    }
  };

  const generationAnchor =
    discoveryAnchor ??
    (planningReplacement && trip && 'destination' in trip
      ? trip.destination
      : null);
  const worldwideDestination =
    generationAnchor && !isInManhattan(generationAnchor)
      ? generationAnchor
      : null;
  const liveDisabledReason = offline
    ? 'Live generation requires an internet connection. You can generate from the curated catalog.'
    : liveDestinationPending ||
        (worldwideDestination && !worldwideDestination.countryCode)
      ? 'Choose a verified destination from the location suggestions.'
      : !worldwideDestination && !catalog
        ? 'The Manhattan planner needs the local catalog.'
        : undefined;

  async function generateLive() {
    if (
      liveRequest.current ||
      liveDisabledReason ||
      !plannedDuration ||
      !selectedCategories.length
    )
      return;
    const controller = new AbortController();
    liveRequest.current = controller;
    setLiveLoading(true);
    setPlanningError(null);
    const context = generationContext();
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
        if (
          controller.signal.aborted ||
          liveRequest.current !== controller ||
          result.kind === 'aborted'
        )
          return;
        if (result.kind === 'generated') {
          await saveGeneratedTrip(result.trip);
        } else {
          const reasons = {
            'missing-key':
              'Live search is not configured. You can still plan NYC with the curated catalog.',
            unauthorized:
              'Geoapify rejected the site’s key. Try the curated NYC planner.',
            'rate-limited':
              result.measurements.retryAt &&
              result.measurements.retryAt > Date.now()
                ? `Geoapify’s request limit was reached. Try again in about ${Math.ceil((result.measurements.retryAt - Date.now()) / 1000)} seconds.`
                : 'Geoapify’s request limit was reached. Try again later.',
            'timed-out': 'The venue provider timed out. Retry the search.',
            'generation-timeout':
              'The itinerary could not be completed in the time allowed. Try fewer days or a lower pace.',
            'partial-provider-failure':
              'Some venue requests failed and the results received could not fill this itinerary. Retry the search for missing results.',
            'credit-limit':
              'The live search reached its request budget. Try fewer days, a lower pace, specific dates, or broader interests.',
            unavailable:
              'Live venue data is unavailable. Check your connection and try again.',
            'invalid-destination':
              'Choose a verified destination and valid dates, then try again.',
            'insufficient-coverage':
              'There were too few nearby activities or restaurants for a complete trip. Try fewer days, a lower pace, or broader interests.',
            'missing-hours': datedDuration
              ? 'Too few nearby places had usable reported hours for these dates. Try other dates, fewer days, or a lower pace.'
              : 'Too few nearby places had hours that work every day of the week. Select travel dates to check availability for those weekdays, or try fewer days or a lower pace.',
            infeasible:
              'The available venues could not fit the meal windows, travel limits, and pace together. Try fewer days or other interests.',
            'search-limit':
              'The planner reached its search limit. Try fewer days or a different pace.',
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
          setPlanningError(
            `${reasons[result.kind]}${alternatives.includes(result.kind) ? ' You can also build a trip manually from selected places under Other ways to plan.' : ''}`,
          );
        }
        return;
      }
      if (!catalog) return;
      const pool = await prepareLiveCandidates(
        geoapifyDiscovery,
        generationAnchor ?? DEFAULT_GENERATION_ANCHOR,
        selectedCategories,
        catalog.venues,
        controller.signal,
        datedDuration
          ? { startDate: tripDates.start, duration: plannedDuration }
          : undefined,
      );
      if (controller.signal.aborted || pool.kind === 'aborted') return;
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
        setPlanningError(
          'A complete itinerary could not be generated from the live or curated candidates. Try fewer days or more interests.',
        );
        return;
      }
      await saveGeneratedTrip(
        result.trip,
        datedDuration ? tripDates.start : undefined,
      );
    } catch {
      if (!controller.signal.aborted)
        setPlanningError(planningMessage('generate'));
    } finally {
      if (liveRequest.current === controller) {
        liveRequest.current = null;
        setLiveLoading(false);
      }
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
    await saveTrip(nextTrip);
    persistedTrip.current = nextTrip;
    showGeneratedTrip(nextTrip);
    setTripDates({ start: '', end: '' });
    setSelectedStopId(null);
    setPlanningSelected(false);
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
    if (!trip) return planningMessage('edit');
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
      return error instanceof Error ? error.message : planningMessage('edit');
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
      recalculateEditedDay(trip, day, nextStops, options),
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

  const moveStop = (index: number, direction: -1 | 1) => {
    if (!activeSchedule) return;
    if (activeSchedule.stops[index].isMealSlot) {
      setPlanningError('Meal anchors stay within their required windows.');
      return;
    }
    let nextIndex = index + direction;
    while (activeSchedule.stops[nextIndex]?.isMealSlot) nextIndex += direction;
    if (nextIndex < 0 || nextIndex >= activeSchedule.stops.length) return;
    const nextStops = [...activeSchedule.stops];
    [nextStops[index], nextStops[nextIndex]] = [
      nextStops[nextIndex],
      nextStops[index],
    ];
    updateStops(nextStops);
  };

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
        <header className="topbar setup-topbar">
          <div className="brand">
            <img className="brand-logo" src={logoUrl} alt="Pear" />
          </div>
        </header>
      </div>
    );
  }

  const showSetup =
    !accountOpen && !(hasEditLink && !trip) && (!trip || planningReplacement);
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
      <header
        className={trip ? 'topbar planner-topbar' : 'topbar setup-topbar'}
      >
        <div className="brand">
          <img className="brand-logo" src={logoUrl} alt="Pear" />
        </div>
        <button
          type="button"
          className="ghost-button"
          aria-current={accountOpen ? 'page' : undefined}
          onClick={() => {
            cancelLiveGeneration();
            const opening = !accountOpen;
            setAccountOpen(opening);
            if (opening) void refreshAccountItineraries();
          }}
        >
          {accountOpen ? (
            <>
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Back</span>
            </>
          ) : (
            <>
              <User size={14} aria-hidden="true" />
              <span>{shared.session ? 'Account' : 'Sign up / Sign in'}</span>
            </>
          )}
        </button>
      </header>

      {trip && !accountOpen && (
        <div className="trip-actions-bar">
          {!planningReplacement && (
            <TripSyncStatus
              hasEditLink={hasEditLink}
              status={sharedStatus}
              onLeave={hasEditLink ? () => setLeaveDialogOpen(true) : undefined}
            />
          )}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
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
                  <span>Saved</span>
                </>
              ) : (
                <>
                  <Bookmark size={14} aria-hidden="true" />
                  <span>{savingToAccount ? 'Saving…' : 'Save'}</span>
                </>
              )}
            </button>
            <ShareTripButton onClick={openShareDialog} />
            <button
              type="button"
              className="ghost-button"
              onClick={() => {
                cancelLiveGeneration();
                setPlanningError(null);
                setExplore('unopened');
                setPlanningReplacement(!planningReplacement);
              }}
            >
              {planningReplacement ? (
                <>
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>Back to itinerary</span>
                </>
              ) : (
                <>
                  <Plus size={14} aria-hidden="true" />
                  <span>New trip</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
      {accountOpen ? (
        <main className="mx-auto mt-8 grid w-[calc(100%-2rem)] max-w-2xl gap-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">
              Your Pear account
            </h1>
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
                            onClick={() =>
                              void openSavedAccountItinerary(saved)
                            }
                          >
                            {openingAccountItineraryId === saved.itinerary.id
                              ? 'Opening…'
                              : 'Open'}
                          </button>
                          <button
                            type="button"
                            className="ghost-button account-trip-delete"
                            aria-label={`Delete ${saved.itinerary.city} from saved trips`}
                            title="Delete saved trip"
                            disabled={
                              offline ||
                              loadingAccountItineraries ||
                              deletingAccountItineraryId !== null ||
                              openingAccountItineraryId !== null
                            }
                            onClick={() =>
                              void deleteSavedAccountItinerary(saved)
                            }
                          >
                            <Trash2 size={17} aria-hidden="true" />
                          </button>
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
      ) : !trip || planningReplacement ? (
        <main className="setup-layout">
          <section className="hero-copy">
            <h1>Any city, planned in seconds.</h1>
            <p className="hero-text">
              Walkable routes · Works offline · Shareable
            </p>
          </section>
          <TripSetupForm
            curatedAvailable={Boolean(catalog)}
            liveWorldwide={Boolean(worldwideDestination)}
            durationDays={plannedDuration}
            tripDates={tripDates}
            pacing={pacing}
            selectedCategories={selectedCategories}
            onDurationChange={(value) => {
              cancelLiveGeneration();
              setUndatedDuration(value);
            }}
            onDatesChange={(value) => {
              cancelLiveGeneration();
              setTripDates(value);
            }}
            onPacingChange={(value) => {
              cancelLiveGeneration();
              setPacing(value);
            }}
            onCategoriesChange={(value) => {
              cancelLiveGeneration();
              setSelectedCategories(value);
            }}
            onGenerate={generate}
            onGenerateLive={() => void generateLive()}
            onCancelLive={() => {
              cancelLiveGeneration();
              setPlanningNotice('Live generation cancelled.');
            }}
            liveLoading={liveLoading}
            planningError={planningError}
            destination={
              <NearbyDiscovery
                destinationOnly
                offline={offline}
                initialAnchor={
                  generationAnchor ?? {
                    ...DEFAULT_GENERATION_ANCHOR,
                    id: 'flatiron',
                    label: 'New York City',
                  }
                }
                {...selectionProps}
                onAnchorChange={(value) => {
                  if (!value || value.id !== generationAnchor?.id)
                    cancelLiveGeneration();
                  setLiveDestinationPending(!value);
                  setDiscoveryAnchor(value);
                }}
              />
            }
            onExplore={() =>
              setExplore(explore === 'open' ? 'collapsed' : 'open')
            }
            liveDisabledReason={liveDisabledReason}
          />
        </main>
      ) : (
        <TimelinePlanner
          key={shared.snapshot?.id ?? trip.id}
          trip={trip}
          activeDay={activeSchedule?.dayNumber ?? activeDay}
          activeSchedule={activeSchedule}
          onDayChange={(day) => {
            setActiveDay(day);
            setSwappingStopId(null);
          }}
          onSelectStop={(stop) => setSelectedStopId(stop.id)}
          onMoveStop={moveStop}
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
      )}
      {showSetup && explore !== 'unopened' && (
        <div
          id="explore-places"
          hidden={explore !== 'open'}
          className="mx-auto mb-8 w-[calc(100%-2rem)] max-w-[1080px]"
        >
          <NearbyDiscovery
            key={trip?.id ?? 'setup'}
            offline={offline}
            searchOnOpen
            {...selectionProps}
            initialAnchor={
              trip && 'destination' in trip
                ? trip.destination
                : lastActiveVenue
                  ? { ...lastActiveVenue, label: lastActiveVenue.name }
                  : (discoveryAnchor ?? undefined)
            }
            action={
              trip && !planningReplacement
                ? {
                    label: 'Add',
                    error: planningError,
                    dayNumbers: trip.days.map((day) => day.dayNumber),
                    activeDay: activeSchedule?.dayNumber,
                    resolve: resolvePlace,
                    availability: (venue) =>
                      worldwideAutomatic
                        ? undefined
                        : activeAvailability?.[venue.id],
                    select: (venue, day) =>
                      selectLiveVenue(venue, day, addVenue),
                  }
                : undefined
            }
          />
        </div>
      )}
      {planningSelected && (
        <SelectedTripDraft
          selections={selectedPlaces}
          replacing={localTrip?.city}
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
        <div className="modal-backdrop" onClick={() => setSwappingStopId(null)}>
          <div
            className="venue-modal swap-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              onClick={() => setSwappingStopId(null)}
            >
              <X size={18} />
            </button>
            <span className="category-label">
              {activeSwapStop.venue.category}
            </span>
            <h2>Swap {activeSwapStop.venue.name}</h2>
            <p>
              {activeSwapStop.isMealSlot
                ? 'Choose a Food venue for this protected meal.'
                : 'Choose an activity from any category.'}{' '}
              Times and travel will be recalculated.
            </p>
            {planningError && (
              <div className="swap-error" role="alert">
                <AlertCircle size={18} aria-hidden="true" />
                <span>{planningError}</span>
              </div>
            )}

            <details>
              <summary>Find places nearby</summary>
              <NearbyDiscovery
                key={activeSwapStop.id}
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
            </details>
            <div
              className="alternatives-list"
              style={{
                marginTop: '1rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem',
              }}
            >
              {!catalog ? (
                <p>
                  {catalogError
                    ? `Catalog unavailable: ${catalogError}`
                    : 'Loading the local venue catalog…'}
                </p>
              ) : (
                alternativeVenues.map((venue) => (
                  <div
                    key={venue.id}
                    className="stop-card"
                    style={{ cursor: 'pointer', padding: '0.85rem', margin: 0 }}
                    onClick={() => handleSelectAlternative(venue)}
                  >
                    <h3>{venue.name}</h3>
                    <p>{venue.address}</p>
                    {(() => {
                      const availability = manualAvailability[venue.id];

                      return (
                        <p className="swap-hours">
                          <strong>Hours:</strong>{' '}
                          {availability?.status === 'published'
                            ? availability.intervals
                                .map(([open, close]) => {
                                  const closingLabel =
                                    close % 1440 === 0 && close > open
                                      ? 'midnight'
                                      : formatVenueHour(close / 60);

                                  return `${formatVenueHour(open / 60)}–${closingLabel}`;
                                })
                                .join(', ')
                            : 'hours unavailable'}
                        </p>
                      );
                    })()}
                    <div className="modal-meta" style={{ marginTop: '0.5rem' }}>
                      <span>{venue.category}</span>
                      <span>{venue.dwellTimeMinutes} min visit</span>
                      {!isLiveVenue(venue) && <span>{venue.costTier}</span>}
                    </div>
                  </div>
                ))
              )}
              {catalog && alternativeVenues.length === 0 && (
                <p>
                  No unvisited {activeSwapStop.isMealSlot ? 'Food ' : ''}venues
                  remain.
                </p>
              )}
            </div>
          </div>
        </div>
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
    </>
  );
}

export default App;
