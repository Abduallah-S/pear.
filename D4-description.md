# D4 — Quality and acceptance review

Completed local acceptance testing on November 3, 2026. Saved all work locally; no commit, push, or teammate messages were sent.

## Checks completed

- Nine happy-path scenarios: one, two, and three days, each with Relaxed, Moderate, and Packed pacing and all six interest categories selected.
- Every generated day inspected; stop reorder and removal verified.
- Arrival/departure chronology, visit durations, transit gaps, and walking/dwell totals checked against stored trip data after edits.
- Venue name, details, and encoded Google Maps search destination checked. The external Google page was not opened.
- Saved edited trips survived reload; resetting a trip remained reset after reload.
- Separate venue tests passed at 360px and 1280px, covering category filtering, quick-add, duplicate exclusion across days, empty-day insertion, exhausted catalog feedback, and refresh persistence.
- Daily opening-hour helper tests cover boundaries, daylight saving, overnight and all-day venues, and invalid hours. UI status and dismissal were checked in the browser.
- No page runtime errors or horizontal overflow occurred in the tested scenarios.

## Repeatable evidence

- `tests/browser/acceptance.mjs`: nine-scenario acceptance matrix.
- `tests/browser/venues.mjs`: venue and responsive browser tests.
- `artifacts/venue-checks/d4-results.json`: machine-readable matrix results.
- `artifacts/venue-checks/`: mobile and desktop screenshots reviewed during D1–D3 verification.
- See `VERIFICATION.md` for local server and validation commands. Run `node tests/browser/acceptance.mjs` with that server running to repeat D4.

## Catalog review and known demo limitations

1. The runtime still uses the 12-item TypeScript prototype catalog. `public/data/` contains only `.gitkeep`; the final 40-venue JSON catalog and its required category distribution have not been delivered. B1's final catalog review cannot be completed yet.
2. Catalog hours are static daily values. Weekday closures, seasons, holidays, real-world accuracy, and current prices have not been independently verified. Open/Closed is accurate against those supplied hours, not a live venue service.
3. Walking estimates use geographic distance multiplied by 1.25 and a speed of 3 mph. They do not model accessible streets, ferries, or actual routes; a walking estimate to Liberty Island is not a usable walking route.
4. The scheduler selects in catalog order and cycles through matching venues. It can repeat venues when the matching pool is small. Geographic clustering, meal anchors, and opening-hours constraints remain B2/B3 work.
5. Long days are not capped. The time formatter wraps after midnight without showing a next-day indicator. The tested nine scenarios remain chronological, but arbitrary heavy quick-add schedules are not guaranteed to fit a day.
6. Generated time-block labels come from stop position; edited active-day labels are corrected by the integration code. The generator's labels can disagree with clock time and should be reviewed by the engine owner.
7. This pass uses Chrome on Windows. It does not establish Safari/mobile-device compatibility or production offline-refresh acceptance; those are separate checks.

## Teammate handoff — still required

- Abduallah: deliver the final catalog and review venue data, route estimates, opening-hour constraints, meal scheduling, duplicate selection, and generated time-block labels.
- Derek: review edited schedules and behavior when a day extends past midnight.
- Menachem: review App/Tailwind integration and final production persistence/offline behavior.
- Angel/team: review the final catalog and UI together, record agreement on demo limitations, and obtain acceptance before demo freeze.

Local quality review is complete for the current prototype. D4 cannot be marked fully team-accepted until the final catalog is available and the other developers complete the requested review. No review has been claimed on their behalf.
