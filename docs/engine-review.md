# B1–B4 teammate review

## Manual customization — approved November 5, 2026

Automatic generation and its bounded fallback are unchanged. Manual Add, Swap,
Move and Remove use an explicit `validationMode: 'manual'` in the existing
recalculation flow. Geography and activity counts produce advisory messages;
known availability, positive dwell, real travel plus buffers, meal windows,
daily boundaries, stop identity and trip-wide venue uniqueness remain mandatory.
Only a complete accepted candidate updates trip state. Requested activity order
and chosen venues are preserved; protected meals can be repositioned within
their windows. No activities are dropped, substituted or shortened to make an
edit fit. Added stops receive unique instance IDs, including after a manual stop
is swapped and its former venue is added again.

Manual pickers use all 40 catalog records, excluding already scheduled venues.
Activity swaps can cross categories without changing the saved generation
interests. Meal swaps are Food-only. Teammates' Add drawer, Swap cards, native
venue details dialog, NYC clock, storage and offline behavior are retained.

`buildManualAvailability` derives published/provisional/closed status and
planning bounds from companion metadata. Weekday-dependent visits use published
bounds on possible open days and remain explicitly provisional. Missing recurring
hours receive provisional planning bounds within the daily window; these bounds
are not represented as asserted opening hours. Known door times are retained.
Four small metadata annotations carry restrictions already described in the
catalog notes: Neue Galerie's unresolved closure and the earliest door times
for Blue Note, Village Vanguard and Dizzy's. The closure remains blocked until
the catalog record is reviewed, rather than automatically assuming reopening.
No venue identity/category records or frozen shared types changed.

Availability disclosures and route warnings derive from saved stops plus the
cached catalog. The same manual rules validate saved trips and later edits,
so customized geography does not force regeneration after refresh. Details for
provisional venues never assert that the venue is open or display 0–0 as confirmed
hours. Genuine failures name conflicting venues, dwell requirements, time bounds
and known access windows; the original trip remains intact.

Changes for this phase are confined to App integration, the existing
recalculation/validation and geography helpers, catalog metadata typing,
availability helpers, venue UI and summary warnings, companion annotations,
focused tests and these requirement/review notes. `scheduler.ts` is unchanged.
The sections below retain earlier implementation history; their manual geography
restrictions are superseded by this approved customization behavior.

### Manual customization verification and demo readiness

The complete suite passes **127 tests across 14 files**, including the new
`tests/engine/manualCustomization.test.ts`. Typecheck, production build and
ESLint pass. Changed-file formatting and Git whitespace checks pass; the full
formatting command still flags the same three untouched files documented below.

`tests/browser/manual-customization.mjs` passed against the production preview
at 360×800 and 1280×800. With the actual catalog it verifies all 40 records are
available to manual selection (minus visited venues), an Add beyond the two-mile
cluster with geographic/long-walk warnings, a cross-category activity Swap,
unverified Empire State Building hours and provisional details, a real MoMA
time conflict with exact trip preservation, offline reload and subsequent edits,
Food-only protected meal replacement, and unchanged default regeneration.
It also verifies unique stop IDs after swapping an added stop and re-adding its
former venue, plus advisory counts above the requested pace. A controlled local
catalog fixture separately verifies successful Move Up/Down without the actual
catalog's time limitations. No page errors or horizontal overflow were observed.

Run the browser check from the repository root after starting a production
preview on port 4180: `node tests/browser/manual-customization.mjs`. It uses the
existing Playwright dependency and installed Chrome by default; optional
`PEAR_PREVIEW_URL` and `PEAR_BROWSER_EXECUTABLE` select another local preview or
Chromium executable. No dependency or storage migration was introduced.

The app is ready for the team demo of default generation and the verified
customization flows. Provisional visits still require users to confirm dates,
hours and tickets; they are not promises of access. Known closure annotations
need catalog review before reopening is assumed. Some Add/Swap choices cannot
fit known hours, protected meals and the current activity order; the app reports
those failures rather than removing other stops. Regenerate intentionally
rebuilds from the original generation preferences. Previously documented
unsupported automatic preference combinations remain unchanged.

## Active Manhattan MVP policy — approved November 5, 2026

The UI now uses `ACTIVE_PLANNING_POLICY` in `src/engine/planningPolicy.ts`.
It tries the requested activity count with the original 0.5-mile meal limit,
then with an inclusive 2-mile meal limit. If the full Moderate trip still cannot
fit, it repeats those attempts with two matching activities per day. Each attempt
starts from the complete unused catalog; a failed attempt never returns partial
days or modifies saved state. Relaxed and Packed activity counts are unchanged.

Generation, manual editing and saved-trip validation receive the same policy.
Opening hours, meal windows, travel/buffer gaps, no venue reuse, selected
interests, daytime block radii and consecutive-leg limits stay mandatory.
Visible planning adjustments are derived from saved stops, so shorter days and
longer meal walks remain disclosed after editing and offline reload.

To disable fallback, set `ACTIVE_PLANNING_POLICY = STRICT_PLANNING_POLICY`.
The meal cap and per-pace minimum are kept together in `MANHATTAN_MVP_POLICY`
for later changes. Pure engine callers retain strict behavior unless they pass
a policy explicitly. No catalog records, frozen types, storage schema or initial
preferences changed. The catalog remains focused on Manhattan locations,
including the Manhattan entrance of the Brooklyn Bridge.

The unchanged two-day Moderate History/Food default now produces a complete
eight-stop plan: two matching activities and two protected meals per day. The
one-day Relaxed Nature plan still succeeds without fallback. Three-day
History/Food remains infeasible: the six eligible restaurants are needed for
meals, leaving only five eligible History venues for six required activities.
Other preference combinations can also fail honestly rather than break hard
constraints. Search remains bounded and greedy across days.

The historical sections below describe the strict-policy baseline and earlier
verification; their default-generation failure does not describe the active UI.

### Current integration and verification handoff

Both conflicts (`src/App.tsx` and `VenueModal.tsx`) are resolved. App preserves
async catalog loading/retry, saved preference restoration, atomic edits, eligible
swap choices, base-aware assets, and the merged offline layout and venue browser.
The modal preserves the merged native dialog, focus/scroll restoration and live
New York clock. The catalog type/component naming collision and removed
`nycVenues` references are fixed. Rejected additions no longer announce success.

The default's original failure was insufficient meal-neighbor coverage, not a
category spelling or loader failure: only two eligible restaurants have any
eligible predecessor within 0.5 estimated miles, while two days need four unique
meals. The approved exceptions are documented under S2.3 and S5.2. No other
requirement relaxation was implemented. Edits also try 0.5-mile meal placements
before the configured fallback.

| Files changed during integration/fallback work                        | Purpose                                                                                                      |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `src/App.tsx`                                                         | Reconcile root state/data flow and share the active policy across generation, editing and saved-trip checks. |
| `src/components/venues/VenueModal.tsx`                                | Resolve conflict while retaining the accessible venue details implementation.                                |
| `src/components/venues/VenueCatalog.tsx`                              | Reflect the actual result of validated additions.                                                            |
| `src/components/venues/venueFilters.test.ts`                          | Replace the deleted synchronous catalog export with a local JSON fixture.                                    |
| `src/engine/planningPolicy.ts`                                        | Centralize pacing targets, meal limits and the strict/MVP switch.                                            |
| `src/engine/scheduler.ts`                                             | Retry complete plans with the approved bounds and report accepted fallback.                                  |
| `src/engine/geography.ts`, `scheduleConstraints.ts`, `recalculate.ts` | Use the same optional policy without changing the other hard constraints.                                    |
| `src/components/summary/PlanningAdjustments.tsx`                      | Disclose shorter days and longer meal walks from persisted stop data.                                        |
| `tests/engine/planningPolicy.test.ts`                                 | Cover the real default, strict preference, bounds, determinism, atomic edits and hard constraints.           |
| `docs/Requirements Doc.md`, `docs/engine-review.md`                   | Record the approved exceptions, configuration, verification and limitations.                                 |

Automated verification: **112 tests across 13 files pass**. Typecheck, production
build, ESLint, changed-file Prettier checks and Git whitespace checks pass. The
repository-wide formatting command still reports the untouched
`artifacts/venue-checks/d4-results.json`, `TimelinePlanner.tsx`, and `TASKS.md`;
these issues were present before this work.

Fresh production Chromium checks passed at **360×800 and 1280×800** with the
unchanged real catalog: two-day default generation, displayed adjustments,
rejected move/swap preserving saved state, accepted removal with new totals,
saved preference restoration/regeneration, exact saved times after offline
reload, both local JSON files offline, offline regeneration, one-day Relaxed
Nature without fallback, and Architecture-only generation. Controlled catalog
fixtures separately passed valid Up/Down, swaps, trip-wide duplicate exclusion,
successful/rejected additions, legacy preference restoration, dialog focus and
scroll restoration, the live NYC clock, and 44/45/46-minute warning boundaries.
No page errors or horizontal overflow occurred; screenshots were inspected.
The focused browser harnesses ran outside the repository and did not replace the
inherited browser scripts or modify their previous result artifact.

**B1:** The 40-record catalog is retained unchanged; source/access review remains
for the catalog owner. **B2/B3:** Default geographic/time scheduling works with
the explicitly approved MVP exceptions; unsupported preference combinations
still fail instead of returning invalid trips. **B4:** Automated checks and
focused browser regression checks pass; teammate acceptance remains pending.
The app is ready for focused teammate testing of this default flow, not a claim
that every duration/category combination is feasible. Undated hours, bounded
greedy search, approximate walking routes and exceptional closures remain MVP
limitations. The current branch and existing merge changes are preserved; no
commit, push, reset or rebase was performed.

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
