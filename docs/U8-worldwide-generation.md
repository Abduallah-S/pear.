# U8. Evaluate itinerary feasibility before Details enrichment

## Problem

Worldwide preparation attempted scheduling during retrieval only when the pool could cover every stop with a distinct venue. It checked permitted cross-day revisits after the Details queue stopped. In the U7 Paris capture, that delayed a feasible itinerary until after 60 Details lookups that added zero eligible venues.

## Usage

The app makes one `generateWorldwideTrip(discovery, request, signal, identity)` call. A generated result carries the chosen trip, repeat count, unrepresented interests, request measurements, and `searchEnd`. The app uses that result in the existing replacement confirmation and save flow. The timeline lists repeated venues and their days.

The Geoapify adapter exposes `readCachedPlaceHours(id, signal?)` to preparation. A fresh cache hit returns the same reported-hours result as `placeHours`, including a confirmed missing-hours response with `openingHours: null`. A cache miss returns `undefined`. [Discovery interface](../src/lib/discovery/types.ts) and [timeline](../src/components/timeline/TimelinePlanner.tsx).

## Shape

`generateWorldwideTrip` owns candidate admission, the eligible pool, request budgets, and the best validated itinerary. It tests global distinct coverage and per-day coverage with the same role matching. The two meal choices must admit distinct restaurants. A plausible pool reaches the existing scheduler at the first checkpoint. Global matching selects the scheduler's unique-first path. Per-day matching can select the revisit path when the requested pace and duration allow it.

Later evaluations require six more eligible venues, newly possible unique coverage, or the first eligible candidate for an unrepresented interest. The loop reserves an evaluation for the last changed pool and caps the attempt at four scheduler invocations. A passing schedule competes on total distinct venues, activity revisits, meal revisits, selected-interest coverage, and estimated walking time, in that order. The engine still enforces route, meal, hours, pace, and clustering constraints on each candidate itinerary. [Evaluation](../src/lib/discovery/generationEvaluation.ts) and [preparation](../src/lib/discovery/prepareGeneration.ts).

Preparation checks Places hours and saved snapshots before it sweeps cached Details. Fresh cached missing-hours responses retire candidates without consuming a paid lookup. New Details requests use batches of up to three, with priority for missing meal coverage or unrepresented interests. Two dry batches switch the search to useful Places pages within the existing budget. If the attempt still has no valid itinerary, one final targeted batch can check candidates for the missing role.

The attempt retains its best validated itinerary through a deadline or provider failure and reports why searching ended. A schedule must finish before the deadline to replace the incumbent. An explicit user cancellation discards the attempt. Request budgets remain 12 Places requests and at most 60 Details requests with the existing estimated credit accounting. The deadline remains 45 seconds.

## Synthesis decision

The checkpoint design from GPT-6.2 Sol became the base because it keeps the candidate pool, budgets, retained result, and failure classification in one owner. GPT-6.1 Terra's phased design contributed the explicit evaluation-limit outcome and reserved final invocation. The GPT-6.1 Sol cross-judge recommended that combination. Its implementation review caught a false rejection when cached missing-hours records suppressed useful restaurant enrichment. The fix allows a bounded feasibility probe and has a regression test.

## Alternatives and tradeoffs

- A separate phase interface would duplicate request and termination state to support recovery before and after the first valid result. The checkpoint design keeps that state inside the existing generation call.
- A four-call cap can leave another possible schedule unexplored. The attempt reports the limit when it cannot evaluate a plausible changed pool.
- A 45-second deadline can expire during a synchronous scheduler call. The planner yields before and after the call and preserves the prior result when a late call finishes.

## Paris replay results

Five alternating before-and-after Node runs used the same U7 fixture, transport, and runtime. Times are median milliseconds with minimum and maximum in parentheses. The warm replay treats expired Places as historical inputs. The cold replay supplies captured bodies at the mocked transport and returns a local error for missing bodies. The fixture lacks Architecture offset 20 and 15 Details responses requested by the old pipeline.

| Measurement                           | Warm before → after           | Cold before → after           |
| ------------------------------------- | ----------------------------- | ----------------------------- |
| Places requests                       | 12 → 12                       | 12 → 12                       |
| Details lookups that could dispatch   | 60 → 3                        | 60 → 6                        |
| Cache-only Details hits               | 0 → 45                        | 0 → 0                         |
| Eligible venues added through Details | 0 → 0                         | 0 → 0                         |
| Scheduler invocations                 | 1 → 2                         | 1 → 2                         |
| Time to first scheduler call          | 26 (26–27) → 10 (10–10)       | 26 (26–27) → 7 (7–7)          |
| Time to first valid schedule          | 300 (296–302) → 55 (55–56)    | 325 (320–328) → 51 (51–52)    |
| Cumulative scheduler time             | 274 (270–276) → 312 (310–316) | 298 (295–302) → 343 (340–348) |
| Estimated credits in mocked transport | 31 → 7                        | 132 → 24                      |

Both versions produced 42 stops, 14 protected meals, 17 distinct venues, and 25 revisits. The 25 revisits consisted of 16 activity stops and nine meal stops, counted by the role of the later visit. Food, Nature, Architecture, and Nightlife appeared as activities. History and Art had no admitted venues under the undated hours policy. The chosen schedules had 471 estimated walking minutes. A controlled regression confirms that extra eligible venues can replace a valid itinerary with one that has fewer revisits.

The cold replay saved 108 estimated credits. The warm replay saved 24. Actual live credits consumed were zero. The fixture clocks advance the provider's request spacing without waiting for network latency. The Node total runtime for the cold replay rose from 325 ms to 372 ms at the median because it performed two scheduler calls. The real-clock Chromium check below measures the fixture request spacing and the browser path together.

To print request counts, scheduler timings, and itinerary quality from the same fixture, run the replay in both cache modes.

```sh
PEAR_PARIS_REPLAY_REPORT=1 PEAR_PARIS_REPLAY_COLD=1 npm test -- tests/discovery/parisCacheReplay.test.ts --reporter=verbose
```

## Scheduler responsiveness

Five alternating runs of the two larger existing fixtures timed the production `generateTrip` calls. Times are median milliseconds with minimum and maximum in parentheses.

| Fixture                                         | Before                        | After                                                                        |
| ----------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------- |
| 106 eligible venues with one failed Places page | One call, 1,812 (1,793–1,910) | One call, 1,818 (1,777–1,850)                                                |
| Seven days with 42 distinct venues              | One call, 446 (442–492)       | Four calls, 609 (594–630) cumulative. Call medians were 5, 34, 119, and 449. |

At 360 px in Chromium, the fixture-transport Paris attempt showed its first building status at 24.6 seconds before U8 and 1.8 seconds after. The saved result appeared at 25.1 and 6.5 seconds, respectively. The two U8 runs recorded longest tasks of 725 and 736 ms. The larger all-inline browser case produced a roughly 1.56-second long task before and after U8. Separate cancellations during held Details work restored the form in 27–30 ms and left storage empty. Those cancellation checks measured an asynchronous wait. A click during a synchronous scheduler call must wait for that call to yield.

The measured long tasks justify a separately scoped Web Worker for generation if the planner needs to accept input during route search. The current changes reduce time to a feasible result and bound how often the scheduler runs.

## Open questions and risks

The captured payloads establish feasibility and request savings in replay. Original request timing and missing provider bodies remain unknown. Each Places batch still waits for its slowest response. The early schedule stays internal until the generation attempt returns its best result. Scheduler invocations still occupy the browser's main thread.

## Workflow

The work used the Architect, How, Arena, Karpathy Guidelines, TDD, TypeScript, and Benchmark Checklist skills. A GPT-6.1 Terra explainer traced the existing pipeline. Two design lanes explored the checkpoint and phased alternatives. One GPT-6.1 Sol reviewer judged the sketches and reviewed the implementation. All lanes used local code and fixtures.

## Verification

The unit suite passed 323 tests. The seven live tests were skipped. Build, lint, TypeScript checks, formatting for the changed files, and the Git whitespace check passed.

Mocked Chromium suites passed worldwide generation, discovery, calendar and transportation, and NYC live generation. The worldwide suite exercised Add, Swap, Move, Remove, replacement confirmation, and offline reload. The older standalone manual suite expected different NYC venue IDs from the offline catalog. With the current offline entry point and explicit Relaxed pace, it produced the same different venue IDs on the pre-U8 and final builds.

The repository-wide formatting check flagged four untouched files. [Task list](../TASKS.md), [final project plan](Project%20Plan%20-%20Final.md), [venue results](../artifacts/venue-checks/d4-results.json), and [live Geoapify test](../tests/discovery/geoapify.live.test.ts).
