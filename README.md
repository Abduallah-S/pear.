# 🍐 Pear — Automated Travel Itinerary Planner

> **Course:** CISC 3171 – Introduction to Software Engineering  
> **Team:** Pear (Menachem, Abduallah, Derek, Angel)  
> **Target:** Local-First, Mobile-Responsive Travel Planner Web Application  
> **Core Principle:** Maximum developer velocity, zero backend/DevOps overhead, 100% offline durability.

---

## 📖 About Pear

Planning a vacation or spontaneous weekend trip often involves hours of manual research—scanning countless review sites, calculating transit distances, and stitching together schedules.

**Pear** is a mobile-responsive web assistant that generates balanced, personalized multi-day vacation plans in seconds. Users specify their destination (NYC MVP), pacing style (Relaxed, Moderate, Packed), and categories of interest. Pear's deterministic synthesis engine groups attractions geographically, inserts realistic meal and transit windows, and allows users to swap, reorder, or customize stops on an interactive timeline—all fully functional offline.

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

- **100% Client-Side SPA:** Zero remote servers, zero microservices, and zero CORS errors.
- **100% Offline Durability:** Generated itineraries persist directly to IndexedDB. The app can be refreshed in airplane mode without losing state.
- **Pre-Seeded Regional Dataset:** Point-of-interest data is loaded from `public/data/nyc_venues.json`, eliminating external API rate limits, billing traps, and classroom Wi-Fi dropouts during presentations.

---

## 🚀 Quickstart Guide

Get the project running locally in three commands:

```bash
# 1. Clone the repository
git clone https://github.com/elginator/pear.git
cd pear

# 2. Install dependencies
npm install

# 3. Start the local development server
npm run dev
```

Open your browser to `http://localhost:5173`.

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
