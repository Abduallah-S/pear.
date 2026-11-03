# D4 — Test the app

Tested nine combinations: 1–3 days with Relaxed, Moderate, and Packed pacing. Checked moving/removing stops, details, map links, updated times and totals, saving after refresh, and starting a new trip.

All nine scenarios passed. Venue tests, 25 unit tests, build, and lint also passed.

## Still needed

- Review the final 40-place catalog when delivered; the app currently uses 12 sample places.
- Get teammate review of UI and shared integration changes.
- The scheduling team still needs to address routes, meals, opening hours, repeated places, long days, and generated time-block labels.
- Saved venue data is not live and does not include holiday exceptions.
- Tests used Chrome on Windows. Other browsers and production offline refresh need separate checks.

Test instructions: VERIFICATION.md. Results: artifacts/venue-checks/d4-results.json.
