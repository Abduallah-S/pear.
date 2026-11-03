# D1 — Venue helpers and details

Implemented category filtering, validated daily opening-hour checks in America/New_York time (including daylight saving and overnight hours), formatted hours, and shared Google Maps URL generation. The details modal displays Open now, Closed now, or Hours unavailable and explains catalog-hour limitations.

The modal now uses a native modal dialog for keyboard focus containment, Escape dismissal, and focus restoration. Its close button has an accessible name and larger touch target.

Verification: seven helper tests cover filtering, opening/closing boundaries, daylight saving, overnight and all-day hours, invalid data, time formatting, and encoded map URLs. Browser checks at 360px and 1280px verify the details status, map-link destination, Escape dismissal, and absence of horizontal overflow. Screenshots were visually reviewed.

The full 25-test suite, production build, and lint pass. The missing icon declarations were repaired by restoring the published lucide-react package files; no fake type declarations were added.

Hours describe the existing daily catalog, not live weekday/holiday schedules. Teammate acceptance is still required. Earlier D1 work is on the remote branch; this finishing work is saved locally only.
