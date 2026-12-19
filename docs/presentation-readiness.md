# Presentation readiness

## End-to-end experience

The current flow starts on a D3 Geo globe. A traveler can search for a place or rotate and focus the globe without a provider request. **Use this location** confirms a map-picked point through the existing destination workflow. **Street map** explicitly hands the camera center to Leaflet and enables street tiles. The app then supports curated or live generation, stop edits, nearby discovery, venue details and credited photography, local save/resume, optional account saving, and shared trips.

The first itinerary map fits the active day's stops. Route geometry and photographs update independently of that camera. Edit feedback keeps stop focus, briefly highlights affected content, and announces the edit. Motion stops when a newer action takes over, and reduced-motion preferences remove nonessential animation.

## E1 motion and interaction techniques

This table records what is implemented, not every idea in the E1 assessment. “Partial” means the technique exists in a limited form or its performance/user outcome has not been measured.

| E1 technique               | Status                  | What Pear does                                                                                                                 |
| -------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Rolling numbers            | Not used                | Counts and times stay literal; changed totals get a brief emphasis.                                                            |
| Staggering                 | Implemented, restrained | The itinerary title and day summary reveal with a short delay. Stops remain immediately actionable.                            |
| Exaggeration               | Implemented, restrained | Edited cards and changed summary values receive a brief highlight; map pins do not bounce.                                     |
| Shared-element transitions | Not used                | The globe and street map share camera position, but do not morph into one another.                                             |
| Origin awareness           | Implemented             | Details and menus stay tied to their actions; Escape closes dialogs and focus returns to the opener in the covered flow.       |
| Morphing                   | Not used                | Buttons do not change shape to imply progress.                                                                                 |
| Scroll snap                | Not used                | Forms and itinerary lists keep normal scrolling.                                                                               |
| Squash and stretch         | Not used                | Controls use clear pressed and focus states.                                                                                   |
| Rubber banding             | Not used                | Browser-native overscroll is preserved.                                                                                        |
| Labor illusion             | Not used                | Pear does not add fake progress or waiting time.                                                                               |
| Doherty threshold          | Not measured            | Generation displays a pending state and cancellation, but current checks do not establish a p95 input-to-feedback target.      |
| Anticipation               | Implemented             | Generate responds with a pending label and status while real work runs.                                                        |
| Skeleton screens           | Partial                 | Deferred maps and provider work have status text; the app does not use decorative skeletons for fast curated generation.       |
| Fitts’s law                | Partial                 | Primary actions have generous targets. Compact map controls and every screen-reader target have not had a complete size audit. |
| Von Restorff effect        | Implemented             | Generate is the prominent setup action; selection and warning colors carry state.                                              |
| Change blindness           | Implemented             | Stop, time, and summary changes receive a brief emphasis and an accessible status announcement.                                |
| Interruptible motion       | Implemented             | Globe camera motion is canceled on handoff or a new gesture. Edit animations are canceled when a newer edit replaces them.     |
| Peak-end rule              | Partial                 | A short itinerary reveal and explicit save feedback are present; their effect on user recall has not been evaluated.           |
| Fling                      | Implemented, limited    | The globe has drag momentum when motion is allowed. Lists use native scrolling; there is no fling-to-act interaction.          |

## Verification evidence

- `npm test`: 414 passed, 8 opt-in live tests skipped.
- `npm run lint`: passed.
- `npm run build`: passed; Vite reports the existing large main JavaScript chunk warning.
- `node tests/browser/globe-integration.mjs`: passed. Mocked traffic recorded no blocked hosts; globe interaction made no autocomplete, reverse-geocoding, or tile request. Confirming a map-picked point made one reverse-geocoding request. The test checked camera handoff, rapid view switches, reduced motion, and 360/1440 px overflow.
- `node tests/browser/fresh-travel.mjs`: passed. Production offline/PWA checks, seven viewport widths from 360 to 1440 px, route updates, local save/reload, photo attribution/fallback, and mocked account save flows passed. No live provider credits were used.
- `git diff --check`: run before handoff.

The mocked browser checks establish UI and integration behavior against fixtures. They do not verify current Geoapify responses or quota, production key restrictions, a deployed Supabase project, or real user-account authentication and sharing.

## Screenshots

- [Desktop globe](../artifacts/globe-integration/desktop-globe.png)
- [Mobile globe](../artifacts/globe-integration/mobile-globe.png)
- [Desktop globe-to-street-map transition](../artifacts/globe-integration/desktop-street-transition.png) — street tiles are mocked as transparent images in this check.
