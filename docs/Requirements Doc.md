# **Pear**

# Requirements Document

**Version:** 1.0  
**Updated:** October 2026  
**Team:** Pear  
**Status:** Draft

# **1\. Purpose**

Pear is an automated travel itinerary planner designed to eliminate trip planning fatigue for independent travelers. The system ingests travel parameters—destination, dates, pacing style, and activity preferences—and automatically constructs optimized daily schedules complete with geographically clustered attractions, meal windows, and realistic transit buffers. By removing manual mapping and balancing logistical constraints, Pear allows travelers to generate, customize, and save actionable itineraries with secure user authentication and account synchronization across devices.

# **2\. Scope**

## **2.1 In Scope Features**

1. **Destination Trip Planning:** Generating complete itineraries for designated cities and metropolitan regions based on travel time.
2. **Preference-Driven Schedule Generation:** Curating and arranging daily schedules based on user-selected pace (Relaxed, Balanced, Fast-Paced), interests (History, Art, Food, Nature, Architecture, Nightlife).
3. **Geographic & Temporal Optimization:** Automatically clustering daily stops by geographic proximity and time of day to minimize transit fatigue and prevent cross-town zig-zagging.
4. **Time Planning:** Assigning sensible arrival times, activity dwell durations, meal windows (breakfast, lunch, dinner), and transit buffers for each stop.
5. **Interactive Itinerary Customization:** Allowing users to swap individual recommendations with curated alternatives, manually reorder stops, add time buffers, favorite places, or delete unwanted items with automatic time recalculation.
6. **Detailed Place Context:** Displaying essential stop information including address, operational hours, estimated visit duration, cost indicators, and concise descriptive highlights.
7. **Storage Persistence & Offline Access:** Storing active and generated itineraries securely in a backend database while caching them locally on the user’s device, ensuring complete schedule access without an active internet connection once generated.
8. **Trip Sharing & Export:** Enabling plain-text, markdown, and formatted summary export of finalized itineraries, as well as shareable trip links or lightweight export codes.
9. **Saved Trips & Favorites Catalog:** Retaining recent trips locally, bookmarking favorite venues for later inclusion, and duplicating past trips.
10. **Multi-Device Editing:** Allowing secondary users or companions to modify an existing itinerary according to their preferences using a unique trip share link or code.
11. **Cost & Budget Breakdown :** Providing users with a detailed cost and budget breakdown for all stops and activities within the travel plan.
12. **User Accounts & Authentication:** Enabling secure user registration, and account-based itinerary management across multiple devices.

## **2.2 Out of Scope**

1. **Direct Booking & Transactions:** In-app purchasing or reservation booking for flights, hotels, train tickets, rental cars, or museum entrance admissions.
2. **Live GPS Turn-by-Turn Navigation:** Providing voice-guided driving or walking navigation. (Computes transit duration and routes users to external navigation apps).
3. **Third-Party Merchant Ads:** Promotional ads or sponsored venue placements within the itinerary feed.
4. **Live Flight / Train Delay Tracking:** Integrating with real-time aviation or railway telemetry APIs to auto-adjust for delayed flights.
5. **Custom User-Generated Business Listings:** Allowing merchants to create business listings, manage promotional ads, or claim venue profiles.

# **3\. Context**

## **3.1 User Types**

1. **Traveler (Primary Planner):** An authenticated user who initiates an itinerary, sets travel parameters (destination, duration, pace, category weights), and saves the plan to their profile. The Traveler corresponds to the primary user in user stories and controls global actions such as cloning, resetting, generating export formats, locking stops, and managing collaborative permissions.
2. **Companion (Collaborative Editor):** An authenticated secondary user or group traveler who accesses a shared itinerary via an edit key or invite link. The Companion represents collaborative travel partners in user stories and has permissions to reorder, swap, or delete stops within the plan, with updates synchronized across accounts.
3. **Viewer (Read-Only Recipient):** A recipient or group companion who views a finalized schedule through an immutable web link or exported summary (PDF/Markdown). The Viewer corresponds to passive recipients in user stories who have permission to inspect venue details and launch external navigation links, but cannot alter the itinerary state.

## **3.2 Operating Environment**

1. **Client Browsers:** Modern mobile and desktop web browsers (Chrome, Safari, Firefox, Edge) without requiring native app installation or platform-specific executables.
2. **Account & Cloud Persistence:** Secure cloud storage tied to user profiles, allowing seamless synchronization of itineraries across multiple devices as well as offline access.
3. **Display Constraints:** Responsive viewport execution ranging from compact mobile screens (minimum width 360px) to standard desktop browsers.
4. **Network Environment:** An active internet connection is required solely for initial schedule synthesis, place detail retrieval, and link sharing; 100% of generated trip browsing operates offline.

## **3.3 Assumptions**

1. **Third-Party Place & Transit APIs:** External geographic and place data APIs remain accessible during active generation sessions with accurate coordinates, operating hours, and basic expense ranges.
2. **Device Hardware Support:** Client devices maintain active JavaScript execution and standard browser storage retention policies across tab reloads.
3. **External Navigation Handoff:** Devices have a functional web browser or native map handler (such as Google Maps or Apple Maps) configured to open standard external coordinate and address query URLs.
4. **Daily Starting Anchor:** Daily morning schedules originate either from a user-specified lodging location or default to the geographic location of the first scheduled morning venue.

# **4\. Key Features**

| Feature ID | Feature Name                          | Description                                                                                                           | Priority |           Story Count           |
| :--------- | :------------------------------------ | :-------------------------------------------------------------------------------------------------------------------- | :------: | :-----------------------------: |
| **F1**     | User Accounts & Authentication        | Enabling secure user registration, and account-based itinerary management across multiple devices.                    |    P2    |                2                |
| **F2**     | Destination Trip Planning             | Generating complete itineraries for designated cities and metropolitan regions based on travel time.                  |    P1    |                4                |
| **F3**     | Preference-Driven Schedule Generation | Curating and arranging daily schedules based on user-selected pace (Relaxed, Balanced, Fast-Paced) and interests.     |    P1    |                3                |
| **F4**     | Geographic & Temporal Optimization    | Automatically clustering daily stops by geographic proximity and time of day to minimize transit fatigue.             |    P1    |                3                |
| **F5**     | Time Planning                         | Assigning sensible arrival times, activity dwell durations, meal windows, and transit buffers for each stop.          |    P1    |                3                |
| **F6**     | Interactive Itinerary Customization   | Allowing users to swap, reorder, add buffers, favorite, or delete items with automatic recalculation.                 |    P1    |     4 _(2 in MVP, 2 in P2)_     |
| **F7**     | Detailed Place Context                | Displaying essential stop info including address, operational hours, visit duration, and cost indicators.             |    P1    |                2                |
| **F8**     | Storage Persistence & Offline Access  | Storing active itineraries securely in a backend database with local caching for complete schedule access offline.    |    P1    | 2 _(Local in MVP, Cloud in P2)_ |
| **F9**     | Trip Sharing & Export                 | Enabling plain-text, markdown, and formatted export as well as shareable trip links or lightweight export codes.      |    P2    |                2                |
| **F10**    | Saved Trips & Favorites Catalog       | Retaining recent trips locally, bookmarking favorite venues, and duplicating past trips.                              |    P2    |                3                |
| **F11**    | Multi-Device Editing                  | Allowing secondary users or companions to modify an existing itinerary using secure account sharing and invite links. |    P3    |                2                |
| **F12**    | Cost & Budget Breakdown               | Providing users with a detailed cost and budget breakdown for all stops and activities.                               |    P3    |                2                |

# **5\. User Stories**

## **F1: User Accounts & Authentication (2 Stories)**

- **S1.1: User Registration & Authentication**
  - **Story:** As a new user, I want to create an account and sign in securely, so that my itineraries are saved to my profile.
  - **Acceptance Criteria:**
    - Users can register with email and password or sign in using standard OAuth providers.
    - Passwords must meet secure length and complexity requirements upon registration.
    - Authenticated sessions persist securely across browser refreshes using secure tokens.
- **S1.2: Cross-Device Account Synchronization**
  - **Story:** As an authenticated user, I want my saved itineraries automatically synchronized to my account, so that I can access and edit them seamlessly on multiple devices.
  - **Acceptance Criteria:**
    - Modifications made on one authenticated session are backed up to cloud storage in real time.
    - Signing into a new device immediately syncs and presents all saved itineraries linked to the account.

## **F2: Destination Trip Planning (4 Stories)**

- **S2.1: Destination & Trip Duration Entry**
  - **Story:** As a Traveler, I want to input my target city and trip duration (1–3 calendar days), so that the schedule is constrained to my actual travel window.
  - **Acceptance Criteria:**
    - Destination input restricts planning to supported metropolitan boundaries.
    - Duration accepts an integer range from 1 to 3 days inclusive.
    - Calendar dates prior to the current date cannot be selected.
- **S2.2: Daily Rhythm & Operating Window Selection**
  - **Story:** As a Traveler, I want to define my daily active hours (e.g., 9:00 AM to 9:00 PM), so that activities are not scheduled when I prefer to rest.
  - **Acceptance Criteria:**
    - User specifies both a daily start time and end time.
    - No attractions or travel segments are scheduled outside of this bounded window.
- **S2.3: Pacing & Intensity Selection**
  - **Story:** As a Traveler, I want to select a pacing style (Relaxed, Moderate, or Packed), so that the density of daily stops matches my energy level.
  - **Acceptance Criteria:**
    - Selecting "Relaxed" pace schedules 2–3 primary attractions per day with extended dwell times.
    - Selecting "Moderate" pace schedules 3–4 attractions per day with standard transit buffers.
    - Selecting "Packed" pace schedules 4–6 activities per day with compact transition windows.
    - **Approved Manhattan MVP fallback (November 5, 2026):** Try the requested activity target first. If the complete Moderate trip still cannot fit after the approved meal-distance fallback, allow two matching primary activities per day and disclose the reduced count. Relaxed and Packed targets are unchanged. The shared planning policy can disable this exception.
- **S2.4: Interest Category Weighting**
  - **Story:** As a Traveler, I want to toggle interest tags (Culture, Food, Outdoors, Architecture, Nightlife), so that generated recommendations reflect my personal travel style.
  - **Acceptance Criteria:**
    - At least one category must be selected before generation proceeds.
    - Selected categories constitute at least 60% of non-dining recommendations.

## **F3: Preference-Driven Schedule Generation (3 Stories)**

- **S3.1: Multi-Day Automated Schedule Creation**
  - **Story:** As a Traveler, I want the system to synthesize my preferences into a complete multi-day itinerary, so that I don't have to research and sequence activities manually.
  - **Acceptance Criteria:**
    - Given valid destination, date range, and pacing inputs, When the user triggers "Generate Itinerary", Then the full multi-day schedule renders on screen in under 3 seconds.
    - Every planned calendar day is partitioned chronologically into Morning, Afternoon, and Evening activity blocks.
- **S3.2: Venue Operating Hours Compliance**
  - **Story:** As a Traveler, I want venue schedules validated against real operating hours, so that I never arrive when an attraction is closed.
  - **Acceptance Criteria:**
    - Given an attraction is closed on a specific day of the week, When that day's itinerary is generated, Then the closed attraction is excluded from that day's schedule.
    - Given an attraction has a posted closing time, When a visit is scheduled, Then the scheduled departure time from that attraction is set no later than the posted closing time.
    - **Approved manual customization exception (November 5, 2026):** All catalog venues are browsable. Unknown or date-dependent availability may be selected provisionally, with explicit unverified-hours disclosures that survive saved/offline reload. Known access windows, door-time restrictions and catalog closures remain enforced; unknown hours are never presented as confirmed opening hours. Without a trip date, weekday-dependent availability remains provisional.
- **S3.3: Activity Diversity & Fatigue Balancing**
  - **Story:** As a Traveler, I want alternating activity types throughout the day, so that I do not experience mental or physical burnout.
  - **Acceptance Criteria:**
    - The engine never schedules two intensive cultural venues (e.g., large museums) back-to-back without a rest, dining, or walking buffer.

## **F4: Geographic & Temporal Optimization (3 Stories)**

- **S4.1: Neighborhood Proximity Clustering**
  - **Story:** As a Traveler, I want stops within the same half-day clustered geographically, so that I avoid zigzagging across the city.
  - **Acceptance Criteria:**
    - All stops scheduled within a single morning or afternoon block must fall within a shared geographic zone no greater than a 2.0-mile bounding radius, with consecutive walking segments constrained to under 1.25 miles (as defined in NFR5).
    - The optimization engine sequences stops within the block in a continuous geographical order to minimize backtracking.
    - Cross-city transit exceeding the 2.0-mile local cluster boundary is restricted to transitions between major daily blocks (e.g., morning to afternoon or afternoon to evening).
    - **Approved manual customization exception (November 5, 2026):** Geographic clustering, walking thresholds, meal proximity and pacing are advisory for Add, Swap, Move and Remove. The UI warns about inefficient routes; automatic generation retains all existing geographic rules and its approved bounded fallback. Manual changes must still fit protected meals, known availability, travel buffers and daily boundaries without overlaps or duplicate venues. No activities may be silently dropped or substituted.
- **S4.2: Realistic Inter-Stop Transit Buffers**
  - **Story:** As an active explorer, I want calculated travel buffers inserted between consecutive stops, so that my itinerary remains logistically feasible.
  - **Acceptance Criteria:**
    - Estimated transit duration is calculated and displayed for every inter-stop leg.
    - A flat 15-minute buffer is appended to every transit segment to account for navigation and delays.
- **S4.3: Route Feasibility Indicator**
  - **Story:** As a Traveler, I want an immediate alert if a manual move creates an unrealistic travel gap, so that I can correct logistical errors.
  - **Acceptance Criteria:**
    - Given transit time between consecutive stops exceeds 45 minutes, When the schedule renders, Then the system flags the leg with a high-transit feasibility warning.

## **F5: Time Planning (3 Stories)**

- **S5.1: Scheduled Meal Windows**
  - **Story:** As a Traveler, I want dedicated lunch and dinner windows placed into my daily plan, so that meals are protected parts of my schedule.
  - **Acceptance Criteria:**
    - Lunch is reserved between 12:00 PM and 2:00 PM; dinner is reserved between 6:30 PM and 9:00 PM.
    - Each meal window reserves a minimum of 60 uninterrupted minutes.
- **S5.2: Dining Venue Proximity Assignment**
  - **Story:** As a Traveler, I want meal suggestions located near my prior activity, so that I do not have to travel far just to eat.
  - **Acceptance Criteria:**
    - Suggested restaurants are located within a 0.5-mile walking distance from the preceding scheduled stop.
    - User-selected meal venues may exceed proximity recommendations with warnings. Protected meal replacements remain Food venues and retain the required meal windows and dwell duration.
    - **Approved Manhattan MVP fallback (November 5, 2026):** Try the 0.5-mile limit first. If no complete plan is found, permit meal walks up to 2.0 estimated walking miles and disclose longer meal walks. Opening hours, meal windows, travel buffers, no venue reuse, selected interests, daytime block radii and consecutive-leg limits remain mandatory. The existing Manhattan catalog is unchanged.
- **S5.3: Geographic Bounding & Transit Thresholds**
  - **Story:** As a Traveler, I want consecutive stops within a morning or afternoon block constrained to realistic distances, so that I am not fatigued by excessive walking or long transit legs.
  - **Acceptance Criteria:**
    - Within any single morning or afternoon block, 100% of consecutive stops require either an estimated pedestrian walking route of under 1.25 miles, or a public transit/rideshare duration of under 20 minutes if exceeding walking thresholds.

## **F6: Interactive Itinerary Customization (4 Stories)**

- **S6.1: Drag-and-Drop Reordering with Dynamic Recalculation**
  - **Story:** As a Traveler, I want to drag and drop stops to reorder my day, so that the itinerary adapts to my changing priorities.
  - **Acceptance Criteria:**
    - Given an existing multi-stop daily schedule, When the user drags and drops a stop to a new position in the timeline, Then all subsequent stop arrival times, departure times, and transit buffers recalculate automatically.
    - Given a manual reorder causes an overlap with a locked stop or venue closing time, When the recalculation completes, Then the system visually flags the conflicting stop with a scheduling warning.
- **S6.2: Curated Alternative Swapping**
  - **Story:** As a Traveler, I want to swap any suggested stop with a curated alternative, so that I can replace places that do not interest me.
  - **Acceptance Criteria:**
    - Selecting "Swap" displays at least 3 alternative venues belonging to the same category within the active geographic cluster.
    - Given an alternative venue is selected, When the itinerary updates, Then the replacement stop is inserted and all adjacent transit durations and arrival times are recalculated without creating schedule overlaps.
- **S6.3: Stop Removal & Gap Handling**
  - **Story:** As a Traveler, I want to delete unwanted stops from my schedule, so that I can free up my day.
  - **Acceptance Criteria:**
    - Deleting a stop prompts the user to either leave open unscheduled free time or pull subsequent activities forward.
- **S6.4: Stop Pinning / Locking**
  - **Story:** As a Traveler with fixed commitments, I want to lock a specific stop at a designated time, so that automated re-optimizations do not move it.
  - **Acceptance Criteria:**
    - A locked stop remains fixed in date and time during whole-day re-shuffles or pace changes.

## **F7: Detailed Place Context (2 Stories)**

- **S7.1: Venue Context Card Inspection**
  - **Story:** As a Traveler, I want to inspect essential venue details on demand, so that I understand entry costs, dwell times, and operating rules.
  - **Acceptance Criteria:**
    - Selecting a stop displays address, operating hours, estimated cost tier (\$ to \$\$\$\$), and recommended dwell duration.
- **S7.2: Direct External Navigation Deep Links**
  - **Story:** As an on-the-ground traveler, I want one-click navigation links to external mapping apps, so that I can begin walking or driving directions immediately.
  - **Acceptance Criteria:**
    - Stop cards contain direct links that open Google Maps or Apple Maps with the destination coordinates pre-populated.

## **F8: Storage Persistence & Offline Access (2 Stories)**

- **S8.1: Automated Backend Database Persistence**
  - **Story:** As a Traveler, I want my itinerary saved automatically, so that my progress is synchronized across sessions and protected against local device or browser resets.
  - **Acceptance Criteria:**
    - Given a user makes any modification to an itinerary (reordering stops, swapping activities, or changing pacing), When the change occurs, Then the updated state persists to the backend database in real time.
    - Reopening the application or signing in from a new browser restores the active itinerary state directly from the backend database.
- **S8.2: Offline Itinerary Availability**
  - **Story:** As a Traveler, I want to view my saved schedule offline, so that I can follow my plan without data connectivity.
  - **Acceptance Criteria:**
    - Given device network connectivity is severed, When the application is launched, Then the saved itinerary, timeline, and cached venue cards remain fully readable.

## **F9: Trip Sharing & Export (2 Stories)**

- **S9.1: Clean PDF & Plain-Text Itinerary Export**
  - **Story:** As a Traveler, I want to export my finalized itinerary as a formatted PDF or plain-text file, so that I can print it or paste it into personal notes.
  - **Acceptance Criteria:**
    - PDF export formats each day into a chronological schedule with stop names, addresses, and transit buffers.
    - Copy-to-clipboard outputs a plain-text markdown summary of the entire trip.
- **S9.2: Immutable Shareable Web Link**
  - **Story:** As a Traveler, I want to generate a read-only link to my trip, so that my Companions or Viewers can review the plan on their devices.
  - **Acceptance Criteria:**
    - System generates a unique, immutable URL containing the serialized trip state.
    - Opening the link displays the itinerary in a read-only mode that prevents modifications.

## **F10: Saved Trips & Favorites Catalog (3 Stories)**

- **S10.1: Saved Itinerary Dashboard & Active Trip Loading**
  - **Story:** As a Traveler, I want to view a catalog of all my locally saved itineraries and switch between them, so that I can manage multiple travel plans without overwriting my current schedule.
  - **Acceptance Criteria:**
    - The catalog dashboard displays all saved trips stored in local device storage, showing destination name, date range, total stop count, and last-modified timestamp.
    - Selecting a saved trip loads its full schedule and context into the active planner view.
    - An indicator clearly distinguishes the currently active trip from other saved itineraries.
- **S10.2: Trip Duplication & Deletion**
  - **Story:** As a Traveler, I want to clone or remove itineraries from my catalog, so that I can experiment with itinerary variations or clean up completed trips.
  - **Acceptance Criteria:**
    - Duplicating an itinerary creates an exact independent copy appended with "(Copy)" in the local catalog.
    - Changes made to a duplicated itinerary do not modify the original itinerary.
    - Deleting an itinerary requires an explicit user confirmation step.
    - Given an itinerary is confirmed for deletion, When deleted, Then its entire serialized payload is removed from local device storage.
- **S10.3: Venue Bookmarking & Swap Prioritization**
  - **Story:** As a Traveler, I want to bookmark interesting venues into a local favorites list, so that I can easily reference them and prioritize them when swapping out scheduled activities.
  - **Acceptance Criteria:**
    - Given an active venue detail card, When the user clicks the bookmark icon, Then the venue is added to the local saved venues list and the icon reflects an active saved state.
    - Clicking an active bookmark icon removes the venue from the local saved list and toggles the icon off.
    - Given a user initiates a stop swap (as defined in S6.2), When alternative venues are queried, Then any bookmarked venue matching the active block's category and geographic cluster is prioritized at the top of the suggested alternatives list.

## **F11: Multi-Device Editing (2 Stories)**

- **S11.1: Edit Key Generation & Sharing**
  - **Story:** As a Traveler, I want to invite Companions to my trip, so that I can grant editing access to travel partners via their accounts.
  - **Acceptance Criteria:**
    - Given a Traveler requests collaborative access, When the share action is confirmed, Then the system generates an alphanumeric edit key that uniquely resolves to the serialized trip state.
    - The application provides one-click copy actions for both the raw edit key and a formatted redemption URL.
    - Generating an edit key does not alter or overwrite the existing local itinerary state on the host device.
- **S11.2: Edit Key Redemption & State Synchronization**
  - **Story:** As a Companion, I want to enter an edit key on my device, so that I can pull up and modify the shared itinerary directly.
  - **Acceptance Criteria:**
    - Entering a valid key loads the shared itinerary state into the Companion's browser storage.
    - Given an invalid or unrecognized key is submitted, When validation runs, Then the system displays an error message without clearing current session data.
    - Given an incoming sync overwrites local changes, When the update completes, Then the user receives an alert confirming the schedule has refreshed to the latest shared version.

## **F12: Cost & Budget Breakdown (2 Stories)**

- **S12.1: Per-Stop Cost Estimation & Daily Breakdown**
  - **Story:** As a budget-conscious traveler, I want to see estimated expense tiers and daily totals for scheduled stops, so that I can gauge the financial feasibility of each day.
  - **Acceptance Criteria:**
    - Every scheduled activity and dining venue displays an estimated per-person cost tier (\$ to \$\$\$\$) or numeric price range.
    - Each day displays an aggregated minimum and maximum estimated daily expense total.
    - All cost figures default to the local fiat currency of the destination metropolitan region.
- **S12.2: Cumulative Trip Budget Overview**
  - **Story:** As a budget-conscious traveler, I want to view a cumulative expense breakdown across my entire trip, so that I can stay within my overall vacation spending target.
  - **Acceptance Criteria:**
    - The system displays a summary view aggregating estimated costs across all planned days into a total trip expense range.
    - The summary breaks down spending totals into distinct categories: Activities/Attractions and Dining/Meals.
    - Modifying, swapping, or deleting stops immediately recalculates both the daily subtotal and the cumulative trip expense total.

**6\. Non-Functional Requirements (NFRs)**

| ID       | Requirement Category              | Objective Specification                                                                                                                                                                                                                                         | Verification Method                                                                                             |
| :------- | :-------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- |
| **NFR1** | **Client-Side UI Responsiveness** | In-app user interactions (switching day tabs, opening a place detail card, toggling a lock icon, expanding an accordion) shall render and respond to user touch within **100 milliseconds**.                                                                    | Chrome DevTools Performance Profiling on mid-tier mobile hardware (e.g., iPhone 11 or Pixel 4a).                |
| **NFR2** | **Offline Durability & Autonomy** | Once an itinerary is generated or loaded, **100% of core viewing capabilities** (browsing all days, inspecting place addresses, viewing operating hours, reading transit summaries) shall function with zero network connectivity and zero fatal UI crashes.    | Manual and automated tests executing the application in Flight / Offline Mode with Wi-Fi and Cellular disabled. |
| **NFR3** | **Data Minimization & Privacy**   | The application shall safeguard user account credentials and authentication tokens using industry-standard encryption protocols. It shall track no background geolocation coordinates and restrict personal data storage to essential user profile information. | Security and privacy audit inspecting network request payloads and local cookie/storage allocations.            |
| **NFR4** | **Storage Footprint Efficiency**  | A complete multi-city itinerary payload (including all stops, text descriptions, transit summaries, and cached alternative recommendations) shall consume **less than 2.5 megabytes** of local device storage.                                                  | Measurement of total client storage payload size per saved itinerary across automated test suites.              |
| **NFR5** | **Graceful API Degradation**      | If an external place data or routing API is unreachable, times out ($\geq 4$ seconds), or returns a 5xx error, the system shall fall back to cached regional point-of-interest databases without crashing or displaying raw stack traces to the user.           | Fault-injection testing intercepting and simulating external API downtime and socket drops.                     |

# **7\. Open Questions**

### **OQ1: How should destination boundaries be defined for sprawling metropolitan areas?**

- **Owner:** Menachem
- **Context:** Determining how geographic boundaries should be delineated for expansive municipal regions to avoid recommending activities across unreasonable distances.
- **Blocks:** F1 (Trip Window & Preferences Setup), F3 (Geographic & Route Optimization)

### **OQ2: How should inter-stop clustering and optimization handle travel distance from a user's home base?**

- **Owner:** Abduallah
- **Context:** Determining the balance between clustering items around the same geographic area and managing travel time/distance from the user's starting accommodation or home base.
- **Blocks:** F3 (Geographic & Route Optimization)

### **OQ3: Should the application support user-defined time blocks?**

- **Owner:** Derek
- **Context:** Deciding whether users can reserve dedicated manual time blocks (rest, family commitments).
- **Blocks:** F4 (Meal & Buffer Planning)

### **OQ4: What level of detail should be presented for place context and pricing?**

- **Owner:** Angel
- **Context:** Determining the depth of venue information to surface, and whether to capture upfront user budgets versus displaying transparent per-stop pricing tiers (\$ to \$\$\$\$) and total cost rollups alongside search results.
- **Blocks:** F6 (Place Context & Navigation Links), F11 (Cost & Budget Rollup)

## **8\. Future Directions**

The following capabilities are deliberately excluded from the MVP and initial final release scope. They represent high-value opportunities cataloged for post-course Version 2.0 development:

- **FD1: Real-Time Collaborative Group Planning:** Enabling multiple authenticated travel companions to join a shared live planning session simultaneously, allowing concurrent additions, real-time stop updates, shared upvoting/downvoting of proposed venues, and group expense splitting.
- **FD2: Conversational AI Trip Assistant (“Copilot Chat”):** Integrating a conversational natural language interface allowing users to tweak their plan conversationally (e.g., _“Find a cozy bookstore cafe near stop 2 because it’s starting to rain”_).
- **FD3: Direct In-App Booking Integrations:** Partnering with ticketing and reservation platforms (e.g., GetYourGuide, OpenTable, Resy, Viator) to allow one-tap timed entry ticket purchases and restaurant reservations directly from stop cards.
- **FD4: Dynamic Weather-Driven Auto-Rescheduling:** Connecting with real-time weather forecasts to automatically swap outdoor activities (e.g., public gardens, walking tours) with indoor alternatives (e.g., art galleries, covered markets) when rain or extreme heat is predicted.
- **FD5: Community Itinerary Marketplace & Creator Showcase:** Allowing travel creators and locals to publish curated public itineraries that users can search, clone, review, and adapt.
- **FD6: Augmented Reality (AR) Wayfinding:** A lightweight camera view displaying directional arrows and floating venue information pins when walking the last 500 meters to an unfamiliar stop.
- **FD7: Configurable Travel & Distance Parameters:** Allowing users to customize physical constraints such as maximum walking distance, transit tolerances, and pacing thresholds to match personal mobility preferences (e.g., casual walkers vs. long-distance explorers).

## **9\. References**

| Document / Resource     | Links                                                                                |
| :---------------------- | :----------------------------------------------------------------------------------- |
| **Pear Software Pitch** | [Pear Pitch.pdf](https://drive.google.com/open?id=1SqM3_gk_D_JM9fmmuWtoBgLy6tEISp3l) |

# **Appendix A: Traveler Profiles & Preference Weights**

When configuring itineraries (covered in **F1** and **F2**), users select preference weights that adjust recommendation distributions:

- **Foodie:** Prioritizes dining density, allocating prime midday and evening slots to high-rated local eateries, markets, and regional culinary landmarks.
- **Adventurous:** Emphasizes high-energy outdoor activities, walking tours, observation points, and active exploration.
- **Scenery:** Weights parks, viewpoints, waterfront promenades, and nature reserves higher than indoor commercial stops.
- **Cultural:** Biases attraction selection toward museums, historic architecture, galleries, and heritage sites.
- **Nightlife:** Extends the evening operating window, clustering dinner suggestions near live music venues, lounges, and late-night districts.
