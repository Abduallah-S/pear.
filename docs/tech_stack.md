# Tech Stack

## Overview

Pear is built as a local-first, mobile-responsive Single-Page Application (SPA) designed for zero backend overhead, instant client-side performance, and full offline durability.

---

## Core Technologies

| Layer                       | Technology                                    | Version    | Purpose                                                               |
| :-------------------------- | :-------------------------------------------- | :--------- | :-------------------------------------------------------------------- |
| **UI Framework**            | [React](https://react.dev/)                   | `^19.3.1`  | Component-based user interface rendering                              |
| **Language**                | [TypeScript](https://www.typescriptlang.org/) | `~6.0.3`   | Compile-time type safety and data contract enforcement                |
| **Build Tool & Dev Server** | [Vite](https://vite.dev/)                     | `^8.3.4`   | Fast native ES module bundler and development server                  |
| **Styling**                 | [Tailwind CSS](https://tailwindcss.com/)      | `^4.3.3`   | Utility-first responsive styling and high-contrast outdoor legibility |
| **Vite Tailwind Plugin**    | `@tailwindcss/vite`                           | `^4.3.3`   | Seamless Tailwind v4 build integration                                |
| **Iconography**             | [Lucide React](https://lucide.dev/)           | `^1.61.0`  | Clean, lightweight SVG category and navigation icons                  |
| **Storage & Persistence**   | [Dexie.js](https://dexie.org/)                | `^4.4.7`   | Client-side IndexedDB wrapper for durable offline storage             |
| **Linting**                 | [ESLint](https://eslint.org/)                 | `^10.13.0` | Code quality and static analysis                                      |
| **Formatting**              | [Prettier](https://prettier.io/)              | `^3.9.10`  | Automated code style formatting                                       |

---

## Architectural Characteristics

- **Local-first planning.** The browser runs discovery orchestration and scheduling. The scheduler receives venue data from the curated catalog or Geoapify and has no storage dependency.
- **Offline persistence.** Dexie stores the active itinerary in IndexedDB with a localStorage fallback. Saved stops include full venue snapshots. Selected places persist separately in localStorage. The production service worker precaches the app and NYC catalog. Geoapify results and map tiles require network access.
- **Storage boundary.** Optional Supabase sharing uses the existing legacy trip contract. Worldwide selected-place itineraries remain local. A future Supabase selection store needs asynchronous reads and a way for the application to supply the store, while discovery and scheduling can keep their existing interfaces.
