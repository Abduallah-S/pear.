# 🍐 Pear — Automated Travel Itinerary Planner

> **Course:** CISC 3171 – Introduction to Software Engineering  
> **Team:** Pear (Menachem, Abduallah, Derek, Angel)  
> **Target:** Local-First, Mobile-Responsive Travel Planner Web Application  
> **Core Principle:** Maximum developer velocity, zero backend/DevOps overhead, 100% offline durability.

---

## 📖 About Pear

Planning a vacation or spontaneous weekend trip often involves hours of manual research—scanning countless review sites, calculating transit distances, and stitching together schedules.

**Pear** is a mobile-responsive web assistant that generates balanced, personalized multi-day vacation plans in seconds. Users specify their destination (NYC MVP), pacing style (Relaxed, Moderate, Packed), and categories of interest. Pear's deterministic synthesis engine groups attractions geographically, inserts realistic meal and transit windows, and allows users to swap, reorder, or customize stops on an interactive timeline—all available offline for local trips. Optional Geoapify discovery and live generation require a connection.

---

## ⚡ Tech Stack & Architecture

| Technology                | Purpose                                                             |
| :------------------------ | :------------------------------------------------------------------ |
| **React 19 + TypeScript** | Component-based UI and compile-time contract safety                 |
| **Vite**                  | Sub-200ms development server and production bundler                 |
| **Tailwind CSS v4**       | Utility-first styling optimized for high-contrast mobile legibility |
| **Lucide React**          | Lightweight, accessible SVG icons                                   |
| **Dexie.js (IndexedDB)**  | High-performance, offline client-side storage persistence           |

### Architectural Highlights

- **Client-side SPA:** Pear runs the scheduler in the browser. Optional live discovery uses Geoapify, and optional sharing uses Supabase.
- **100% Offline Durability:** Generated itineraries persist directly to IndexedDB. The app can be refreshed in airplane mode without losing state.
- **Curated NYC catalog:** Pear bundles 40 venues and their companion availability records for offline planning.

---

## 🚀 Quickstart Guide

Get the project running locally in three commands:

```bash
# 1. Clone the repository
git clone https://github.com/elginator/pear.git
cd pear

# 2. Install dependencies
npm ci

# 3. Start the local development server
npm run dev
```

Open your browser to `http://localhost:5173`.

## Set up optional live discovery

1. Create a free project in [Geoapify MyProjects](https://myprojects.geoapify.com/).
2. Set `VITE_GEOAPIFY_API_KEY` in the ignored `.env.local` file. See [.env.example](.env.example) for the variable name.
3. In MyProjects, restrict the key to the development and deployed browser origins or HTTP referrers you use. Use separate keys for local development and deployment. Restart Vite after changing the key. [Geoapify key restrictions](https://myprojects.geoapify.com/help/api-keys/)
4. For a deployment, supply `VITE_GEOAPIFY_API_KEY` at build time. Vite embeds this value in the client bundle, so browser users can see it. Keep it out of Git, test fixtures, screenshots, and request logs. A CORS setting alone does not restrict use of the key.

The curated planner works without configuration. Supabase sharing has separate optional build variables, `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

### Discover and schedule live places

- **Find places nearby** searches all five NYC boroughs by address, landmark, neighborhood, or map location. Search within a radius or move the map and choose **Search This Area**. Each **Load more** click requests one additional page. **Add a stop** and **Swap** also offer discovery.
- **Generate with live venues** searches Manhattan around the selected anchor or the default Flatiron anchor. Pear admits only venues with a usable provider-reported window common to all seven days. If the live pool fails or offers no improvement, Pear can generate from the curated catalog and identifies that fallback.
- Provider hours can be stale or incomplete. Pear excludes unsupported dates and schedules from live automatic generation. Places with unverified hours can still be added manually. Live prices are unknown, and visit durations and walking times are estimates.
- A generation attempt uses up to six Places pages and 12 default Details calls, about 18 credits at current rates. Autocomplete, explicit nearby searches, and map tiles also count against the Geoapify project allowance. The application spaces requests within each tab, so monitor shared project usage in MyProjects. [Geoapify pricing details](https://www.geoapify.com/pricing-details/)
- After the production app has been cached, the curated planner and saved local itineraries work offline. Saved live stops retain their venue snapshot and attribution. Offline reload and editing use local data. New live searches, map tiles, and shared-trip synchronization require a connection. Pear's service worker precaches the app and catalog and does not cache Geoapify responses or tiles.
- Geoapify and OpenStreetMap credits appear with provider results, maps, and saved live venues. The bundled NYC and Manhattan boundary assets record their OpenStreetMap source and license. Routing integration (G6) is deferred.

### Run regression checks

Run `npm test`, `npm run build`, `npm run typecheck`, and `npm run lint`. The unit and integration suites use fixtures by default. Live API smoke tests require explicit opt-in and consume project credits.

To run the mocked Chromium flows, install the browser and start a preview with a fixture key.

```bash
npx playwright install chromium
VITE_GEOAPIFY_API_KEY=pear-browser-fixture npm run build
npm run preview -- --host 127.0.0.1 --port 4180 --strictPort
```

In another terminal, run:

```bash
PEAR_PREVIEW_URL=http://127.0.0.1:4180 npm run test:browser:discovery
PEAR_PREVIEW_URL=http://127.0.0.1:4180 node tests/browser/live-generation.mjs
```

For the missing-key check, build with `VITE_GEOAPIFY_API_KEY=`, restart the preview, and run the discovery command with `PEAR_DISCOVERY_MISSING_KEY=1` as well.

### Known issues

- The three-day Packed stress case can reach the scheduler's existing search limit with either venue pool. Pear shows a generation error when it cannot complete a trip. Choose fewer days or a lighter pace.
- The baseline TransitDivider omits the high-transit warning required above 45 minutes. Its unit test catches the omission at 46 minutes.
- Three legacy browser scripts fail on the committed baseline. Manual customization uses an outdated default itinerary fixture. Acceptance equates the entire gap between stops with transit even when a meal window adds a wait. The venues script uses obsolete accessible button names. The current discovery and live-generation regression scripts cover the supported flows.

---

## 👥 Team Workstreams & Feature Ownership

To prevent Git merge conflicts, the codebase is partitioned into four independent vertical slices:

| Member        | Workstream Slice                         | Primary Directories & Files                                                             |
| :------------ | :--------------------------------------- | :-------------------------------------------------------------------------------------- |
| **Menachem**  | **Trip Setup, Storage & DevOps**         | `src/components/onboarding/`<br>`src/lib/storage/`<br>`src/App.tsx`<br>`vite.config.ts` |
| **Abduallah** | **Schedule Synthesis Engine**            | `src/engine/scheduler.ts`<br>`src/engine/haversine.ts`<br>`src/components/summary/`     |
| **Derek**     | **Interactive Timeline & Recalculation** | `src/components/timeline/`<br>`src/engine/recalculate.ts`                               |
| **Angel**     | **Venues, Inspection Modal & Seed Data** | `src/components/venues/`<br>`public/data/nyc_venues.json`<br>`src/lib/venueFilters.ts`  |

---

## 📂 Project Structure

```text
pear/
├── .github/
│   ├── workflows/ci.yml         # GitHub Actions automated build verification
│   └── PULL_REQUEST_TEMPLATE.md # PR checklist auto-injected on every PR
├── docs/                        # Project plan, requirements, pitch & architecture specs
│   ├── pitch.md
│   ├── Project Plan.md
│   ├── Requirements Doc.md
│   └── tech_stack.md
├── public/
│   └── data/                    # Curated seed POI datasets (e.g., nyc_venues.json)
├── src/
│   ├── assets/                  # Static visual assets and icons
│   ├── components/              # UI components grouped by feature slice
│   │   ├── common/              # Shared UI primitives (buttons, cards, badges)
│   │   ├── onboarding/          # Menachem: Trip setup form & preferences
│   │   ├── summary/             # Abduallah: Daily summary bar & transit alerts
│   │   ├── timeline/            # Derek: Multi-day timeline & activity cards
│   │   └── venues/              # Angel: Venue detail modals & quick-add drawer
│   ├── data/
│   │   └── mockTrip.ts          # Static sample trip fixture for Day 1 UI development
│   ├── engine/                  # Pure TypeScript domain algorithms (pure logic, no UI)
│   │   ├── scheduler.ts         # Deterministic itinerary generator
│   │   ├── haversine.ts         # Geographic clustering & distance math
│   │   └── recalculate.ts       # Time shifting & gap recalculation on stop edits
│   ├── lib/
│   │   ├── storage/             # IndexedDB / localStorage persistence (Dexie.js)
│   │   └── venueFilters.ts      # Venue operating hours & category helpers
│   ├── types/
│   │   └── trip.ts              # FROZEN team data contracts (TripState, Venue, Stop)
│   ├── App.tsx                  # Root layout & workstream integration hub
│   └── main.tsx                 # React DOM root entry point
├── AGENTS.md                    # Instructions & guardrails for AI coding assistants
├── CONTRIBUTING.md              # Team Git workflow guide & daily terminal cheat sheet
├── TASKS.md                     # Master MVP task backlog & team checklists
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## 📜 Team Guides & Documentation

- **[TASKS.md](TASKS.md):** Master MVP task backlog, individual checklists, and milestone dates.
- **[CONTRIBUTING.md](CONTRIBUTING.md):** Step-by-step Git workflow (trunk-based feature branches, branch naming, PR checklist).
- **[AGENTS.md](AGENTS.md):** Rules and boundaries for AI coding assistants (Cursor, Windsurf, Copilot, Antigravity).
- **[Data Contract](src/types/trip.ts):** The single source of truth for all shared TypeScript models.
- **[docs/](docs/):** In-depth pitch, tech stack specification, requirements, and semester project plan.

---

## 🛠️ Available Scripts

- `npm run dev` — Starts the local Vite development server with hot-module reloading.
- `npm run build` — Compiles TypeScript (`tsc -b`) and bundles for production (`vite build`).
- `npm run lint` — Runs ESLint across all source files.
- `npm run format` — Formats all files using Prettier.
- `npm run preview` — Previews the production build locally.
