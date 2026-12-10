# Pear architecture

Pear is a React single-page application. Discovery and scheduling run in the browser. There is no Pear application server. Geoapify and Supabase are optional services.

## Stack

| Area                      | Implementation                                               | Role                                                                                 |
| ------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| UI                        | React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React    | Responsive client application                                                        |
| Globe and maps            | D3 Geo, Leaflet                                              | Local globe; explicit handoff to an interactive street map                           |
| Places and routes         | Geoapify                                                     | Optional worldwide search, geocoding, street tiles, and eligible route geometry      |
| Venue photography         | Bundled assets, Wikidata, Wikipedia, Wikimedia Commons       | Display a photo only after venue, source, and license checks; show attribution       |
| Scheduling                | TypeScript modules in `src/engine/` and `src/lib/discovery/` | Build and edit schedules without React or storage dependencies in the core scheduler |
| Local data                | Dexie / IndexedDB, with localStorage fallback                | Active itinerary, cached provider results, and selected places                       |
| Offline app shell         | `vite-plugin-pwa` service worker                             | Precaches the application and bundled catalog                                        |
| Optional account services | Supabase Auth, Postgres, RPC, Realtime                       | Save account itineraries and synchronize shared trips                                |

## Data flow

```mermaid
flowchart LR
  Person[Traveler] --> UI[React application]
  UI -->|select places| Discovery[Discovery and validation]
  Catalog[Bundled NYC catalog] --> Discovery
  Geo[Geoapify Places and geocoding] --> Discovery
  Discovery --> Scheduler[Client-side scheduling]
  Scheduler -->|hours, meal, pace, geography| Itinerary[Itinerary and timeline]
  Itinerary --> Local[Dexie / IndexedDB]
  Local -. fallback .-> BrowserStore[localStorage]
  UI --> Globe[D3 Geo globe]
  Globe -->|explicit map action| Leaflet[Leaflet street map]
  Geo -->|tiles and eligible routes| Leaflet
  Photos[Wikidata / Wikipedia / Commons] -->|verified, attributed photo| Venue[Venue details]
  UI -->|optional account save and share| Supabase[Supabase Auth / Postgres / Realtime]
  PWA[Service worker] -->|cached app and catalog| UI
```

## Scheduling and geography

- `src/engine/scheduler.ts` builds a deterministic schedule from its input venues and trip preferences. Discovery stays outside that scheduler.
- Automatic live generation admits venues with usable reported hours and evaluates candidates against meal windows, pace, trip length, geographic clustering, and estimated travel. It is bounded to 12 Places pages, 60 Details lookups, four scheduler runs, and a 45-second attempt.
- User-selected places are validated against the destination and must be within 22 straight-line miles. Country and time-zone metadata must match when both sides provide it. Day plans use destination-local clock times.
- Travel estimates are available offline. When configured, Geoapify route geometry is used for eligible walking, cycling, and driving legs up to 20 km. Transit choices and unavailable or ineligible routes keep an estimated connection. Successful route geometry is cached locally for up to seven days; request dispatches are limited to 12 per day and 30 per browser tab.

## Maps and photographs

- The globe draws bundled Natural Earth land geometry with D3 Geo. Dragging, keyboard input, zooming, and selecting a point do not call a provider. A reverse-geocoding lookup starts only after the traveler confirms **Use this location**.
- In the destination picker, Geoapify street tiles load only after the traveler chooses **Street map**. The globe and street view share a camera center and zoom approximation. The itinerary map fits the active day's known stops on entry and retains the user's later camera position during edits and route/photo updates.
- Venue photography is optional. A venue match, Commons file, depiction, and license must pass validation before the photo is shown. Credits include the source and license. Photo hints and verified results are cached; unavailable or unverified images fall back to the venue icon.

## Caching, API use, and offline behavior

- Discovery results are cached in IndexedDB and memory. Places cache entries expire after 15 minutes. Details without opening hours expire after six hours; details with hours expire after 24 hours. Failed or aborted lookups do not become successful cache entries.
- The live-generation limits above are application ceilings, not a promise of provider-credit cost. Search, Details, autocomplete, reverse-geocoding, route, tile, and photo requests may each consume provider quota. Check the current account allowance in Geoapify MyProjects.
- The production service worker precaches the app and bundled data. The service worker does not cache Geoapify responses or street tiles. Once cached, the curated NYC planner, local itineraries, saved venue snapshots, manual edits, and local route estimates work offline. New discovery, street tiles, fresh route geometry, uncached photos, and Supabase features require a connection.
- Dexie stores the active itinerary and request caches. localStorage is used for selected-place persistence and as a fallback for active-trip storage. Supabase account saving and shared-trip synchronization are separate from local autosave.

## Setup and verification

```bash
npm ci
npm run dev
```

Optional live discovery uses `VITE_GEOAPIFY_API_KEY`. Optional account saving and sharing use `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Apply the SQL migrations in `supabase/migrations/` to the Supabase project before enabling account features. Vite embeds client variables in the built app; use restricted public keys and never commit local secrets.

Run `npm test`, `npm run lint`, and `npm run build` for local checks. `node tests/browser/globe-integration.mjs` and `node tests/browser/fresh-travel.mjs` build local production previews with mocked provider responses. They verify the globe handoff, responsive trip flow, local persistence, routing, photo fallback, account flows, and offline PWA behavior without live Geoapify credits.

## Verified limits

- Automated browser tests mock Geoapify, Wikimedia, and Supabase interactions. A deployed API key, current account quota, production origin restrictions, and real-account authentication and sharing still need deployment-side checks.
- Geoapify venue hours can be stale or incomplete. Live prices, visit durations, and fallback travel times are estimates.
- Live discovery, street tiles, uncached media, routing, and cloud synchronization are unavailable offline. The local planner remains usable with cached app assets and local data.
- Three-day Packed generation can reach the scheduler's existing search limit with some venue pools; users may need a lighter pace or shorter trip.
