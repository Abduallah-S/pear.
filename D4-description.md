# D4 — Quality review

Reviewed trip creation, venue details, map links, adding and editing stops, and saving changes after refreshing. Documented catalog and scheduling limitations for team review.

## December 8, 2026 audit

The device keeps the previous itinerary until the traveler confirms replacement and the new trip saves. The confirmation can save the previous trip through the existing account flow. Protected meals can move past adjacent activities when that exact order fits the meal window, venue hours, and travel buffers. Browser verification uses mocked accounts. A real check still needs the user's account and a second authorized account to verify saved-trip independence, shared-link joining, and remote membership changes.

### Stop-order trial

Run `PEAR_D4_ORDER_REPLAY=1 npm test -- --silent=false tests/discovery/parisCacheReplay.test.ts` to replay the results. Backtracking is the distance above the shortest open Haversine path through the same venues. The trial kept the venue set and meal slots fixed. It made no routing requests and found no improvement that met the acceptance criteria, so production generation keeps the existing order.

| Fixture               | Estimated miles, before → trial | Travel minutes | Longest leg | Backtracking | Activities / meals / repeats |
| --------------------- | ------------------------------: | -------------: | ----------: | -----------: | ---------------------------: |
| NYC Relaxed, 1 day    |                   3.555 → 3.555 |             73 |    1.787 mi |     0.069 mi |                    2 / 2 / 0 |
| Paris Moderate, 1 day |                   2.176 → 2.176 |             45 |    1.249 mi |     0.395 mi |                    3 / 2 / 0 |
| Paris Packed, 7 days  |                 22.696 → 22.696 |            471 |    1.873 mi |     3.421 mi |                 28 / 14 / 25 |

The same meal, hours, geography, and interest checks passed before and after. Median scheduler times for 16 local samples were 1.784 ms, 0.676 ms, and 171.675 ms respectively. The trial added 0.011 ms, 0.020 ms, and 0.267 ms. Those are engine-only figures. Manhattan still acquires shortlisted Details sequentially, which can add provider wait on a cold run. Mocked Chromium verifies that route and photo requests can remain pending while Pear saves and shows the itinerary. The occasional live slowdown and initial geographic venue selection remain outside the findings of the stop-order trial.

### Photography

The opt-in pilot adapts Derek's Place Details IDs and coordinate parameters, `wiki_and_media` extraction, and provider-tagged Wikipedia `pageimages` lookup from [`e04a69e`](https://github.com/Elginator/pear/commit/e04a69ecdb60a60266e7cbb6cc9e8b8c92199c13). It reuses Pear's Details cache and request limiter. A coordinate match needs an exact venue name and street address. A tagged article must confirm the resolved Wikidata entity before supplying a Commons filename. D3A still verifies geographical identity, the file's association with the venue, and the file's license and attribution before `VenueMedia` displays it.

The browser cache from the original screenshots was unavailable. The historical Paris export supplied place IDs and coordinates only for the pilot. Its omissions provide no evidence about live metadata coverage.

| Venue                | Details lookup | Result                                                                              |
| -------------------- | -------------- | ----------------------------------------------------------------------------------- |
| Katz’s Delicatessen  | Coordinates    | No usable references reached D3A                                                    |
| Chelsea Market       | Coordinates    | No usable references reached D3A                                                    |
| Fluctuart            | Place ID       | No usable references reached D3A                                                    |
| Jardin des Tuileries | Place ID       | Entity found and geographic identity verified. File depiction could not be verified |
| Musée d’Orsay        | Place ID       | No usable references reached D3A                                                    |

The pilot dispatched five Details requests, including two coordinate probes, plus three Wikimedia requests and zero thumbnails. That is an estimated five Geoapify credits, or ten under Pear's conservative accounting. It saw no backoff or automatic retries. Zero new photos qualified for display, below the two-photo rollout threshold. No additional live photo enrichment is enabled in production. The separate mocked browser replay uses previously captured Merchant's House Museum media to verify display, keyboard-accessible credits, and the thumbnail failure fallback.
