# AGENTS.md — Repository Guidance for AI Coding Assistants

> **Project:** Pear — Automated Travel Itinerary Planner  
> **Course:** CISC 3171 – Introduction to Software Engineering  
> **Team:** 4-Student Engineering Group (Menachem, Abduallah, Derek, Angel)  
> **Stack:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Dexie.js (IndexedDB)  
> **Architecture:** Local-First, Mobile-Responsive Single-Page Application (SPA)

---

## 1. System Architecture & Constraints

- **100% Client-Side Execution:** Pear is a local-first Single-Page Application. There is NO backend server, NO microservice, and NO cloud database. Do not scaffold Express/Node backends, Python scripts, or server-side functions.
- **Offline Durability by Default:** All itineraries, user preferences, and state must persist locally in browser storage (IndexedDB via Dexie.js, with `localStorage` fallback). The curated planner, saved local itineraries, and manual editing must work offline. Optional Geoapify discovery and live generation use the network.
- **POI providers:** The curated catalog lives in `public/data/`. The approved live POI exception is optional Geoapify Free through `src/lib/discovery/`. Keep provider calls outside the scheduler and preserve the curated offline path. Do not add other live POI APIs or paid services.

---

## 2. THE SACRED DATA CONTRACT (`src/types/trip.ts`)

> **CRITICAL RULE:** `src/types/trip.ts` is the frozen single source of truth across all 4 teammates.

- **DO NOT** modify, rename, delete, or arbitrarily add fields to interfaces in `src/types/trip.ts`.
- All feature tracks (Setup, Engine, Timeline, Venues) depend strictly on:
  - `Venue`
  - `ScheduledStop`
  - `DaySchedule`
  - `TripState`
  - `PacingStyle`
  - `Category`
  - `TimeBlock`
- If a component or algorithm encounters a type mismatch, **fix the component or algorithm logic** to conform to `src/types/trip.ts`. Never mutate the shared contract.

---

## 3. Team Member Workstreams & Directory Boundaries

To eliminate Git merge conflicts, code ownership is partitioned into four vertical slices. AI agents must respect these directory and file boundaries:

| Workstream                           | Owner         | Allowed Directories & Files                                                                           | Responsibility                                                                                                                                     |
| :----------------------------------- | :------------ | :---------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Slice 1: Setup, Storage & DevOps** | **Menachem**  | `src/components/onboarding/`<br>`src/lib/storage/`<br>`src/App.tsx`<br>`vite.config.ts`<br>`.github/` | Trip setup wizard (destination, pace, duration, interests), IndexedDB persistence (`dexieStorage.ts`), top-level app layout & state wiring.        |
| **Slice 2: Synthesis Engine**        | **Abduallah** | `src/engine/scheduler.ts`<br>`src/engine/haversine.ts`<br>`src/components/summary/`                   | Deterministic itinerary generation algorithm, Haversine distance math, 2-mile clustering, meal-window scheduling, daily metrics summary bar.       |
| **Slice 3: Interactive Timeline**    | **Derek**     | `src/components/timeline/`<br>`src/engine/recalculate.ts`                                             | Multi-day chronological timeline tabs, stop cards (arrival/departure, dwell badges), stop reordering/swapping, downstream time recalculation math. |
| **Slice 4: Venues & Catalog**        | **Angel**     | `src/components/venues/`<br>`public/data/`<br>`src/lib/venueFilters.ts`                               | Curated NYC seed dataset (`nyc_venues.json`), venue inspection details modal, operating hours validation, category filtering helpers.              |

### Boundary Enforcement Rules for AI:

1. When asked to implement or update a feature, inspect the table above and **confine edits exclusively to that owner's files**.
2. If integration across modules is required, wire components through props or root state in `src/App.tsx`.
3. Never delete or overwrite another teammate's component files.

---

## 4. Coding Standards & Technical Guardrails

- **Modular Code Placement:** Before adding code, inspect the existing architecture and place each responsibility in its appropriate directory and module. Keep `App.tsx` limited to top-level composition, state orchestration, and integration; place reusable UI in components, domain logic in pure engine modules, data in catalog/data modules, and persistence in storage helpers.
- **Design for Modification and Scale:** Prefer focused, single-responsibility files with clear typed interfaces and props. When a file starts accumulating unrelated markup, data, business logic, or side effects, extract that responsibility into the appropriate existing module or create a well-named module in the correct directory. Do not allow convenience implementations to make one file grow into a monolith; preserve seams that make future features, testing, and team ownership straightforward.
- **Component Style:** Functional React components with TypeScript props interfaces. Keep components single-responsibility and easy to read.
- **Styling:** Use Tailwind CSS utility classes. Always ensure high-contrast outdoor legibility (`text-slate-900`, `bg-white`, `border-slate-200`) and test against a minimum mobile viewport of 360px.
- **Icons:** Use `lucide-react` exclusively.
- **State Management:** Simple React state (`useState`, `useCallback`) passed down as props or managed in storage helpers. Do not install Redux, MobX, Recoil, or complex state libraries.
- **Pure Logic in Engine:** Algorithmic functions in `src/engine/` must be pure TypeScript functions with no DOM or React dependencies, making them trivially unit-testable.

---

## 5. Verification Protocol (Run After Every Edit)

Before marking any task complete or delivering code:

1. **Typecheck & Build:** Run `npm run build` (which executes `tsc -b && vite build`). The build **must pass with zero errors**.
2. **Formatting & Linting:** Run `npm run lint` and ensure code meets ESLint / Prettier rules.
3. **Safety Check:** Confirm no accidental modifications were made to `src/types/trip.ts` or files outside the target workstream.
