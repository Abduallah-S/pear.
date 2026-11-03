# D1–D3 local verification

Implementation and local verification completed November 3, 2026. No changes from this finishing session were committed or pushed. Team review is a separate acceptance step.

## Repeat checks

```powershell
npm.cmd install
npm.cmd test
npm.cmd run lint
npm.cmd run build
npm.cmd run dev -- --host 127.0.0.1 --port 5174 --strictPort
```

In another terminal, with Google Chrome installed:

```powershell
node tests/browser/venues.mjs
node tests/browser/acceptance.mjs
```

The browser script creates isolated browser profiles, exercises the local application at 360px and 1280px, and saves screenshots in `artifacts/venue-checks/`. It does not modify your regular browser's saved trips.

## Results

- 25 unit tests passed.
- ESLint passed.
- Production build and PWA generation passed.
- Browser checks passed at both widths: setup, details status, map URL, Escape dismissal, category filtering, adding venues, visit totals, displayed arrival times, travel dividers, duplicate exclusion across days, saved-trip refresh, empty-day insertion, and exhausted catalog feedback.
- No page runtime errors or horizontal document overflow in tested flows.
- Setup, timeline, details, and catalog screenshots visually inspected.

## Scope and limitations

Shared integration files changed: App.tsx, global/responsive styles, Vite config, and the development dependency/lockfile for repeatable browser tests. The frozen trip type contract and teammates' engine files are unchanged.

Opening-hour status uses the existing daily catalog and cannot represent weekday or holiday exceptions. Walking and scheduling estimates still come from the existing engine; geographic, opening-hour, meal, and long-day constraints remain the scheduling workstreams' responsibility. Tests do not claim live route accuracy or cover every device/browser. Teammate review and D4's broader acceptance work remain separate.
