# B1–B4 teammate review

The temporary 12-venue input is replaced by 40 local JSON records: Food 8, Art 8,
History 8, Nature 6, Architecture 5, Nightlife 5. Companion records contain source
URLs checked November 3, 2026, weekly intervals (Sunday first), access notes,
coordinate limitations, and editorial cost/dwell explanations.

## Behavior to review

- Undated planning uses whole-hour intervals common to every weekday. There are
  25 eligible venues. Closed-day museums, timed tours, unconfirmed hours and
  ticketed jazz performances stay in the catalog but are excluded automatically.
  A null weekly schedule means unconfirmed recurring availability; 0–0 display
  hours mean no asserted availability. Empty weekday intervals mean closed.
- Every generated day includes exactly 2/3/4 matching primary activities for
  Relaxed/Moderate/Packed plus two distinct Food venues for lunch and dinner.
  meals. Meals reserve at least 60 minutes entirely inside noon–2 PM and
  6:30–9 PM. No venue is reused anywhere in the trip.
- Anchors and tie breaks are deterministic. Secondary activities prefer a
  two-mile straight-line radius, then geographic fallback. Final plans enforce
  a two-mile straight-line radius from the first stop of each morning/afternoon
  block. Same-block daytime legs must be under 1.25 estimated walking miles;
  same-block legs over two straight-line miles are rejected, including evenings.
  Cross-city fallback is permitted only across block transitions. Meals must
  follow a stop within 0.5 estimated walking miles, evaluated after insertion,
  rather than relative to the daily anchor. A meal cannot be the first stop.
  Opening hours, dwell, travel and daily boundaries remain mandatory.
- Search explores sorted meal pairs and activity insertions, with a deterministic
  limit of 20,000 unique ordered schedules per day. No shorter pacing target or
  distance relaxation is returned. Exhaustion or reaching the limit throws
  SchedulingError; neither proves that no arrangement exists. Days are committed
  greedily within the search; previous days are not revisited. Earliest-fit time
  assignment does not explore deliberate delays to change a visit's block.
- The current History/Food default cannot meet meal proximity with the eligible
  catalog and walking estimator; it now fails visibly. A one-day Relaxed Nature
  plan remains possible. Catalog eligibility is not a guarantee of feasibility
  for every combination of preferences.
- Default boundaries are 9 AM–9 PM. Engine callers may supply other same-day
  boundaries. Both meals remain mandatory; conflicting boundaries fail visibly.
- Edits retain requested activity order and reinsert protected meal anchors.
  Invalid edits preserve the current trip. Legacy saved times are preserved and
  flagged for regeneration; legacy schedules cannot be edited into silently
  invalid plans.

## Interfaces and compatibility

The frozen shared types and storage schema are unchanged. The catalog module
now exports loadVenueCatalog rather than a synchronous array; App is its only
existing consumer. Generation still returns TripState on success and throws
SchedulingError on failure. Optional context supplies boundaries, eligible
opening intervals, a TravelEstimator, identity/timestamps, and notices. App
provides runtime metadata; defaults are deterministic for pure engine callers.

Recalculation retains numeric start-time arguments; an explicit numeric start
overrides context start. Stop IDs ending in -lunch / -dinner identify generated
meal anchors. Existing unmarked two-meal input uses chronological meal order.

Haversine is straight-line distance. The walking estimator uses a 1.25 street
factor and 3 mph, with no route, crossing, accessibility or queue guarantee.
Meal and consecutive-leg limits use this estimate, not raw Haversine distance;
passing them does not establish actual pedestrian-route compliance. There is
no transit/rideshare alternative in the frozen walking-only TravelEstimate.
TravelEstimate.durationMinutes excludes the additional 15-minute buffer;
transitBufferMinutes includes it. Metrics sum precise estimated legs and round
daily totals once. Dwell totals include meals; transit totals remain derived.

## Verification

The November 3 verification below predates the strict geography changes and
does not certify the revised generation behavior. Current check results are
reported with the implementation handoff; UI fixes remain pending approval.

Previously verified locally: 48 tests across seven Vitest files; TypeScript typecheck,
production build, ESLint, changed-file Prettier checks and git diff whitespace
checks pass. The generated service worker precaches both JSON files.

Production Chromium checks at 360px passed setup, timeline and modal overflow
checks, three-day generation, protected meals, activity removal/persistence,
offline refresh preserving saved times, both JSON fetches offline, fresh offline
generation, catalog failure/retry, saved-trip access during catalog failure and
legacy warnings without rewriting schedules. No page errors occurred. Browser
tools were installed temporarily outside the repository; no dependency changed.

The screenshot review found an existing logo query-string cache mismatch; App
now uses the same base-aware asset URL as the precache.
Review the JSON source/access notes and the generation/edit flows before marking
B1–B4 accepted. Holiday closures, actual dated show availability, reservations and
live route verification remain outside the undated offline planner.

## November 4 B4 follow-up on the integration branch

Inspected `TASKS.md` B4, Requirements S4.1–S5.3, App, TransitDivider,
Haversine, travel-time, scheduler, geography, recalculation, storage and tests.
The initial branch was `test/engine-main-integration`, with only the preceding
App catalog integration fix uncommitted. That fix and the merged Swap UI remain.
No shared types, catalog records, storage schema, defaults or dependencies changed.

- PASS: Travel warnings render only above 45 estimated minutes, excluding the
  additional 15-minute buffer. Tests cover 44, 45 and 46 minutes.
- PASS: Saved duration, pace and interests restore into regeneration state.
  Missing legacy duration uses the saved day count; missing interests use the
  non-meal activity categories. Unknown pace falls back to Moderate; absent
  usable interests and duration fall back to the existing History/Food and
  two-day defaults. Saved stops and times are preserved until an accepted edit
  or regeneration.
- PASS: Up/Down, Remove and Swap use atomic edit validation. Each candidate meal
  insertion is checked for opening hours, complete meals, travel and geography
  before acceptance. Failed proposals leave the trip unchanged. Metrics are
  recalculated from the accepted legs and dwell durations.
- PASS: Swap keeps `catalog.eligibleVenues`, category matching and exclusion of
  already scheduled venues. Exclusion now covers the entire trip, consistent
  with generation's no-reuse rule. Both `venueId` and `venue` update together;
  failed swaps retain the selection modal and display their error there.
- PASS: Pure engine interfaces and the injectable `TravelEstimator` remain
  compatible. SchedulingError is re-exported from its existing module; its
  implementation moved to a small dependency-free module to prevent a circular
  dependency between schedule validation and geography.
- PARTIAL: Teammate review and acceptance are still outstanding. These checks
  prepare a review; they do not constitute teammate approval.

### Default generation investigation

The unchanged two-day Moderate History/Food default still fails on day 1.
There are five eligible History venues and six eligible restaurants. None of
those restaurants has any other eligible History/Food venue within 0.5 estimated
walking miles. The closest pair is Katz's/Veselka at 0.588 estimated miles;
reducing the day count alone cannot resolve that lack of meal predecessors.

Across **all** eligible categories, only John's of Bleecker Street and Los Tacos
Chelsea have eligible meal predecessors: Washington Square Park (0.405 estimated
miles) and the High Line (0.275). Two days require four distinct restaurants.
All 63 nonempty interest combinations were tried at two-day Moderate pace without
success; the reachable-meal count independently proves that a different interest
combination cannot solve the current undated catalog shortage. This conclusion
does not rely on the scheduler's search limit.

Even allowing every currently excluded History/Food record hypothetically gives
only three reachable restaurants: Chelsea Market, Los Tacos Chelsea and Katz's
(via the Tenement Museum). This is still fewer than the four distinct meals needed.
The diagnostic did not change eligibility or assert that these venues are usable.

The scheduler's 20,000-schedule bound, greedy day commitment, and earliest-fit
timing can miss feasible arrangements in general. None can repair the absent
meal-neighbor edges in this catalog. Increasing the search limit is therefore
not a solution to the default failure. The one-day Relaxed Nature case remains
an explicit passing real-catalog regression.

Two options for approval, without changing the initial preferences:

1. **Targeted Food catalog replacements (recommended).** Replace selected Food
   slots with independently verified restaurants around existing History
   clusters, preserving exactly eight Food records and every other category
   count. Authentic candidates include
   [The Dead Rabbit](https://www.thedeadrabbit.com/help), whose Taproom publishes
   daily food service from noon, and
   [Landmark Tavern](https://thelandmarktavern.com/), whose kitchen publishes
   noon–10 PM daily. Their addresses are near Fraunces Tavern and Intrepid,
   respectively. [Añejo](https://www.anejonyc.com/hours-location/) is another
   Hell's Kitchen candidate with published restaurant hours covering both meals.
   These are a shortlist, not an approved or fully validated replacement set.
   Verify entrance coordinates, service windows, access and dwell assumptions,
   then demonstrate an exact two-day schedule before choosing the smallest
   replacement set. Requires catalog/source metadata changes and regression
   tests; UI changes should not be needed. This is the smallest scope, but it
   trades away some current Food choices and needs catalog-owner approval.
2. **Dated planning plus targeted service verification.** The UI currently has
   no travel-date input, and the engine currently receives one undated hours
   context for the trip. Date-aware input, per-day hours and durable date context
   could admit museums on their open weekdays and confirmed timed tours. A
   date alone cannot establish a vendor's kitchen hours: the existing Chelsea
   Market and Eataly records explicitly describe hall/store access. For example,
   [Eataly's store page](https://www.eataly.com/us_en/stores/nyc-flatiron)
   separates market hours from its restaurants. Keep unconfirmed service excluded.
   This requires UI, scheduling-context/storage and catalog review, and still
   needs more suitable restaurant coverage for the default. It is more capable,
   but substantially larger than option 1.

Neither option, nor a default preference change, was implemented without approval.

### Current verification

Production Chromium was actually run at 360×800. Controlled catalog fixtures
verified valid Up/Down, removal, activity swapping, failed-swap preservation,
trip-wide duplicate filtering, saved preference restoration/regeneration, legacy
missing preferences, and the 44/45/46-minute warning boundaries. These fixtures
did not modify the checked-in catalog. The unmodified real catalog separately
verified visible default failure, successful Nature generation, rejected move,
removal and swap without persistence changes, offline refresh with exact saved
times, both cached JSON files, and successful offline regeneration using restored
preferences. There were no page errors or horizontal overflow on the checked
setup, timeline, swap modal and warning layouts. Screenshots were reviewed.

Typecheck, production build, ESLint and changed-file formatting passed.
Repository-wide `npm run format:check` still fails on pre-existing formatting in
`src/components/timeline/TimelinePlanner.tsx` and `TASKS.md`; both fail when checked
directly from HEAD too. They were left unchanged. Full suite counts and the final
whitespace check are reported with the handoff.
