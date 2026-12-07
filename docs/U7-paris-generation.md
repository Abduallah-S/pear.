# U7. Reproduce seven-day Packed generation in Paris

Pear can generate seven Packed days from the captured Paris responses. The replay used 18 eligible venues, produced 42 stops with 14 protected meals, and revisited venues 25 times. All 18 venues were already eligible before the first Details request. The preparation loop still issued 60 Details lookups before the scheduler ran.

The original browser attempt timed out at the 45-second generation deadline. The capture reproduces venue coverage and the preparation bottleneck. It contains successful responses and expiry times. To reconstruct the exact timeout, we still need the original request dispatch, queue, and cancellation trace and the scheduler invocation count.

## Cache writes and reuse

The empty Chrome DevTools view was stale. The refreshed `PearDB.discoveryCache` contained 57 rows. The export found 11 Places pages, 45 Place Details responses, and one autocomplete response. All 11 Places pages had expired at export time. All 45 Details responses and the autocomplete response were fresh. The Places requests used the recorded 5 km search center at longitude `2.320041`, latitude `48.8588897`. The autocomplete city result has different coordinates.

Pear checks the exact request key in memory and then in IndexedDB. Both cache paths require `expiresAt > Date.now()`. Places last 15 minutes. Details last six hours when the response has no hours and 24 hours when it includes hours. A successful parsed response can persist independently of itinerary generation. Failed or aborted responses cannot establish a successful cache entry. [Provider lookup](../src/lib/discovery/geoapify.ts#L429) and [IndexedDB storage](../src/lib/storage/dexieStorage.ts#L55).

A mocked Chromium run observed three committed rows after a failed generation. The rows survived reload, and a repeat issued zero provider requests. At 16 minutes, the browser made two replacement Places requests against the mock. After successful generation, IndexedDB held ten rows, including seven Details responses. The missing-hours and positive Details records had the expected six-hour and 24-hour expiries. Running the export left the store contents identical.

## Paris replay

Both passes use `createGeoapifyDiscovery` and `generateWorldwideTrip`. The local transport returns an unavailable response for unmatched requests and consumes zero live API credits. The fresh pass uses capture-time expiry. The historical pass temporarily makes captured payloads available to the provider in the test process. It preserves feature order within pages, candidate coordinates, and the exported opening-hours strings. Both passes omit saved venue hours because the export contained no saved itinerary.

| Pass                | Requests observed in the replay                                                                                                   | Scheduler             | Itinerary                                             |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ----------------------------------------------------- |
| Fresh at export     | Six expired first pages and one retry of the Food page. There were zero Details lookups.                                          | Zero runs             | No itinerary                                          |
| Historical payloads | 11 captured Places pages and 45 captured Details responses. One Places request and 15 Details lookups lacked a captured response. | One run with revisits | Seven days, 42 stops, 14 protected meals, 25 revisits |

The missing Places request was **Architecture at offset 20**. The replay lists the 15 missing Details IDs. It displays aliases for the repository fixture and provider IDs for the supplied export. Their absence leaves the original timeout, cancellation, and dispatch status unknown. All 56 exported Places and Details records were used in the historical pass. The captured subset is sufficient to show that seven Packed days were feasible with revisits under the current rules.

The 11 pages contained 220 features. The provider returned 219 normalized results across the pages after dropping one duplicate Art result. Of those results, 66 included inline hours. Further deduplication and category precedence happen during preparation. The normalized results were about 0.01 to 1.61 miles from the search center. Food results were at most 0.35 miles away. Six restaurants fit lunch, and four fit dinner. Some fit both meal windows.

| Category     | Eligible | No common weekly window | Unsupported hours | Details reported no hours | Details absent on lookup | Details not checked |
| ------------ | -------: | ----------------------: | ----------------: | ------------------------: | -----------------------: | ------------------: |
| Food         |        7 |                      10 |                 3 |                         7 |                        3 |                  10 |
| History      |        0 |                       0 |                 1 |                         8 |                        2 |                  28 |
| Art          |        0 |                       9 |                 8 |                         6 |                        1 |                  14 |
| Nature       |        5 |                       0 |                 3 |                         7 |                        2 |                  23 |
| Architecture |        2 |                       0 |                 2 |                         7 |                        2 |                   7 |
| Nightlife    |        4 |                       8 |                 1 |                         6 |                        3 |                  17 |

The table assigns a primary reason to each checked candidate. Two candidates with unsupported inline hours also had absent Details responses. The capture contains 41 Details responses without reported hours and four with strings that the parser rejects. Examples include holiday exceptions, seasonal rules, and weekday overrides. Without trip dates, Pear requires a common opening window across the week. One supplied hours field was already redacted, so its original value remains unknown. [Reported hours parser](../src/lib/discovery/reportedHours.ts#L17).

## Demonstrated bottlenecks

- **Details work defers a feasible revisit schedule.** All 18 eligible venues came from Places. The 60 Details lookups added zero eligible venues. The direct scheduler generated seven Packed days from that same pool with revisits and rejected the pool with revisits disabled. Production checks the revisit path once Details batching pauses. An independent controlled cancellation check reached nine eligible venues, then cancelled while later Details were pending. The pipeline made zero scheduler calls. The direct scheduler filled seven Packed days from those nine venues. [Preparation scheduling checks](../src/lib/discovery/prepareGeneration.ts#L679).
- **A delayed Places page holds a whole batch.** Production awaits each batch with `Promise.all`. Subtracting cache lifetimes from expiry times places the first completed Details response about 12 seconds after the last completed Places response. The last recorded Details completion was about 44 seconds after the first Places completion. These are completion timestamps. The observed tourism timeout is consistent with the gap, and the capture lacks original dispatch timestamps and the scheduler invocation count. [Places batch processing](../src/lib/discovery/prepareGeneration.ts#L631).
- **The previous passing fixture skipped the expensive stage.** Its seven-day test had 106 eligible venues at one coordinate, zero Details lookups, and an immediate timeout result for one Places page. It produced 42 stops and 14 protected meals. Paris had 18 eligible venues, distinct locations, and no eligible Art or History results. The historical replay needed revisits to reach the same stop and meal counts. [Controlled seven-day test](../tests/discovery/worldwideGeneration.test.ts#L65).

The evidence supports testing a bounded revisit attempt while Details work remains and measuring its effect with the existing request and generation ceilings. A separate hours parser test should establish the intended handling of any supported provider syntax before behavior changes. The original failure's scheduler count and queue timing remain unknown.

## Export and rerun

1. Open the original Pear tab in the browser profile that holds the cache. Export before starting another live generation because a new cache write can remove expired rows.
2. Open Chrome DevTools **Console** and run the contents of [the read-only exporter](../tests/browser/export-paris-cache.js). It downloads `pear-paris-cache.json` and prints aggregate counts. It reads only `discoveryCache` and aborts attempted database creation.
3. Inspect the file before sharing. The exporter projects Paris Places and their linked Details onto fields used during replay. It excludes API keys, headers, cookies, unrelated queries, and provider contact fields. For the repository fixture, venue IDs, names, and address comparisons use deterministic aliases. The fixture omits the raw autocomplete response and city suggestion ID.
4. Run the fixture replay with the detail report enabled.

   ```sh
   PEAR_PARIS_REPLAY_REPORT=1 npm test -- tests/discovery/parisCacheReplay.test.ts --reporter=verbose
   ```

5. To replay a new sanitized export, set `PEAR_PARIS_CACHE` to its path. If it contains multiple Places centers, set `PEAR_PARIS_ANCHOR` to the original `longitude,latitude`. The default interest order follows the form defaults and appended categories. Set `PEAR_PARIS_INTERESTS` for a known alternate order. The captured first-page completion order also produced 18 eligible venues and the same itinerary counts.

## Review verdict

### Intent

Use cached Paris data to establish eligibility and scheduling feasibility, and account for the deadline without using live credits.

### Reviewers

- GPT-6.1 Sol raised three findings and reproduced the revisit gate under cancellation.
- GPT-6.1 Terra raised five findings from the request, cache, and generation paths.

### Act on

- Both reviewers flagged deferred revisit scheduling. The real capture yielded a schedulable pool before Details began, and the controlled cancellation check confirmed the gate can prevent scheduling.
- Both reviewers identified gaps in the controlled fixture and the available timing evidence. The new regression covers actual data shape and schedule feasibility. Original network timing needs a separate trace.

### Consider

- GPT-6.1 Terra flagged Places batch waiting. The completion timestamps support investigating this delay. A trace with dispatch, response, and processing times would show how much of the deadline the batch consumed.

### Noted

- Both reviewers flagged the lack of a direct IndexedDB reuse check in the prior browser tests. The mocked Chromium check covered failure, reload, reuse, and expiry. The production cache needs no rewrite based on this evidence.
- Both reviewers noted that a cache export cannot recover unsuccessful responses or original scheduler timings. The new replay reports missing responses and blocks replacement traffic.

### Dismissed

- The stale DevTools view established no write defect. The refreshed database and the export confirm persistent rows.

### Agreement map

Both reviewers identified the revisit gate and the difference between a successful replay and an exact browser deadline reproduction. The capture establishes the eligibility and scheduling evidence. The original request trace remains the missing evidence for attributing the timeout.
