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
