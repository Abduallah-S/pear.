# TASKS.md — Master MVP Roadmap & Task Backlog

> **Project:** Pear — Automated Travel Itinerary Planner  
> **Target Release:** Classroom MVP Demo (November 10–12, 2026)  
> **Course:** CISC 3171 – Introduction to Software Engineering  
> **Team:** Menachem (DevOps & Setup), Abduallah (Synthesis Engine), Derek (Timeline), Angel (Venues & POIs)

---

## 📅 High-Level MVP Schedule

| Phase           | Dates               | Target Focus                          | Primary Milestone Deliverables                                                                    |
| :-------------- | :------------------ | :------------------------------------ | :------------------------------------------------------------------------------------------------ |
| **Milestone 1** | **Oct 25 – Oct 27** | Scaffolding, Contracts & Seed Data    | Vite/TS repo, frozen `src/types/trip.ts`, CI/CD, 40-item `nyc_venues.json`.                       |
| **Milestone 2** | **Oct 28 – Oct 31** | Core Logic & Data Layer (Backends)    | Dexie storage adapter, Haversine clustering, timetable recalculation math, venue hours validator. |
| **Milestone 3** | **Nov 1 – Nov 4**   | Interactive Views (Frontends)         | Setup wizard form, day metrics bar, multi-day timeline feed & activity cards, venue detail modal. |
| **Milestone 4** | **Nov 5 – Nov 7**   | Integration, PWA & Offline Durability | Root `App.tsx` state wiring, service worker offline caching, airplane-mode verification.          |
| **Milestone 5** | **Nov 8 – Nov 10**  | Rehearsal & Live Presentation Polish  | 3-minute demo rehearsal, UI edge-case polish, submission deliverables.                            |

---

## 👤 Individual Workstream Task Lists

---

### Slice 1: Trip Setup Flow, Storage & DevOps — **Owner: Menachem**

_Git Branch:_ `feat/setup-storage`  
_Directories:_ `src/components/onboarding/`, `src/lib/storage/`, `src/components/common/`, `src/App.tsx`

- [x] **TASK-1.0: Repository Scaffolding & CI Pipeline**
  - Scaffold Vite + React 19 + TypeScript + Tailwind CSS v4.
  - Setup `.github/workflows/ci.yml` and branch protection on `main`.
  - Author and freeze `src/types/trip.ts` contract and create `src/data/mockTrip.ts`.
- [ ] **TASK-1.1: IndexedDB Storage Adapter (`dexieStorage.ts`)**
  - Path: `src/lib/storage/dexieStorage.ts`
  - Implement Dexie.js database schema storing active `TripState` under key `'active_trip'`.
  - Export `saveTrip(trip: TripState): Promise<void>` and `loadTrip(): Promise<TripState | null>`.
  - Add fallback to browser `localStorage` if IndexedDB fails or is unavailable.
  - Acceptance: Calling `saveTrip()` persists trip state across browser page refreshes in <100ms.
- [ ] **TASK-1.2: Trip Setup Form Component (`TripSetupForm.tsx`)**
  - Path: `src/components/onboarding/TripSetupForm.tsx`
  - Input 1: Destination selector (pre-locked to "New York City" for MVP).
  - Input 2: Duration buttons (1, 2, or 3 days).
  - Input 3: Pacing style radio pills (Relaxed, Moderate, Packed).
  - Input 4: Category multi-select pills (History, Art, Food, Nature, Architecture, Nightlife).
  - Form validation: Enforce at least 1 category selected before enabling "Generate Itinerary" button.
- [ ] **TASK-1.3: Offline Status Banner (`OfflineBanner.tsx`)**
  - Path: `src/components/common/OfflineBanner.tsx`
  - Subscribe to `window.addEventListener('online')` and `'offline'`.
  - Display non-intrusive top banner when offline: _"You are offline. Itineraries remain fully accessible."_
- [ ] **TASK-1.4: Root App State Wiring (`App.tsx`)**
  - Manage top-level state: `activeTrip: TripState | null` and `currentView: 'setup' | 'planner'`.
  - Automatically load existing trip from `dexieStorage` on initial app mount (`useEffect`).
  - Add a "New Trip / Reset" button in header that clears storage and returns to setup form.
- [ ] **TASK-1.5: PWA Offline Bundle Caching (`vite-plugin-pwa`)**
  - Configure `vite-plugin-pwa` in `vite.config.ts` with a service worker and web manifest.
  - Cache all production assets (HTML, CSS, JS, SVG, JSON) so the web app boots under zero internet connection (airplane mode).
  - Verify NFR1 & NFR2: Refreshing the app in Chrome DevTools offline mode renders the saved itinerary in <100ms.

---

### Slice 2: Synthesis Engine & Metrics — **Owner: Abduallah**

_Git Branch:_ `feat/synthesis-engine`  
_Directories:_ `src/engine/scheduler.ts`, `src/engine/haversine.ts`, `src/components/summary/`

- [ ] **TASK-2.1: Haversine Distance Calculator (`haversine.ts`)**
  - Path: `src/engine/haversine.ts`
  - Export pure function `calculateDistance(lat1, lng1, lat2, lng2): number` returning distance in statute miles.
  - Export `calculateTotalRouteDistance(stops: ScheduledStop[]): number`.
  - Unit test: Verify distance between Times Square and Empire State Building is ~0.8 miles.
- [ ] **TASK-2.2: Deterministic Scheduling Algorithm (`scheduler.ts`)**
  - Path: `src/engine/scheduler.ts`
  - Signature: `generateItinerary(params: UserPreferences, catalog: Venue[]): DaySchedule[]`
  - Filter unvisited venues matching user's selected categories.
  - Pick geographic anchor venue for each day; cluster secondary stops within $\le 2.0$ miles.
  - Structure each day into `Morning` (9:00 AM - 12:00 PM), `Afternoon` (1:00 PM - 5:30 PM), `Evening` (7:00 PM - 10:00 PM).
  - Mandatory Meal Windows: Insert 60-min Lunch slot (12:00 PM - 2:00 PM) and Dinner slot (6:30 PM - 9:00 PM) within 0.5 miles of adjacent attractions.
  - Append default 15-minute transit buffers between all stops.
- [ ] **TASK-2.3: Daily Summary Bar Component (`DaySummaryBar.tsx`)**
  - Path: `src/components/summary/DaySummaryBar.tsx`
  - Renders top sticky summary for the selected day:
    - 🚶 Total walking distance (e.g., `4.2 mi`)
    - ⏱️ Total dwell hours (e.g., `6.5 hrs`)
    - 📍 Total stops count (e.g., `5 stops`)
    - 🏷️ Active pace badge (e.g., `Moderate`)
- [ ] **TASK-2.4: Transit Connector & Alerts (`TransitDivider.tsx`)**
  - Path: `src/components/summary/TransitDivider.tsx`
  - Displays connector line between stop cards with transit duration badge (e.g., `15 min transit`).
  - Warning Alert: If distance between stops requires $\ge 45$ min transit, display amber alert pill (`⚠️ Long transit: 45+ min`).

---

### Slice 3: Interactive Timeline & Recalculation — **Owner: Derek**

_Git Branch:_ `feat/timeline-feed`  
_Directories:_ `src/components/timeline/`, `src/engine/recalculate.ts`

- [ ] **TASK-3.1: Timetable Recalculation Logic (`recalculate.ts`)**
  - Path: `src/engine/recalculate.ts`
  - Pure function: `recalculateSchedule(stops: ScheduledStop[]): ScheduledStop[]`
  - When a stop is moved up, moved down, or deleted:
    - Re-index array order.
    - Ripple arrival and departure times downstream so no schedule gaps or negative durations occur.
    - Preserve fixed lunch (12–2 PM) and dinner (6:30–9 PM) anchors without collisions.
- [ ] **TASK-3.2: Stop Activity Card Component (`ActivityCard.tsx`)**
  - Path: `src/components/timeline/ActivityCard.tsx`
  - Display:
    - Arrival & departure time pills (e.g., `10:00 AM - 11:30 AM`).
    - Dwell time badge (e.g., `90 min`).
    - Venue name, address, category badge, and cost tier indicator (`$$`).
    - Interactive controls: `Move Up` (▲), `Move Down` (▼), and `Remove` (🗑️) buttons.
    - Click on card triggers venue inspection modal (Angel's slice).
- [ ] **TASK-3.3: Timeline Planner Container (`TimelinePlanner.tsx`)**
  - Path: `src/components/timeline/TimelinePlanner.tsx`
  - Day tab switcher: Render horizontal tabs for `Day 1`, `Day 2`, `Day 3`.
  - Chronological time-block sections: `Morning`, `Afternoon`, `Evening`.
  - Embed `TransitDivider` components between consecutive `ActivityCard` items.
- [ ] **TASK-3.4: Wire Interactive Actions to State**
  - Connect `Move Up` / `Move Down` to swap stops in array and execute `recalculateSchedule()`.
  - Connect `Remove` to delete stop and pull subsequent stops forward.

---

### Slice 4: Venues, Inspection Modal & Seed Data — **Owner: Angel**

_Git Branch:_ `feat/venues-modal`  
_Directories:_ `public/data/nyc_venues.json`, `src/components/venues/`, `src/lib/venueFilters.ts`

- [ ] **TASK-4.1: Curated NYC POI Seed Dataset (`nyc_venues.json`)**
  - Path: `public/data/nyc_venues.json`
  - Author exactly 40 authentic New York City venues strictly adhering to the `Venue` interface in `src/types/trip.ts`.
  - Balance categories: 8 Food/Dining, 8 Art/Museums, 8 History, 6 Nature/Parks, 5 Architecture, 5 Nightlife.
  - Include accurate lat/lng coordinates, realistic dwell times (30–120 min), opening hours, closing hours, and price tiers (`$` to `$$$$`).
  - Validation: Ensure all 40 items parse validly with zero TypeScript property warnings.
- [ ] **TASK-4.2: Venue Filters & Helpers (`venueFilters.ts`)**
  - Path: `src/lib/venueFilters.ts`
  - Export `isVenueOpen(venue: Venue, timeString: string): boolean`.
  - Export `filterByCategory(venues: Venue[], category: Category): Venue[]`.
  - Export `getGoogleMapsUrl(venue: Venue): string` (deep link: `https://www.google.com/maps/search/?api=1&query=...`).
- [ ] **TASK-4.3: Venue Inspection Modal (`VenueModal.tsx`)**
  - Path: `src/components/venues/VenueModal.tsx`
  - Pop-up modal opened when user clicks any `ActivityCard`:
    - Full venue photo / placeholder banner.
    - Category pill, cost tier (`$$`), and address.
    - Operating hours breakdown with "Open Now" badge.
    - "Open in Google Maps" button (launches external navigation).
- [ ] **TASK-4.4: Quick-Add Venue Catalog Drawer (`QuickAddDrawer.tsx`)**
  - Path: `src/components/venues/QuickAddDrawer.tsx`
  - Slide-out bottom sheet/drawer listing unvisited venues filtered by category.
  - Allows user to click `+ Add to Day` to manually insert an attraction into the active schedule.

---

## 🔗 Step-by-Step Integration Milestones

### Milestone 1: Contracts & Data (Oct 25 – Oct 27)

- **Goal:** Everyone can run the app locally and see a static 3-day demo trip.
- **Checkpoint:** Menachem's `mockTrip.ts` renders in `App.tsx`; Angel's `nyc_venues.json` is committed and validated.

### Milestone 2: Pure Domain Logic (Oct 28 – Oct 31)

- **Goal:** All mathematical and algorithmic functions are complete with zero UI dependencies.
- **Checkpoint:**
  - Running `scheduler.ts` outputs a valid 3-day `DaySchedule[]` with meals and transit.
  - Running `recalculate.ts` successfully shifts times without crashing.
  - Running `dexieStorage.ts` saves and retrieves from IndexedDB in the browser console.

### Milestone 3: Feature UI Components (Nov 1 – Nov 4)

- **Goal:** Each member completes their independent visual components.
- **Checkpoint:** Setup form renders inputs; Timeline renders cards; Summary bar renders metrics; Venue modal opens on click.

### Milestone 4: Integration in `App.tsx` & Offline Durability (Nov 5 – Nov 7)

- **Goal:** Full app loop is connected from form submission to timeline editing.
- **Checkpoint (The Airplane Mode Test):**
  1. Open app in Chrome, select NYC, 3 Days, Packed, History + Food.
  2. Click "Generate Itinerary".
  3. Turn on laptop **Airplane Mode** (disconnect Wi-Fi completely).
  4. Refresh the page (`F5`).
  5. The itinerary **must load immediately (<100ms)** and allow swapping/reordering without errors.

### Milestone 5: Demo Rehearsal (Nov 8 – Nov 10)

- **Goal:** Rehearse the 3-minute classroom presentation.
- **Presentation Script:**
  1. _0:00–0:45 (The Problem & Setup):_ Show form, pick preferences, click Generate.
  2. _0:45–1:45 (The Engine & Timeline):_ Highlight 2-mile clustering, meal slots, and swap a stop to show downstream recalculation.
  3. _1:45–2:30 (Offline Demo):_ Disconnect Wi-Fi live, refresh the page, prove 100% offline persistence.
  4. _2:30–3:00 (Q&A):_ Answer questions from professor and classmates.
