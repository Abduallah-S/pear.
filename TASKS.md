# Pear MVP — Balanced Team Task Board

> **Project:** Pear — Automated Travel Itinerary Planner  
> **Course:** CISC 3171 — Introduction to Software Engineering
> **Team:** Menachem, Abduallah, Derek, Angel
> **Target:** Classroom MVP demo
> **Last reconciled:** October 30, 2026

This is the single source of truth for MVP scope, ownership, and progress.
The existing application is an AI-assisted prototype baseline. It is not being
counted as completed team work until the assigned developer reviews, tests, and
accepts the relevant workstream.

## Status legend

- **Baseline** — Exists in the current prototype and is ready for team review.
- `[ ]` — Team work not yet accepted as complete.
- `[x]` — Assigned developer completed the task and verified its acceptance
  criteria.
- **Deferred** — Explicitly excluded from this classroom MVP.

---

## 1. MVP definition

Pear is a local-first, NYC-only itinerary planner. The classroom MVP is complete
when a user can:

1. Choose trip duration, pacing, and interest categories.
2. Generate a deterministic itinerary from a local venue catalog.
3. View each day as a chronological timeline with useful metrics.
4. See estimated walking time and distance between stops.
5. View venue details and open a map link.
6. Move or remove stops and receive a valid recalculated schedule.
7. Refresh the browser and recover the saved itinerary.
8. Refresh and use the saved itinerary while offline after assets are cached.

The application remains client-side. No backend, cloud database, paid places API,
or live routing API is part of this MVP.

### Overall progress

- **Prototype baseline:** built and locally validated by the AI-assisted session.
- **Team acceptance:** not yet started.
- **MVP completion:** pending the four work packages below.

---

## 2. Prototype baseline handoff

These capabilities exist in the current code and should be reviewed by the
assigned developer. They are intentionally labeled **Baseline**, not checked-off
team tasks:

- **Baseline:** Setup-to-planner flow with NYC, duration, pace, and categories.
- **Baseline:** Temporary local TypeScript venue catalog and deterministic
  category-based generation.
- **Baseline:** Haversine distance and estimated walking-time calculations.
- **Baseline:** Multi-day timeline, day tabs, summary metrics, and stop actions.
- **Baseline:** Venue detail modal, hours display, and Google Maps link.
- **Baseline:** Stop movement/removal with basic downstream recalculation.
- **Baseline:** `localStorage` persistence, reload normalization, and reset.
- **Baseline:** Online/offline status banner.
- **Baseline:** Pure engine tests: 4 files and 11 passing tests.
- **Baseline:** Separated components, engine modules, test directory, and CSS.
- **Baseline:** Current checks pass: `npm test`, `npm run build`, `npm run lint`,
  targeted Prettier, and `git diff --check`.

The baseline is a starting point for the team, not the finished MVP. Each owner
must validate the relevant behavior and complete the remaining acceptance
criteria in their work package.

---

## 3. Balanced work allocation

Each developer owns one work package with four equally weighted deliverables.
Every package contains one review/hardening task so work is not divided into
“feature work” for some people and only cleanup for others.

| Owner | Work package | Deliverables |
|---|---|---|
| Menachem | Persistence, offline, and integration | A1–A4 |
| Abduallah | Catalog and scheduling engine | B1–B4 |
| Derek | Timeline interaction and schedule correctness | C1–C4 |
| Angel | Venue experience and quality verification | D1–D4 |

Team members should work in their assigned directories, coordinate changes to
the shared type contract, and open a review before marking a task `[x]`.

---

## 4. Work package A — Menachem

**Theme:** Persistence, offline behavior, and integration
**Primary locations:** `src/App.tsx`, `src/lib/storage/`,
`src/components/common/`, `vite.config.ts`

- [x] **A1. Storage adapter**
  - Create `src/lib/storage/dexieStorage.ts`.
  - Implement typed `saveTrip(trip)` and `loadTrip()` functions.
  - Store the active `TripState` in IndexedDB through Dexie.
  - Fall back to `localStorage` when IndexedDB is unavailable or fails.
  - Replace direct storage access in `App.tsx`.
  - Verify save/load after a browser refresh.

- [x] **A2. Offline application bundle**
  - Configure a service worker/PWA plugin.
  - Cache production HTML, JavaScript, CSS, images, and local data.
  - Add a web manifest if needed by the selected plugin.
  - Verify that an already-loaded app refreshes successfully in browser offline
    mode.

- [x] **A3. Integration and migration hardening**
  - Preserve existing saved trips while moving storage behind the adapter.
  - Surface storage errors instead of silently presenting false success.
  - Confirm reset behavior clears all active-trip storage.
  - Confirm setup, planner, modal, editing, and persistence still work together.

- [ ] **A4. Workstream verification**
  - Add focused storage/integration tests where practical.
  - Run the airplane-mode acceptance procedure.
  - Document the result and any limitations in the pull request.
  - Mark A1–A4 complete only after another teammate reviews the handoff.

---

## 5. Work package B — Abduallah

**Theme:** Final catalog input and scheduling engine
**Primary locations:** `public/data/`, `src/data/`, `src/engine/`,
`src/types/trip.ts`

- [ ] **B1. Final venue catalog**
  - Create `public/data/nyc_venues.json`.
  - Include exactly 40 authentic NYC venues:
    - 8 Food/Dining
    - 8 Art/Museums
    - 8 History
    - 6 Nature/Parks
    - 5 Architecture
    - 5 Nightlife
  - Validate every item against the shared `Venue` contract.
  - Include realistic coordinates, dwell times, hours, descriptions, and costs.
  - Replace the temporary TypeScript catalog as the runtime source.

- [ ] **B2. Geographic scheduling**
  - Select a deterministic geographic anchor for each day.
  - Prefer secondary venues within two miles of the anchor.
  - Define a deterministic fallback when too few nearby venues exist.
  - Preserve selected categories, duration, pacing, and stable output.
  - Add tests for clustered and fallback catalogs.

- [ ] **B3. Time and meal constraints**
  - Assign Morning, Afternoon, and Evening using recalculated times.
  - Add lunch and dinner anchors within the required windows.
  - Prevent meal, venue dwell, and travel collisions.
  - Respect venue opening and closing hours.
  - Add tests for normal, boundary, and compressed schedules.

- [ ] **B4. Engine review and metrics**
  - Review Haversine, travel-time, scheduler, and recalculation interfaces.
  - Keep engine functions pure and replaceable by future routing providers.
  - Verify walking totals and dwell totals after generation and edits.
  - Run the complete engine test suite and obtain teammate review.

---

## 6. Work package C — Derek

**Theme:** Timeline interaction and schedule correctness
**Primary locations:** `src/components/timeline/`,
`src/engine/recalculate.ts`, `tests/engine/`

- [ ] **C1. Timeline presentation**
  - Review the day tabs, stop cards, time blocks, metrics, and empty state.
  - Ensure arrival/departure times and dwell duration are clear.
  - Ensure controls remain usable at mobile widths.
  - Extract `ActivityCard.tsx` if it improves readability and testability.

- [ ] **C2. Edit and recalculate behavior**
  - Moving a stop must re-index the day and ripple all downstream times.
  - Removing a stop must pull later stops forward.
  - Recalculate travel metadata, walking totals, and dwell totals.
  - Keep schedules chronological without negative or overlapping durations.

- [ ] **C3. Meal-aware edge cases**
  - Recalculate correctly around lunch and dinner anchors supplied by B3.
  - Test moving a stop across a meal boundary.
  - Test removing the stop before and after a meal anchor.
  - Define and test behavior when a day becomes empty.

- [ ] **C4. Timeline verification**
  - Add focused tests for reorder, removal, empty days, long walks, and
    boundary times.
  - Manually verify the timeline against generated and edited itineraries.
  - Obtain a teammate review before marking the work package complete.

---

## 7. Work package D — Angel

**Theme:** Venue experience and quality verification
**Primary locations:** `src/components/venues/`, `src/lib/`,
`src/components/onboarding/`, `src/styles/`, `tests/`

- [ ] **D1. Venue helpers and detail experience**
  - Create `src/lib/venueFilters.ts`.
  - Implement category filtering, opening-hours validation, and map URL
    generation.
  - Update the modal to use the shared map helper.
  - Add accurate Open Now/Closed presentation based on venue hours.
  - Add focused helper and modal behavior tests where practical.

- [ ] **D2. Catalog interaction**
  - Add a quick-add catalog drawer for unvisited venues.
  - Filter the drawer by category.
  - Add a selected venue to the active day.
  - Trigger schedule recalculation after insertion.

- [ ] **D3. Responsive and visual quality**
  - Verify setup, planner, modal, buttons, tabs, cards, and travel dividers at
    a 360px viewport.
  - Fix overflow, cramped controls, and unreadable content.
  - Preserve the green theme and high-contrast requirements.

- [ ] **D4. Quality and acceptance review**
  - Run the complete happy path with multiple categories and trip durations.
  - Verify venue details, map links, hours, quick-add, and edited schedules.
  - Review the final catalog and UI changes with the other developers.
  - Record any known limitations before demo freeze.

---

## 8. Shared contract and engineering rules

- [ ] **E1. Shared type review**
  - Keep `src/types/trip.ts` as the single source of truth.
  - Coordinate any contract change across all four work packages.
  - Do not add duplicate venue, stop, or travel types elsewhere.

- [ ] **E2. Test and validation gate**
  - `npm test` passes.
  - `npm run build` passes.
  - `npm run lint` passes.
  - Targeted Prettier checks pass.
  - `git diff --check` passes.
  - Each owner includes exact validation results in their handoff.

- [ ] **E3. Final browser acceptance**
  - Generate a three-day itinerary with multiple categories.
  - Move a middle stop and verify downstream changes.
  - Remove a stop and verify chronological order.
  - Add a venue through quick-add and verify recalculation.
  - Refresh and recover the trip.
  - Disable the network, refresh, and recover the trip after PWA work.

- [ ] **E4. Demo rehearsal and scope freeze**
  - Rehearse the three-minute presentation.
  - Demonstrate setup, generation, metrics, travel estimates, editing, venue
    details, persistence, and offline behavior if verified.
  - Freeze new features after the rehearsal.

---

## 9. Definition of done

The team may call the classroom MVP complete only when:

- [ ] Work packages A, B, C, and D have been reviewed and accepted.
- [ ] Shared validation gates E1–E4 pass.
- [ ] Offline refresh has been demonstrated, not only inferred from a banner.
- [ ] The final 40-item catalog is loaded and validated.
- [ ] Scheduling constraints and edit behavior have automated coverage.
- [ ] The team has documented known limitations and frozen the demo scope.

---

## 10. Deferred after the classroom MVP

- Authentication, accounts, cloud synchronization, and collaboration
- Multi-destination support
- Live Google Maps/Mapbox/Yelp/TripAdvisor APIs
- Booking, payments, reservations, and live navigation
- Budgets, favorites, duplication, and export formats
- AI-generated recommendations
- Full route optimization beyond deterministic local heuristics
