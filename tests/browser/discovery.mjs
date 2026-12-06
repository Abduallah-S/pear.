import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { selectTripDates } from './trip-dates.mjs';

// Build with VITE_GEOAPIFY_API_KEY=pear-browser-fixture before running the preview.
const baseUrl = process.env.PEAR_PREVIEW_URL ?? 'http://127.0.0.1:4180';
const browser = await chromium.launch({ headless: true });
const brooklyn = {
  place_id: 'brooklyn',
  formatted: 'Brooklyn, New York',
  lat: 40.69,
  lon: -73.99,
};
const jersey = {
  place_id: 'jersey',
  formatted: 'Jersey City, New Jersey',
  lat: 40.7317,
  lon: -74.0634,
};
function feature(id, lng, lat, category = 'catering.restaurant') {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: {
      place_id: id,
      name: id,
      formatted: 'Fixture address',
      categories: [category],
    },
  };
}

try {
  for (const width of [360, 1280]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
    });
    // Traces can include request URLs. Only enable them for a build with the fixture key.
    if (process.env.PEAR_DISCOVERY_TRACE === '1')
      await context.tracing.start({ screenshots: true, snapshots: true });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const requests = [];
    const errors = [];
    let failure = false;
    let releaseDelayed;
    const delayedResponse = new Promise((resolve) => {
      releaseDelayed = resolve;
    });
    page.on('pageerror', (error) => errors.push(error.name));
    await context.route('https://maps.geoapify.com/**', (route) =>
      route.abort(),
    );
    await context.route('https://api.geoapify.com/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('autocomplete')) {
        const query = url.searchParams.get('text');
        if (query === 'Old query') {
          await delayedResponse;
          await route
            .fulfill({ json: { results: [brooklyn] } })
            .catch(() => {});
          return;
        }
        await route.fulfill({
          json: {
            results: query === 'Outside NYC' ? [jersey] : [brooklyn, jersey],
          },
        });
        return;
      }
      if (url.pathname !== '/v2/places') return route.abort();
      const filter = url.searchParams.get('filter');
      const offset = Number(url.searchParams.get('offset'));
      const category = url.searchParams.get('categories');
      requests.push({ filter, offset, category });
      if (failure) return route.fulfill({ status: 503 });
      const first = feature('Bakery One', -73.9905, 40.69);
      const second = feature('Cafe Two', -73.989, 40.691);
      const [centerLng, centerLat] = filter?.startsWith('circle:')
        ? filter.slice(7).split(',').map(Number)
        : [-73.99, 40.69];
      const features = category?.includes('leisure.park')
        ? [feature('Park One', centerLng, centerLat, 'leisure.park')]
        : offset
          ? [first, second]
          : [
              first,
              feature('Outside NYC', jersey.lon, jersey.lat),
              ...Array.from({ length: 18 }, () => first),
            ];
      await route.fulfill({ json: { type: 'FeatureCollection', features } });
    });

    async function step(label, run) {
      try {
        await run();
      } catch (error) {
        throw new Error(`${width}px: ${label}`, { cause: error });
      }
    }

    try {
      await page.goto(baseUrl);
      const input = page.getByRole('combobox', {
        name: 'Address, landmark, or neighborhood',
      });
      const results = page.locator('.nearby-results');
      const nearby = page.getByRole('button', { name: 'Search nearby' });
      const area = page.getByRole('button', { name: 'Search This Area' });
      if (process.env.PEAR_DISCOVERY_MISSING_KEY === '1') {
        await input.fill('Brooklyn');
        await page.getByText(/Location search is not configured/).waitFor();
        await selectTripDates(page, 2);
        await page
          .getByRole('button', { name: 'Generate my itinerary' })
          .click();
        await page.getByRole('button', { name: 'Add a stop' }).waitFor();
        assert.equal(requests.length, 0);
        console.log(`PASS discovery without key ${width}px`);
        continue;
      }
      await step('autocomplete boundary and stale response', async () => {
        const oldRequest = page.waitForRequest(
          (request) =>
            new URL(request.url()).searchParams.get('text') === 'Old query',
          { timeout: 7000 },
        );
        await input.fill('Old query');
        await oldRequest;
        await input.fill('Outside NYC');
        await page.getByText('No NYC locations found.').waitFor();
        releaseDelayed();
        assert.equal(await page.getByRole('listbox').count(), 0);
        await input.fill('Brooklyn');
        await page
          .getByRole('option', { name: 'Brooklyn, New York' })
          .waitFor();
        assert.equal(
          await page.getByRole('option', { name: /Jersey/ }).count(),
          0,
        );
        await input.press('ArrowDown');
        await input.press('Enter');
        assert.equal(await input.inputValue(), 'Brooklyn, New York');
      });
      await step('radius and deduplicated pagination', async () => {
        await page.getByLabel('Radius').selectOption('500');
        await nearby.click();
        await results.getByText('Bakery One').waitFor();
        assert.match(requests[0].filter, /^circle:.*500$/);
        assert.equal(await results.locator('li').count(), 1);
        await page.getByRole('button', { name: 'Load more' }).click();
        await results.getByText('Cafe Two').waitFor();
        assert.equal(await results.locator('li').count(), 2);
        assert.deepEqual(
          requests.map(({ offset }) => offset),
          [0, 20],
        );
      });
      await step(
        'initial markers, map/list selection and tile failure',
        async () => {
          await page.getByRole('button', { name: 'Show map' }).click();
          await page.locator('.discovery-anchor-marker').waitFor();
          await page.getByText(/Map tiles are unavailable/).waitFor();
          assert.equal(
            await page.locator('.discovery-place-marker').count(),
            2,
          );
          await page
            .locator('.discovery-place-marker[title="Bakery One"]')
            .click();
          await results
            .locator('li.selected-place')
            .getByText('Bakery One')
            .waitFor();
          await results.getByRole('button', { name: 'Cafe Two' }).click();
          await page.locator('.selected-marker[title="Cafe Two"]').waitFor();
          assert.equal(await area.count(), 0);
          assert.equal(requests.length, 2);
          await page
            .locator('.leaflet-control-attribution')
            .getByRole('link', { name: /OpenStreetMap/ })
            .waitFor();
          await page
            .locator('.leaflet-control-attribution')
            .getByRole('link', { name: 'Geoapify' })
            .waitFor();
        },
      );
      await step(
        'explicit viewport search and viewport pagination',
        async () => {
          await page.getByRole('button', { name: 'Zoom in' }).click();
          await area.waitFor();
          assert.equal(requests.length, 2);
          await results.getByRole('button', { name: 'Bakery One' }).click();
          await page.locator('.selected-marker[title="Bakery One"]').waitFor();
          await area.click();
          await results.getByText('Bakery One').waitFor();
          assert.match(requests[2].filter, /^rect:/);
          const [west, south, east, north] = requests[2].filter
            .slice(5)
            .split(',')
            .map(Number);
          assert.ok(Math.abs((west + east) / 2 - -73.9905) < 0.0002);
          assert.ok(Math.abs((south + north) / 2 - 40.69) < 0.0002);
          assert.equal(requests[2].offset, 0);
          await page.getByRole('button', { name: 'Load more' }).click();
          await results.getByText('Cafe Two').waitFor();
          assert.equal(requests[3].filter, requests[2].filter);
        },
      );
      await step('map anchor, category and API failure', async () => {
        await page
          .locator('.discovery-map')
          .click({ position: { x: 95, y: 90 } });
        assert.equal(await input.inputValue(), 'Selected map location');
        await page.getByLabel('Category').selectOption('Nature');
        await nearby.click();
        await results.getByText('Park One').waitFor();
        assert.match(requests[4].category, /leisure.park/);
        failure = true;
        await nearby.click();
        await page.getByText(/Location search is unavailable/).waitFor();
      });
      await step(
        'offline, responsive layout, generation and catalog',
        async () => {
          assert.equal(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            true,
          );
          await context.setOffline(true);
          await page
            .getByText(/Live discovery is unavailable offline/)
            .waitFor();
          assert.equal(await nearby.isEnabled(), false);
          const previousRequests = requests.length;
          await selectTripDates(page, 2);
          await page
            .getByRole('button', { name: 'Generate my itinerary' })
            .click();
          await page.getByRole('button', { name: 'Add a stop' }).click();
          const catalog = page.getByRole('dialog');
          await catalog.waitFor();
          assert.match(
            await catalog.innerText(),
            /New York|Manhattan|Brooklyn|Museum|Park/i,
          );
          assert.equal(requests.length, previousRequests);
          assert.deepEqual(errors, []);
        },
      );
      await step(
        'live edits, persisted labels and offline reload',
        async () => {
          await context.setOffline(false);
          failure = false;
          let liveRequests = 0;
          let providerVenue = feature(
            'Fixture Gallery',
            -73.991,
            40.719,
            'entertainment.culture.gallery',
          );
          await context.route(
            'https://api.geoapify.com/v2/places**',
            (route) => {
              liveRequests++;
              return route.fulfill({
                json: { type: 'FeatureCollection', features: [providerVenue] },
              });
            },
          );
          const saved = () =>
            page.evaluate(() =>
              JSON.parse(localStorage.getItem('active_trip')),
            );
          const original = await saved();
          const lastVenue = original.days[0].stops.at(-1).venue;
          providerVenue.geometry.coordinates = [lastVenue.lng, lastVenue.lat];
          const catalog = page.getByRole('dialog');
          const add = () =>
            page.getByRole('button', { name: 'Add a stop' }).click();
          const discover = async (
            panel,
            category,
            venue,
            action,
            anchorLabel,
          ) => {
            const summary = panel
              .locator('summary')
              .filter({ hasText: 'Find places nearby' });
            if ((await summary.locator('..').getAttribute('open')) === null)
              await summary.click();
            const discovery = panel.locator('.nearby-discovery');
            if (anchorLabel) {
              await discovery
                .getByRole('combobox', {
                  name: 'Address, landmark, or neighborhood',
                })
                .fill(anchorLabel);
              await discovery
                .getByRole('option', { name: anchorLabel, exact: true })
                .click();
            }
            if (category)
              await discovery.getByLabel('Category').selectOption(category);
            await discovery
              .getByRole('button', { name: 'Search nearby' })
              .click();
            await discovery
              .locator('li')
              .filter({
                has: page.getByRole('heading', { name: venue, exact: true }),
              })
              .getByText('Visit information')
              .click();
            await discovery
              .getByRole('button', { name: action + ' ' + venue, exact: true })
              .click();
          };

          await discover(catalog, 'Art', 'Fixture Gallery', 'Add');
          await catalog.getByText('Venue added to your itinerary.').waitFor();
          await catalog
            .getByRole('button', { name: 'Close', exact: true })
            .click();
          const gallery = page.locator('.stop-card').filter({
            has: page.getByRole('heading', {
              name: 'Fixture Gallery',
              exact: true,
            }),
          });
          await gallery.getByText('Price unknown').waitFor();
          await gallery.getByText(/Hours unverified/).waitFor();
          assert.equal(
            (await saved()).days[0].stops.length,
            original.days[0].stops.length + 1,
          );

          await add();
          await discover(catalog, 'Art', 'Fixture Gallery', 'Add');
          await catalog.getByText(/itinerary is unchanged/).waitFor();
          await catalog
            .getByRole('button', { name: 'Close', exact: true })
            .click();
          assert.equal(
            (await saved()).days[0].stops.length,
            original.days[0].stops.length + 1,
          );

          providerVenue = feature(
            'Fixture Park',
            lastVenue.lng,
            lastVenue.lat,
            'leisure.park',
          );
          await gallery.getByRole('button', { name: /Swap venue/ }).click();
          const swap = page.locator('.swap-modal');
          await discover(swap, 'Nature', 'Fixture Park', 'Swap in');
          await swap.waitFor({ state: 'hidden' });
          const park = page.locator('.stop-card').filter({
            has: page.getByRole('heading', {
              name: 'Fixture Park',
              exact: true,
            }),
          });
          await park.getByRole('button', { name: 'Move stop up' }).click();
          await park.getByRole('button', { name: 'Move stop down' }).click();

          const lunch = page
            .locator('.stop-card')
            .filter({ has: page.getByText('Lunch', { exact: true }) })
            .first();
          const before = (await saved()).days[0].stops.find(
            (stop) => stop.isMealSlot,
          );
          providerVenue = feature(
            'Fixture Bistro',
            before.venue.lng,
            before.venue.lat,
          );
          await lunch.getByRole('button', { name: /Swap venue/ }).click();
          await discover(swap, 'Food', 'Fixture Bistro', 'Swap in');
          await swap.waitFor({ state: 'hidden' });
          const meal = (await saved()).days[0].stops.find(
            (stop) => stop.isMealSlot,
          );
          assert.equal(meal.id, before.id);
          assert.equal(
            meal.venue.dwellTimeMinutes,
            before.venue.dwellTimeMinutes,
          );
          assert.equal(meal.venueId, 'geoapify:Fixture Bistro');

          const day = (await saved()).days[0];
          assert.equal(
            day.totalWalkingMiles,
            Number(
              day.stops
                .reduce(
                  (miles, stop) =>
                    miles + (stop.travelFromPrevious?.distanceMiles ?? 0),
                  0,
                )
                .toFixed(1),
            ),
          );
          assert.match(
            await page
              .getByRole('status', { name: 'Planning adjustments' })
              .innerText(),
            /activities.*normally targets/i,
          );
          assert.equal(
            await page
              .getByText(/bridge access, waterways and ferry routes/)
              .count(),
            1,
          );
          const beforeConflict = await saved();
          providerVenue = feature(
            'Far Staten Island Park',
            -74.246,
            40.514,
            'leisure.park',
          );
          await park.getByRole('button', { name: /Swap venue/ }).click();
          await context.route(
            'https://api.geoapify.com/v1/geocode/autocomplete**',
            (route) =>
              route.fulfill({
                json: {
                  results: [
                    {
                      place_id: 'staten-island',
                      formatted: 'Staten Island anchor',
                      lat: 40.514,
                      lon: -74.246,
                    },
                  ],
                },
              }),
          );
          await discover(
            swap,
            'Nature',
            'Far Staten Island Park',
            'Swap in',
            'Staten Island anchor',
          );
          await swap
            .locator('.nearby-discovery')
            .getByText(/itinerary is unchanged/)
            .waitFor();
          assert.deepEqual(await saved(), beforeConflict);
          await swap.locator('.modal-close').click();
          assert.equal(liveRequests, 5);
          const beforeOffline = liveRequests;
          await page.waitForFunction(
            () => navigator.serviceWorker.controller !== null,
          );
          await context.setOffline(true);
          await page.reload();
          await park.getByRole('button', { name: 'Details' }).click();
          const modal = page.getByRole('dialog');
          await modal.getByText('Hours unverified', { exact: true }).waitFor();
          await modal.getByText('Price unknown').waitFor();
          await modal.getByText(/Estimated visit/).waitFor();
          await modal.getByRole('link', { name: 'Geoapify' }).waitFor();
          await modal.getByRole('link', { name: /OpenStreetMap/ }).waitFor();
          await modal
            .getByRole('button', { name: 'Close venue details' })
            .click();
          await park.getByRole('button', { name: /Remove stop/ }).click();
          await park.waitFor({ state: 'hidden' });
          assert.equal(liveRequests, beforeOffline);
          assert.deepEqual(errors, []);
          assert.equal(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            true,
          );
        },
      );
      console.log(`PASS discovery browser ${width}px`);
      if (process.env.PEAR_DISCOVERY_TRACE === '1')
        await context.tracing.stop();
    } catch (error) {
      const dir = await mkdtemp(join(tmpdir(), 'pear-discovery-'));
      await page.screenshot({ path: join(dir, 'failure.png') }).catch(() => {});
      if (process.env.PEAR_DISCOVERY_TRACE === '1')
        await context.tracing
          .stop({ path: join(dir, 'trace.zip') })
          .catch(() => {});
      console.error('Browser diagnostics:', dir, errors);
      throw error;
    } finally {
      releaseDelayed();
      await context.close();
    }
  }
} finally {
  await browser.close();
}
