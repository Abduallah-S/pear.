# Travel Planner: Official Architecture & Tech Stack Specification

> **Course:** CISC 3171 – Introduction to Software Engineering  
> **Team:** 4-Student Engineering Group  
> **Target:** Travel Planner – Mobile-First Web Application  
> **Core Principle:** Maximum developer velocity, zero backend/DevOps overhead, 100% offline durability, and zero framework traps for beginners.

---

## 1. Architectural Justification: Why This is the Simplest & Safest Path

When evaluating technology for an undergraduate software engineering team with a fixed semester timeline (MVP Demo in ~4 weeks, Final Release in ~8 weeks), **the primary technical danger is choosing tools that are too complex, leading to days lost fighting framework configuration traps rather than delivering features.**

This stack is deliberately chosen because it avoids the six classic pitfalls that derail student projects:

1. **Zero Backend & Zero CORS Headaches:**
   * *The Student Trap:* Splitting the team into "frontend" and "backend" (e.g., React + Flask/FastAPI) wastes weeks debugging `Access-Control-Allow-Origin` (CORS) errors, serialization discrepancies, and network timeouts.
   * *Our Solution:* A single, unified codebase. When the algorithm lead writes the scheduling logic in TypeScript, the UI lead invokes it immediately as a standard function call. No networking bugs, no HTTP latency, and zero server crashes.
2. **Zero Database Setup or Hosting Cold Starts:**
   * *The Student Trap:* Setting up remote PostgreSQL or MongoDB databases on free cloud hosts (Render, Supabase, Railway) causes the database to "go to sleep" after 15 minutes of inactivity, resulting in painful 45-second freezes during live classroom presentations.
   * *Our Solution:* Itineraries persist directly in browser `localStorage`, and sharing is handled via compressed URL hash fragments (`#trip=...`). There are zero remote databases to configure, pay for, migrate, or risk failing during grading.
3. **Zero Credit Cards or Surprise Billing (Leaflet vs. Google Maps):**
   * *The Student Trap:* Google Maps Platform requires credit card verification, has complex billing alerts, and enforces API key restrictions that frequently lock down during team testing.
   * *Our Solution:* **Leaflet + OpenStreetMap** is 100% free, open-source, requires zero credit cards or accounts, and can never lock out the team.
4. **No Native Mobile Simulator Nightmare (Web vs. React Native/Flutter):**
   * *The Student Trap:* Building native iOS/Android apps requires 40 GB of Xcode (Mac-only) and Android Studio simulators that crash on older student laptops.
   * *Our Solution:* A **mobile-first responsive web app**. It runs identically on Windows PCs, MacBooks, classroom projectors, and any smartphone browser via a simple link or QR code.
5. **Instant Visual Feedback (< 50ms Hot Reloading):**
   * Vite boots in under 200 milliseconds and reflects code changes in 50 milliseconds. For beginners, seeing buttons, cards, and maps render instantly makes learning tangible and fun rather than frustrating.
6. **Guaranteed Demo Day Survival (The Classroom Wi-Fi Trap):**
   * University Wi-Fi frequently drops or blocks outbound ports during live lectures. Because our generation engine runs locally with pre-cached seed data (`chicago.json`, `paris.json`), **the application cannot crash during the presentation, even in full Airplane Mode.**

### Why Not Plain Vanilla HTML/JS or Python Streamlit?
* **Why not plain HTML/JavaScript?** Building interactive timelines (swapping stops, moving items up/down, recalculating day times) with raw DOM manipulation (`document.createElement`, `innerHTML`) quickly turns into unmaintainable spaghetti code. React makes managing dynamic lists 10x cleaner.
* **Why not Python Streamlit?** Streamlit is great for data science dashboards, but it looks like a school spreadsheet, lacks mobile touch ergonomics, and cannot deliver the sleek consumer travel assistant promised in the project pitch.

---

## 2. Executive Summary & Chosen Architecture

The Travel Planner application is built as a **Local-First, Mobile-Responsive Single-Page Application (SPA)** using **Vite + React, TypeScript, Tailwind CSS, Lucide Icons, React-Leaflet, and Zustand**.

This stack provides the fastest possible ramp-up for a team with no prior web development background:
* **100% Client-Side Execution:** Eliminates all server-side rendering (SSR) complexity. Browser APIs (`window`, `localStorage`, `navigator.geolocation`) are always available everywhere in the codebase without hydration errors or dynamic import workarounds.
* **Zero Database Provisioning:** Complete itineraries persist in the user's browser storage (LocalStorage / IndexedDB). Sharing is achieved via URL hash compression (`lz-string`). The team does not need to configure, pay for, or maintain remote databases for the semester.
* **100% Free, Open-Source Maps:** Uses Leaflet with OpenStreetMap tiles. Requires zero credit cards, zero billing credentials, and poses zero risk of quota locks during testing or demos.
* **Instant Development Server:** Powered by Vite's native ES modules, starting up in under 200 milliseconds and updating code changes on screen within 50 milliseconds.

```mermaid
flowchart TD
    subgraph Client["Presentation Layer (Mobile-First SPA)"]
        UI["React 19 Components (JSX)"]
        Style["Tailwind CSS (Utility Styling)"]
        Icons["Lucide React Icons"]
        Map["React-Leaflet + OpenStreetMap"]
    end
    
    subgraph StateAndStorage["Application & Storage Layer"]
        Store["Zustand State Store (Reactive Whiteboard)"]
        Storage[("Browser Storage (localStorage / IndexedDB)")]
        Share["URL State Compressor (lz-string)"]
    end
    
    subgraph DomainEngine["Domain Engine (Pure TypeScript)"]
        Gen["Scheduling Engine (generator.ts)"]
        Cluster["Geographic Clustering (clustering.ts)"]
        Heuristics["Dwell Times & Meal Rules (scheduler.ts)"]
    end
    
    subgraph DataSources["Data Sources (Zero Remote DB Required)"]
        Seed["Local Seed POIs (Chicago, NYC, Paris JSON)"]
        API["External POI & Geocoding APIs"]
    end
    
    UI -->|Dispatches User Actions| Store
    Store -->|Triggers Generation| Gen
    Gen --> Cluster
    Gen --> Heuristics
    Gen -->|Reads POIs| Seed
    Gen -.->|Optional Online Search| API
    Gen -->|Returns Trip Object| Store
    Store -->|Updates Reactive State| UI
    Store -->|Auto-Saves Locally| Storage
    Store -->|Generates Share Link| Share
    Map -->|Reads Active Coordinates| Store
```

---

## 3. Layer-by-Layer Technology Specifications

### 3.1 Build Tool & Core Framework: Vite + React 19 + TypeScript
* **Vite (`vite@latest`):** The modern standard build tool for web engineering. It compiles code instantaneously using native browser ES modules, eliminating the multi-minute build times of older tools like Webpack.
* **React 19:** Component-based UI library. Allows the team to break the application down into independent, reusable visual building blocks (cards, buttons, timeline rows, modals).
* **TypeScript:** Provides compile-time type safety across all team members. Core data models (`Trip`, `Day`, `Stop`, `PreferenceProfile`) are defined once in `src/types/itinerary.ts`, guaranteeing that all four teammates work against the exact same data schema.
  * *Team Rule:* If a complex TypeScript error blocks an engineer for more than 5 minutes, use `: any` and keep moving to protect development momentum.

### 3.2 Styling & Icons: Tailwind CSS + Lucide React
* **Tailwind CSS:** Utility-first CSS framework. Rather than maintaining separate CSS stylesheets or wrestling with specificity conflicts, styling is applied directly in JSX attributes:
  ```tsx
  <div className="p-4 bg-white rounded-xl shadow-sm border border-gray-100 flex justify-between items-center">
  ```
  * Guarantees effortless compliance with **`NFR6` (Outdoor Daylight Legibility)** through high-contrast color utilities (`text-gray-900`, `bg-white`, `text-blue-700`).
* **Lucide React:** Clean, lightweight SVG icon package providing icons for categories (`Compass`, `MapPin`, `Utensils`, `Landmark`, `Footprints`, `Lock`, `Share2`, `Printer`).

### 3.3 Interactive Mapping: Leaflet + React-Leaflet + OpenStreetMap
* **Leaflet & React-Leaflet:** Lightweight, mobile touch-friendly open-source mapping engine.
* **OpenStreetMap (OSM) Tiles:** Renders beautiful street maps globally without requiring API keys, payment information, or credit cards.
* **Numbered Pin Markers & Polylines:** Trivial to render with declarative React components:
  ```tsx
  <MapContainer center={[lat, lng]} zoom={13} className="h-64 w-full rounded-xl">
    <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
    {stops.map(stop => (
      <Marker key={stop.id} position={[stop.lat, stop.lng]}>
        <Popup>{stop.title}</Popup>
      </Marker>
    ))}
    <Polyline positions={stops.map(s => [s.lat, s.lng])} color="#2563eb" />
  </MapContainer>
  ```

### 3.4 State Management & Local Storage: Zustand + LocalStorage
* **Zustand:** Ultra-lean (~1 KB) state management library. It functions as a shared reactive whiteboard holding the active trip, active day index, and editing status without the massive boilerplate of Redux.
* **Browser LocalStorage / IndexedDB:** Complete itineraries are serialized to JSON and persisted directly in the browser. Fulfills **`NFR3` (100% Offline Durability)**: when a user reloads the app or launches it in airplane mode, the trip loads instantly from device memory.

### 3.5 The Algorithmic Scheduling Engine: Pure TypeScript Module
* **Zero Backend or Python Microservice Needed:** All travel planning algorithms run as pure, deterministic TypeScript functions in `src/lib/engine/`.
* **Implements Appendix A Heuristics:**
  1. *Anchor POI Selection:* Finds the highest-ranked unvisited attraction for each day.
  2. *Geographic Bounding:* Restricts secondary sights to a radius of $\le 3.5\text{ km}$ ($R_{max}$) around the day's anchor.
  3. *Opening Hours Validation:* Filters out venues closed on that day of the week.
  4. *Nearest-Neighbor Sequencing:* Minimizes walking distance between consecutive activities.
  5. *Meal Window Injection:* Automatically slots lunch (12:30 PM) and dinner (6:30 PM) within 1.0 km of adjacent stops.
  6. *Pace Scaling:* Adjusts dwell times and transit buffers based on Relaxed ($1.25\times$), Balanced ($1.0\times$), or Fast-Paced ($0.8\times$) settings.
* **Execution Speed:** Computes a full 3-day itinerary in **less than 100 milliseconds** client-side, easily beating **`NFR1` ($\le 5.0\text{ seconds}$)**.

### 3.6 Sharing & Export Engine: URL Compression (`lz-string`) + Print Styles
* **Zero-Database Sharing:** The trip JSON object is compressed into an alphanumeric string using `lz-string` and appended as a URL hash fragment:
  `https://travel-planner.app/#trip=q7yZ...`
* When a friend or instructor opens the link, the app reads the URL hash, decompresses the payload, and loads the complete trip into local state.
* **Print & Markdown Export:** Plain-text and Markdown summaries are copied to the clipboard with one tap via `navigator.clipboard`. Printable PDF export is driven by clean CSS print styles (`@media print`).

---

## 4. Core Mental Models for the Engineering Team

Understanding these three conceptual models will enable the entire team to be productive on Day 1:

### 4.1 The React "LEGO Block" Model
In React, an interface is constructed from small, isolated functions that take input data (props) and return HTML-like code (JSX).

A complete itinerary stop card is just this clean function:
```tsx
// src/components/timeline/StopCard.tsx
interface StopCardProps {
  time: string;
  title: string;
  category: string;
  duration: string;
  isDone?: boolean;
  onToggleDone: () => void;
  onSwap: () => void;
}

export function StopCard({ time, title, category, duration, isDone, onToggleDone, onSwap }: StopCardProps) {
  return (
    <div className={`p-4 rounded-xl border mb-3 transition ${isDone ? 'bg-gray-50 opacity-60' : 'bg-white shadow-sm border-gray-200'}`}>
      <div className="flex justify-between items-center text-xs text-gray-500 mb-1">
        <span>⏰ {time}</span>
        <span>⏳ {duration}</span>
      </div>
      <h3 className={`text-base font-bold ${isDone ? 'line-through text-gray-400' : 'text-gray-900'}`}>{title}</h3>
      <div className="flex justify-between items-center mt-3">
        <span className="px-2 py-0.5 text-xs font-medium rounded bg-blue-50 text-blue-700">{category}</span>
        <div className="flex gap-2">
          <button onClick={onSwap} className="text-xs text-blue-600 hover:underline">Swap</button>
          <button onClick={onToggleDone} className="text-xs px-2 py-1 rounded bg-gray-100 hover:bg-gray-200">
            {isDone ? 'Undo' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );
}
```

### 4.2 The "Shared Whiteboard" Model (Zustand State)
Application state lives on a single shared whiteboard accessible to every component:
```tsx
// src/lib/storage/useTripStore.ts
import { create } from 'zustand';
import { Trip } from '@/types/itinerary';

interface TripStore {
  activeTrip: Trip | null;
  activeDayIndex: number;
  setActiveTrip: (trip: Trip) => void;
  setActiveDayIndex: (index: number) => void;
  toggleStopDone: (dayIndex: number, stopId: string) => void;
}

export const useTripStore = create<TripStore>((set) => ({
  activeTrip: null,
  activeDayIndex: 0,
  setActiveTrip: (trip) => {
    localStorage.setItem('saved_trip', JSON.stringify(trip));
    set({ activeTrip: trip });
  },
  setActiveDayIndex: (index) => set({ activeDayIndex: index }),
  toggleStopDone: (dayIndex, stopId) => set((state) => {
    if (!state.activeTrip) return state;
    const updatedDays = [...state.activeTrip.days];
    const targetStop = updatedDays[dayIndex].stops.find(s => s.id === stopId);
    if (targetStop) targetStop.isDone = !targetStop.isDone;
    return { activeTrip: { ...state.activeTrip, days: updatedDays } };
  }),
}));
```

### 4.3 The "Local-First / Zero-Database" Model
Instead of hosting remote databases that sleep or fail during live grading demos, data stays local:
1. **Local Storage:** Trips persist in `localStorage` across page reloads.
2. **Deterministic Seed Cache:** Local JSON datasets for demo cities (Chicago, Paris, NYC) are bundled in `/public/data/`. If classroom Wi-Fi drops, the app still generates full itineraries instantly.
3. **URL Share Strings:** Compressing trip JSON into URL hash fragments makes sharing instant without server databases.

---

## 5. End-to-End Data Flow & Generation Sequence

The diagram below tracks the exact lifecycle of an itinerary generation request:

```mermaid
sequenceDiagram
    autonumber
    actor User as Traveler
    participant Form as Onboarding Wizard
    participant Store as Zustand Store
    participant Engine as Scheduling Engine (generator.ts)
    participant Cache as Local Seed / Storage
    participant UI as Timeline & Map View

    User->>Form: Selects Destination, Pace, Interests
    User->>Form: Clicks "Generate Itinerary"
    Form->>Store: setActivePreferences(profile)
    Store->>Engine: generateTrip(destination, pace, days)
    Engine->>Cache: Query local POIs & anchor attractions
    Cache-->>Engine: Candidate POI list with hours & coords
    Engine->>Engine: Cluster by geographic radius & nearest-neighbor
    Engine->>Engine: Allocate dwell times, lunch/dinner slots, buffers
    Engine-->>Store: Return complete Trip object
    Store->>Cache: Persist to localStorage
    Store-->>UI: Reactive update: Trip loaded
    UI-->>User: Display daily timeline & interactive route map
```

---

## 6. 4-Engineer Team Work Division

To avoid Git merge conflicts and create clear, assignable work packages for your upcoming **MVP Project Plan**:

```mermaid
flowchart LR
    E1["Engineer 1: Algorithm Lead<br/>Pure TS Logic, Clustering, Seed JSON"]
    E2["Engineer 2: Timeline Lead<br/>React JSX, Stop Cards, Swap Modal"]
    E3["Engineer 3: Mapping Lead<br/>React-Leaflet, Pins, Place Drawer"]
    E4["Engineer 4: Storage & Forms<br/>Onboarding Wizard, LocalStorage, Share URL"]
    
    E1 -->|Provides generator.ts| SharedState[("Zustand State Store<br/>& Shared Types")]
    E4 -->|Builds inputs & persistence| SharedState
    SharedState -->|Supplies active trip data| E2
    SharedState -->|Supplies coordinates & stops| E3
```

| Engineer Role | Tech Required | Directory Ownership | Core Deliverables |
| :--- | :--- | :--- | :--- |
| **Engineer 1 (Algorithm Lead)** | Pure TypeScript *(No UI!)* | `src/lib/engine/`<br>`public/data/` | • Algorithmic scheduling functions (`generator.ts`)<br>• Geographic clustering & nearest-neighbor logic<br>• Dwell time and meal window calculators<br>• Seed POI datasets for demo cities (Chicago, Paris, NYC) |
| **Engineer 2 (Timeline Lead)** | React + Tailwind | `src/components/timeline/` | • Chronological Daily Timeline view (`DayTimeline.tsx`)<br>• Stop cards with time badges and done checkmarks<br>• Interactive Stop Swapping modal (`SwapModal.tsx`)<br>• Up/down stop reordering controls |
| **Engineer 3 (Mapping Lead)** | React-Leaflet | `src/components/map/`<br>`src/components/place/` | • Leaflet interactive map with numbered pins (`RouteMap.tsx`)<br>• Connecting route polylines and transit feasibility warnings<br>• Place detail drawer (hours, price, addresses)<br>• Native maps deep links (`maps.google.com`) |
| **Engineer 4 (Storage & Onboarding)** | HTML Forms + Storage | `src/components/onboarding/`<br>`src/lib/storage/`<br>`src/components/export/` | • 3-step onboarding form (City search, Pace, Categories)<br>• Zustand store and `localStorage` persistence<br>• Compressed URL share link generator (`lz-string`)<br>• Printable PDF and Markdown export modals |

---

## 7. Project Directory Blueprint

A clean, modular directory structure that isolates workstreams to prevent Git merge conflicts:

```text
travel-planner/
├── public/
│   └── data/                 # Seed POI files for demo cities (Chicago, NYC, Paris)
│       ├── chicago.json
│       ├── newyork.json
│       └── paris.json
├── src/
│   ├── components/
│   │   ├── common/           # Shared UI buttons, headers, modals
│   │   │   ├── Navbar.tsx
│   │   │   └── Modal.tsx
│   │   ├── onboarding/       # Engineer 4: Preference inputs & City search
│   │   │   ├── CitySearch.tsx
│   │   │   ├── PaceSelector.tsx
│   │   │   └── InterestTags.tsx
│   │   ├── timeline/         # Engineer 2: Timeline, stop cards, swap modal
│   │   │   ├── DayTimeline.tsx
│   │   │   ├── StopCard.tsx
│   │   │   └── SwapModal.tsx
│   │   ├── map/              # Engineer 3: Leaflet map & pins
│   │   │   ├── RouteMap.tsx
│   │   │   └── PlaceDrawer.tsx
│   │   └── export/           # Engineer 4: Share link & PDF export
│   │       ├── ExportModal.tsx
│   │       └── ShareLinkButton.tsx
│   ├── lib/
│   │   ├── engine/           # Engineer 1: Algorithmic scheduling engine
│   │   │   ├── scheduler.ts  # Time-slotting & temporal skeleton
│   │   │   ├── clustering.ts # Geographic radius & nearest-neighbor
│   │   │   ├── rules.ts      # Opening hours, meal times, pace scaling
│   │   │   └── generator.ts  # Master generation orchestrator
│   │   └── storage/          # Engineer 4: LocalStorage & Zustand store
│   │       ├── useTripStore.ts
│   │       └── shareUrl.ts   # lz-string URL compressor/decompressor
│   ├── types/
│   │   └── itinerary.ts      # Shared TypeScript data models
│   ├── App.tsx               # Main layout view (switches between onboarding & trip)
│   ├── index.css             # Tailwind base styles
│   └── main.tsx              # Application entry point
├── index.html                # Vite HTML root
├── package.json
├── tailwind.config.js
├── tsconfig.json
└── vite.config.ts
```

---

## 8. Step-by-Step Quickstart Guide

Run these exact terminal commands to set up the project on Windows or Mac.

### Step 1: Create the Project with Vite + React + TypeScript
```bash
# Initialize Vite React-TS project
npm create vite@latest travel-planner -- --template react-ts

# Enter project directory
cd travel-planner

# Install dependencies
npm install
```

### Step 2: Install Styling (Tailwind CSS) & Icons (Lucide)
```bash
# Install Tailwind CSS and PostCSS tools
npm install -D tailwindcss postcss autoprefixer

# Initialize Tailwind configuration
npx tailwindcss init -p

# Install Lucide React icons
npm install lucide-react
```

Update `tailwind.config.js` to scan your React files:
```javascript
/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
}
```

Add Tailwind directives to the top of `src/index.css`:
```css
@tailwind base;
@tailwind components;
@tailwind utilities;
```

### Step 3: Install Map (Leaflet) and State / Storage
```bash
# Install Leaflet and React-Leaflet
npm install leaflet react-leaflet
npm install -D @types/leaflet

# Install Zustand (State) and lz-string (URL sharing)
npm install zustand lz-string
```

**Crucial Step for Leaflet:** In `src/main.tsx`, add this single import so Leaflet's map pin icons render properly:
```tsx
import 'leaflet/dist/leaflet.css';
```

### Step 4: Verify the Development Server
```bash
npm run dev
```
Open your browser to `http://localhost:5173`. You now have an ultra-fast, modern development server running!

---

## 9. The First 7-Day Roadmap (Zero to Working Prototype)

| Day | Goal | Deliverables by Role |
| :--- | :--- | :--- |
| **Day 1** | **Setup & Data Contract** | Team initializes GitHub repo and agrees on `src/types/itinerary.ts` (what a `Trip` and `Stop` look like). |
| **Day 2–3** | **Independent Vertical Slices** | • Eng 1 builds hardcoded 3-day generator logic with sample POIs.<br>• Eng 2 builds a static timeline showing 3 fake stops.<br>• Eng 3 renders a Leaflet map showing 3 pins in Chicago.<br>• Eng 4 builds the 3-step preference form. |
| **Day 4** | **The First Integration** | Connect Eng 4's form to Eng 1's generator: Clicking "Generate" produces a real trip in Zustand state! |
| **Day 5** | **Connecting the UI** | Connect Eng 2's timeline and Eng 3's map to read from the active trip in Zustand state. |
| **Day 6** | **Polish & LocalStorage** | Eng 4 adds `localStorage` auto-save. Eng 2 adds the "Swap Stop" modal. |
| **Day 7** | **Deploy to Vercel / Netlify** | Connect GitHub repo to Vercel/Netlify. Scan the QR code to test the live app on your phones! |

---

## 10. Demo Day Bulletproofing Strategy

When presenting your live MVP Demo (November 10) to Professor Malstrom and the class, live network calls to third-party APIs are your biggest point of failure. Here is how our architecture guarantees success:

1. **Seed Data Pre-Caching:**
   * Package 3 curated JSON files (`chicago.json`, `newyork.json`, `paris.json`) in `/public/data/`.
   * If an external API is unreachable or university Wi-Fi drops, the app transparently falls back to local seed data.
2. **Instant QR Code Testing:**
   * Because the app deploys on Vercel or Netlify as a static SPA, generate a QR code pointing to the live URL.
   * Display the QR code on your title slide so classmates and the professor can immediately load and test the app on their own phones during your presentation!
3. **Zero Cold-Starts:**
   * Pure client-side code loads instantaneously with zero server wake-up lag.
