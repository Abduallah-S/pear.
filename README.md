# 🍐 Pear — Automated Travel Itinerary Planner

> **Course:** CISC 3171 – Introduction to Software Engineering  
> **Team:** Pear (Menachem, Abduallah, Derek, Angel)  
> **Target:** Local-first, mobile-responsive travel planner
> **Core Principle:** Plan locally by default; use optional services for live discovery and sharing.

---

## 📖 About Pear

Planning a vacation or spontaneous weekend trip often involves hours of manual research—scanning countless review sites, calculating transit distances, and stitching together schedules.

**Pear** creates one- to seven-day itineraries from places you select worldwide. It can also build a schedule from the bundled New York City catalog or eligible live venues near a searched destination. You can change transportation, add, swap, reorder, or remove stops, inspect venues and credited photographs, save trips locally, and optionally save trips to an account or share them. After the app has been cached, local planning and editing work offline. Live discovery, street tiles, routing, photo lookup, and cloud features need a connection.

---

## ⚡ Tech Stack & Architecture

| Technology                | Purpose                                                             |
| :------------------------ | :------------------------------------------------------------------ |
| **React 19 + TypeScript** | Component-based UI and compile-time contract safety                 |
| **Vite**                  | Sub-200ms development server and production bundler                 |
| **Tailwind CSS v4**       | Utility-first styling optimized for high-contrast mobile legibility |
| **Lucide React**          | Lightweight, accessible SVG icons                                   |
| **Dexie.js (IndexedDB)**  | High-performance, offline client-side storage persistence           |
| **D3 Geo + Leaflet**      | Local interactive globe and street-map workspace                    |
| **vite-plugin-pwa**       | App-shell and catalog precaching for offline use                    |
| **Supabase (optional)**   | Authentication, account itineraries, and shared-trip sync           |

### Architectural Highlights

- **Client-side planning:** The browser runs search orchestration, geographic checks, scheduling, stop edits, and travel estimates. Pear does not have a custom application server.
- **Local storage:** Dexie stores the active itinerary, provider caches, and routing data in IndexedDB. localStorage provides itinerary and selected-place fallbacks. Account and shared-trip data use optional Supabase services.
- **Curated catalog:** The app bundles the NYC venue catalog, availability data, and verified photo assets for offline planning.
- **Maps:** D3 Geo renders a Natural Earth globe without making requests. The user can explicitly open the Leaflet street map; map tiles and routed geometry come from Geoapify when configured.

See [the architecture and experience notes](docs/presentation-readiness.md) for the data flow, implemented motion techniques, and verified limits.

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

The curated planner works without configuration. Supabase account saving and sharing use the optional build variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

### Discover and schedule live places

- **Explore Places** autocompletes addresses, landmarks, neighborhoods, and cities worldwide. Choosing a location searches Food, Art, History, Nature, Architecture, and Nightlife. Move the map and choose **Search This Area** to search its bounds. Each category can load additional pages independently.
- Save places to a selection grouped by destination. In **Plan selected places**, choose a destination, assign places to one to three days, and optionally mark one lunch and one dinner per day. Pear explains conflicts before saving. If you have an active itinerary, confirm replacement after the draft passes validation. Your selections stay available.
- To add an Explore Places result to the active itinerary, choose **Add to Day** and select a day. Pear keeps the order of existing activities and protects assigned meals. **Add a stop** and **Swap** also offer discovery.
- For selected-place trips, compatible places must be within 22 straight-line miles of the destination and agree with its country and time zone when both are known. Automatic live generation searches a bounded area around the destination. Schedules use destination-local clock times. If time-zone metadata is unavailable, Pear labels the time zone as unverified. Travel times are estimates.
- **Generate with live venues** admits places with provider-reported opening hours that support the requested schedule. If the live pool fails or has no usable itinerary, Pear can generate from the curated NYC catalog and identifies that fallback when applicable.
- Provider hours can be stale or incomplete. Pear excludes unsupported dates and schedules from live automatic generation. Places with unverified hours can still be added manually. Live prices are unknown, and visit durations and walking times are estimates.
- Automatic live generation enforces application-side ceilings of 12 Places pages, 60 Details lookups, four scheduling attempts, and 45 seconds per attempt. These are request and time limits, not a guarantee of provider-credit cost. Autocomplete, reverse geocoding, routing, tiles, and photo enrichment can also use provider quota; check the current allowance in Geoapify MyProjects.
- After the production app has been cached, the curated planner and saved local itineraries work offline. Saved live stops retain their venue snapshot and attribution. Offline reload and editing use local data. New live searches, map tiles, and shared-trip synchronization require a connection. Pear's service worker precaches the app and catalog and does not cache Geoapify responses or tiles.
- Pear shows venue photos when it can verify the venue, photo, and license. Open **Photo credits** for the author, source, and license. When offline, a photo can display if the browser still has the thumbnail. Otherwise Pear shows the venue's category icon.
- Geoapify, OpenStreetMap, Natural Earth, and photograph credits are shown with the relevant maps, provider results, and saved venues.

### Run regression checks

Run the local checks:

```bash
npm test
npm run lint
npm run build
git diff --check
```

The Vitest suite skips opt-in live tests by default. The presentation browser checks build local production previews and mock external providers:

```bash
node tests/browser/globe-integration.mjs
node tests/browser/fresh-travel.mjs
```

These browser checks do not use live Geoapify credits. Other browser scripts may need a running preview; see the script header and `PEAR_PREVIEW_URL` instructions before running them.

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

### Known limitations

- The three-day Packed stress case can reach the scheduler's existing search limit with either venue pool. Pear shows a generation error when it cannot complete a trip. Choose fewer days or a lighter pace.
- Live discovery depends on Geoapify data and quota. Provider hours may be stale or incomplete, live prices are unknown, and travel durations remain estimates.
- Curated planning and saved local trips work offline after the app is cached. New live searches, street tiles, route lookups, photo lookups, and Supabase operations do not.
- A deployed Geoapify key and real Supabase account and sharing round trips still need deployment-side verification. Automated browser checks use mocks and do not validate production credentials.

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

## Pear branding and map artwork

The active assets live in `src/assets/branding/`. `PearBrand` uses
`pear-logo.svg` in the header. `pear-icon.svg` is the standalone pear.
`pear-map-pin.svg` places the same silhouette inside a location pin.
`pear-app-icon.svg` is the rounded-square icon for browser and installation
surfaces. The original PNG is archived byte-for-byte as `pear-logo-legacy.png`.
The two D1 SVGs are archived under `src/assets/branding/d1/`.

To replace the brand, edit the artwork in the active SVGs. Copy
`pear-app-icon.svg` to `public/favicon.svg`, then export the SVG at 512 × 512
pixels over a full-bleed forest-green background as `public/pear-install.png`.
Keep the pear inside the central maskable safe area. The HTML metadata and Vite
PWA manifest use those public filenames.

The neutral map uses [Natural Earth 1:110m land
polygons](https://www.naturalearthdata.com/downloads/110m-physical-vectors/110m-land/).
`src/assets/maps/world-land.json` comes from `ne_110m_land.geojson` in the
Natural Earth Vector v5.1.2 repository. It retains the land geometry, strips
properties, and rounds coordinates to two decimal places. Natural Earth data is
[public domain](https://www.naturalearthdata.com/about/terms-of-use/).

## Verify the Fresh Travel workspace

Run `node tests/browser/fresh-travel.mjs` with Playwright Chromium installed.
The script builds and serves two local production apps, checks the responsive
workspace and offline reload, and intercepts Geoapify and Supabase requests.
Set `PEAR_REVIEW_DIR` to choose where the screenshots are saved.

The D1–D2 browser fixture returned one identical SVG for every street tile,
which caused the repeated pattern in those screenshots. D2.1 screenshots use
transparent mocked tiles over the real bundled Natural Earth land layer.
The browser checks validate the requested XYZ coordinates and never reach
the live tile service.
