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
  city: 'New York',
  country: 'United States',
  country_code: 'us',
  timezone: { name: 'America/New_York' },
  lat: 40.69,
  lon: -73.99,
};
const jersey = {
  place_id: 'jersey',
  formatted: 'Jersey City, New Jersey',
  city: 'Jersey City',
  country_code: 'us',
  timezone: { name: 'America/New_York' },
  lat: 40.7317,
  lon: -74.0634,
};
const paris = {
  place_id: 'paris',
  formatted: 'Paris, France',
  lat: 48.8566,
  lon: 2.3522,
  city: 'Paris',
  country: 'France',
  country_code: 'fr',
  timezone: { name: 'Europe/Paris' },
};
function feature(id, lng, lat, ...categories) {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: {
      place_id: id,
      name: id,
      formatted: 'Fixture address',
      categories: categories.length ? categories : ['catering.restaurant'],
    },
  };
}

try {
  for (const width of [360, 1280]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: 'reduce',
    });
    // Traces can include request URLs. Only enable them for a build with the fixture key.
    if (process.env.PEAR_DISCOVERY_TRACE === '1')
      await context.tracing.start({ screenshots: true, snapshots: true });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const requests = [];
    const errors = [];
    let natureFailure = true;
    let reverseRequests = 0;
    let releaseLatePlaces;
    const latePlaces = new Promise((resolve) => {
      releaseLatePlaces = resolve;
    });
    let releaseDelayed;
    const delayedResponse = new Promise((resolve) => {
      releaseDelayed = resolve;
    });
    page.on('pageerror', (error) => errors.push(error.message));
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
            results:
              query === 'Paris'
                ? [paris]
                : query === 'Jersey'
                  ? [jersey]
                  : [brooklyn],
          },
        });
        return;
      }
      if (url.pathname.endsWith('/reverse')) {
        reverseRequests++;
        return route.fulfill({
          json: {
            results: [
              {
                ...brooklyn,
                formatted: 'Map fixture, New York',
                lat: Number(url.searchParams.get('lat')),
                lon: Number(url.searchParams.get('lon')),
              },
            ],
          },
        });
      }
      if (url.pathname !== '/v2/places') return route.abort();
      const filter = url.searchParams.get('filter');
      const offset = Number(url.searchParams.get('offset'));
      const category = url.searchParams.get('categories');
      requests.push({
        filter,
        offset,
        category,
        limit: url.searchParams.get('limit'),
      });
      const [lng, lat] = url.searchParams
        .get('bias')
        .slice(10)
        .split(',')
        .map(Number);
      const first = feature(
        lat > 45 ? 'Bakery One' : 'Brooklyn Cafe',
        lng,
        lat,
        'catering.restaurant',
        'catering.bar',
      );
      let features = [];
      if (lng === jersey.lon && category.startsWith('catering.restaurant')) {
        await latePlaces;
        return route
          .fulfill({
            json: {
              type: 'FeatureCollection',
              features: [feature('Late result', lng, lat)],
            },
          })
          .catch(() => {});
      }
      if (category.includes('leisure.park')) {
        if (natureFailure) {
          natureFailure = false;
          return route.fulfill({ status: 503 });
        }
        features = [feature('Park One', lng, lat + 0.003, 'leisure.park')];
      } else if (category.startsWith('catering.restaurant')) {
        features = offset
          ? [first, feature('Cafe Two', lng + 0.001, lat)]
          : Array.from({ length: 20 }, () => first);
      } else if (category.startsWith('catering.bar')) {
        features = [first];
      }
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
      await page.getByText('Other ways to plan', { exact: true }).click();
      await page
        .getByRole('button', { name: 'Explore and plan selected places' })
        .click();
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
          .getByRole('button', {
            name: 'Generate NYC from the offline catalog',
          })
          .click();
        await page.getByRole('button', { name: 'Add a stop' }).waitFor();
        const saved = await page.evaluate(() =>
          JSON.parse(localStorage.getItem('active_trip')),
        );
        assert.equal(saved.durationDays, 2);
        assert.ok(saved.startDate);
        assert.equal(requests.length, 0);
        console.log(`PASS discovery without key ${width}px`);
        continue;
      }
      const category = page.getByLabel('Focus category');
      const selectLocation = async (query, name) => {
        await input.fill(query);
        await page.getByRole('option', { name }).click();
      };
      async function allCategoriesLoaded() {
        await page.waitForFunction(() =>
          [
            ...document.querySelectorAll(
              '.nearby-controls option[value="Nightlife"]',
            ),
          ].some((option) => option.textContent.includes('(1)')),
        );
      }

      await step(
        'worldwide autocomplete, automatic search and stale suggestions',
        async () => {
          if (width < 900)
            await page.getByRole('button', { name: 'Show map' }).click();
          await page.locator('.discovery-map').waitFor();
          await page.getByRole('button', { name: 'Zoom in' }).click();
          assert.equal(await area.isDisabled(), true);
          assert.equal(requests.length, 0);
          await page.getByRole('button', { name: 'Hide map' }).click();
          const oldRequest = page.waitForRequest(
            (request) =>
              new URL(request.url()).searchParams.get('text') === 'Old query',
          );
          await input.fill('Old query');
          await oldRequest;
          await selectLocation('Paris', 'Paris, France');
          releaseDelayed();
          await results.getByText('Bakery One').waitFor();
          await allCategoriesLoaded();
          assert.equal(await input.inputValue(), 'Paris, France');
          assert.equal(await page.getByRole('listbox').count(), 0);
          assert.equal(requests.length, 6);
          assert.equal(
            new Set(requests.map(({ category }) => category)).size,
            6,
          );
          assert.ok(
            requests.every(
              ({ filter, limit, offset }) =>
                filter === 'circle:2.3522,48.8566,1000' &&
                limit === '20' &&
                offset === 0,
            ),
          );
          assert.equal(reverseRequests, 0);
        },
      );
      await step('independent category failures and pagination', async () => {
        await category.selectOption('Nature');
        await page.getByText(/Location search is unavailable/).waitFor();
        await page.getByRole('button', { name: 'Retry Nature' }).click();
        await results.getByText('Park One').waitFor();
        assert.equal(requests.length, 7);
        assert.match(requests[6].category, /leisure.park/);
        await category.selectOption('Food');
        const foodSection = page
          .locator('.discovery-category')
          .filter({ hasText: 'Food' });
        assert.equal(await foodSection.locator('li').count(), 1);
        await page.getByRole('button', { name: 'Load more Food' }).click();
        await results.getByText('Cafe Two').waitFor();
        assert.equal(await foodSection.locator('li').count(), 2);
        assert.equal(requests.length, 8);
        assert.equal(requests[7].category, requests[0].category);
        assert.equal(requests[7].offset, 20);
      });
      await step(
        'shared marker identity, synchronization and explicit viewport search',
        async () => {
          await page.getByRole('button', { name: 'Show map' }).click();
          await page.locator('.discovery-anchor-marker').waitFor();
          await page.getByText(/Map tiles are unavailable/).waitFor();
          assert.equal(
            await page.locator('.discovery-place-marker').count(),
            3,
          );
          await page
            .locator('.discovery-place-marker[title="Park One"]')
            .press('Enter');
          assert.equal(await category.inputValue(), 'Nature');
          await results
            .locator('li.selected-place')
            .getByText('Park One')
            .waitFor();
          await category.selectOption('Food');
          await results.getByRole('button', { name: 'Cafe Two' }).click();
          await page.locator('.selected-marker[title="Cafe Two"]').waitFor();
          const map = page.locator('.discovery-map');
          assert.equal(await map.locator('.pear-marker-dot').count(), 4);
          assert.equal(await map.locator('.pear-marker-number').count(), 0);
          if (process.env.PEAR_REVIEW_DIR)
            await map.screenshot({
              path: join(
                process.env.PEAR_REVIEW_DIR,
                `pear-discovery-${width}.png`,
              ),
            });
          if (process.env.PEAR_DISCOVERY_MARKERS_ONLY === '1') return;
          const bounds = await map.boundingBox();
          await page.mouse.move(bounds.x + 50, bounds.y + 110);
          await page.mouse.down();
          await page.mouse.move(bounds.x + 100, bounds.y + 110, { steps: 5 });
          await page.mouse.up();
          for (let i = 0; i < 3; i++)
            await page.getByRole('button', { name: 'Zoom in' }).click();
          assert.equal(requests.length, 8);
          await area.click();
          await area.click();
          await allCategoriesLoaded();
          assert.equal(requests.length, 14);
          assert.ok(
            requests
              .slice(8)
              .every(
                ({ filter, offset }) =>
                  filter.startsWith('rect:') && offset === 0,
              ),
          );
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
      if (process.env.PEAR_DISCOVERY_MARKERS_ONLY === '1') {
        assert.deepEqual(errors, []);
        console.log(`PASS discovery marker keyboard and card selection at ${width}px`);
        continue;
      }
      await step(
        'stale category result and map click reverse geocoding',
        async () => {
          const stale = page.waitForRequest(
            (request) =>
              new URL(request.url()).searchParams.get('filter') ===
              'circle:-74.0634,40.7317,1000',
          );
          await selectLocation('Jersey', /Jersey City/);
          await stale;
          await selectLocation('Brooklyn', /Brooklyn, New York/);
          releaseLatePlaces();
          await results.getByText('Brooklyn Cafe').waitFor();
          await allCategoriesLoaded();
          assert.equal(await results.getByText('Late result').count(), 0);

          const before = requests.length;
          await page
            .locator('.discovery-map')
            .click({ position: { x: 95, y: 90 } });
          await page.waitForFunction(
            () =>
              document.querySelector('.nearby-discovery input').value ===
              'Map fixture, New York',
          );
          await allCategoriesLoaded();
          assert.equal(reverseRequests, 1);
          assert.equal(requests.length - before, 6);
        },
      );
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
          await page
            .getByRole('button', {
              name: 'Generate NYC from the offline catalog',
            })
            .click();
          const catalog = page.locator('#add-stop-dialog');
          assert.equal(await catalog.isVisible(), false);
          await page.getByRole('button', { name: 'Add a stop' }).click();
          await catalog.waitFor();
          await catalog
            .getByText(/Live discovery is unavailable offline/)
            .waitFor();
          assert.equal(
            await catalog.getByRole('button', { name: 'Search nearby' }).isDisabled(),
            true,
          );
          assert.equal(requests.length, previousRequests);
          await catalog.getByRole('button', { name: 'Close' }).click();
          await catalog.waitFor({ state: 'hidden' });
          assert.deepEqual(errors, []);
        },
      );
      await step(
        'live edits, persisted labels and offline reload',
        async () => {
          await context.setOffline(false);
          let liveRequests = 0;
          const saved = () =>
            page.evaluate(() =>
              JSON.parse(localStorage.getItem('active_trip')),
            );
          const original = await saved();
          const lastVenue = original.days[0].stops.at(-1).venue;
          const firstMeal = original.days[0].stops.find(
            (stop) => stop.isMealSlot,
          );
          const providerVenues = [
            feature(
              'Fixture Gallery',
              lastVenue.lng,
              lastVenue.lat,
              'entertainment.culture.gallery',
            ),
            feature(
              'Fixture Park',
              lastVenue.lng,
              lastVenue.lat,
              'leisure.park',
            ),
            feature('Fixture Bistro', firstMeal.venue.lng, firstMeal.venue.lat),
            feature('Far Staten Island Park', -74.246, 40.514, 'leisure.park'),
          ];
          await context.route(
            'https://api.geoapify.com/v2/places**',
            (route) => {
              liveRequests++;
              const tags = new URL(route.request().url()).searchParams
                .get('categories')
                .split(',');
              return route.fulfill({
                json: {
                  type: 'FeatureCollection',
                  features: providerVenues.filter((venue) =>
                    venue.properties.categories.some((tag) =>
                      tags.includes(tag),
                    ),
                  ),
                },
              });
            },
          );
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
            if (
              (await summary.count()) &&
              (await summary.locator('..').getAttribute('open')) === null
            )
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
              await discovery
                .getByLabel('Focus category')
                .selectOption(category);
            if (!anchorLabel)
              await discovery
                .getByRole('button', { name: 'Search nearby' })
                .click();
            const result = discovery.locator('li').filter({
              has: page.getByRole('heading', { name: venue, exact: true }),
            });
            const addToDay = result.getByRole('button', {
              name: `Add ${venue} to day`,
            });
            if (await addToDay.count()) {
              await addToDay.click();
            } else {
              await result.getByText('Visit information').click();
              await result
                .getByRole('button', { name: action + ' ' + venue, exact: true })
                .click();
            }
          };

          await discover(catalog, 'Art', 'Fixture Gallery', 'Add');
          await catalog.getByText('Fixture Gallery added to Day 1.').waitFor();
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
          await page.waitForFunction(() =>
            JSON.parse(localStorage.getItem('active_trip')).days[0].stops.some(
              (stop) => stop.venueId === 'geoapify:Fixture Gallery',
            ),
          );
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
          await lunch.getByRole('button', { name: /Swap venue/ }).click();
          await discover(swap, 'Food', 'Fixture Bistro', 'Swap in');
          await swap.waitFor({ state: 'hidden' });
          await page.waitForFunction(() =>
            JSON.parse(localStorage.getItem('active_trip')).days[0].stops.some(
              (stop) => stop.venueId === 'geoapify:Fixture Bistro',
            ),
          );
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
          assert.ok(liveRequests >= 5 && liveRequests <= 25);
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
      await step(
        'worldwide selected trip, replacement, direct add and offline reload',
        async () => {
          await context.setOffline(false);
          // The provider data changes for this scenario after the Places cache expires.
          await page.clock.install({
            time: new Date(Date.now() + 16 * 60_000),
          });
          await context.route(
            'https://api.geoapify.com/v1/geocode/autocomplete**',
            (route) =>
              route.fulfill({
                json: {
                  results: [
                    new URL(route.request().url()).searchParams.get('text') ===
                    'Paris'
                      ? paris
                      : brooklyn,
                  ],
                },
              }),
          );
          const venueCalls = [];
          await context.route(
            'https://api.geoapify.com/v2/places**',
            (route) => {
              const params = new URL(route.request().url()).searchParams;
              const category = params.get('categories');
              const [lng, lat] = params
                .get('bias')
                .slice(10)
                .split(',')
                .map(Number);
              venueCalls.push(category);
              const france = lng > 0;
              const fixtures = category.includes('gallery')
                ? [
                    feature(
                      france ? 'Paris Gallery' : 'Brooklyn Gallery',
                      lng,
                      lat,
                      'entertainment.culture.gallery',
                    ),
                  ]
                : category.startsWith('catering.restaurant')
                  ? [
                      feature(
                        france ? 'Paris Bistro' : 'Brooklyn Bistro',
                        lng,
                        lat,
                        'catering.restaurant',
                      ),
                    ]
                  : category.includes('leisure.park')
                    ? [
                        feature(
                          france ? 'Paris Park' : 'Brooklyn Park',
                          lng,
                          lat,
                          'leisure.park',
                        ),
                        ...(france
                          ? [feature('Paris Garden', lng, lat, 'leisure.park')]
                          : []),
                      ]
                    : category.includes('heritage')
                      ? [feature('Paris Memorial', lng, lat, 'heritage')]
                      : [];
              return route.fulfill({
                json: { type: 'FeatureCollection', features: fixtures },
              });
            },
          );
          await page
            .getByRole('button', { name: 'Explore places', exact: true })
            .click();
          const explore = page.locator('#explore-places');
          const panel = explore.getByRole('region', {
            name: /Selected places/,
          });
          const tripDraft = page.getByRole('dialog', {
            name: 'Plan selected places',
          });
          const saved = () =>
            page.evaluate(() =>
              JSON.parse(localStorage.getItem('active_trip')),
            );
          const oldTrip = await saved();
          const pickLocation = async (query, label) => {
            await explore
              .getByRole('combobox', {
                name: 'Address, landmark, or neighborhood',
              })
              .fill(query);
            await explore.getByRole('option', { name: label }).click();
          };
          const showCategory = async (name) => {
            const toggle = explore.getByRole('button', {
              name: new RegExp('^' + name + ' '),
            });
            if ((await toggle.getAttribute('aria-expanded')) === 'false')
              await toggle.click();
          };
          const row = (name) =>
            explore.locator('.nearby-results > li').filter({
              has: page.getByRole('button', { name, exact: true }),
            });
          const select = (name) =>
            row(name)
              .getByRole('button', { name: 'Add to selected places' })
              .click();

          const destinationInput = explore.getByRole('combobox', {
            name: 'Address, landmark, or neighborhood',
          });
          await destinationInput.fill('Paris');
          const parisOption = explore.getByRole('option', {
            name: /Paris, France/,
          });
          await parisOption.waitFor();
          assert.equal(await parisOption.getByRole('button').count(), 0);
          await destinationInput.press('ArrowDown');
          await destinationInput.press('Enter');
          await showCategory('Art');
          await select('Paris Gallery');
          await select('Paris Bistro');
          await pickLocation('Brooklyn', /Brooklyn, New York/);
          await select('Brooklyn Bistro');
          await panel.getByText('Paris Gallery', { exact: false }).waitFor();
          await panel.getByText('Brooklyn Bistro', { exact: false }).waitFor();
          await page.reload();
          await page
            .getByRole('button', { name: 'Explore places', exact: true })
            .click();
          await panel.getByText('Paris Gallery', { exact: false }).waitFor();
          await panel.getByText('Brooklyn Bistro', { exact: false }).waitFor();

          await panel
            .getByRole('button', { name: 'Plan selected places' })
            .click();
          await tripDraft.getByLabel('Destination').selectOption('paris');
          await tripDraft.getByLabel('Trip duration').selectOption('7');
          await tripDraft.getByLabel('Day for Paris Bistro').selectOption('7');
          await tripDraft
            .getByLabel('Meal for Paris Bistro')
            .selectOption('dinner');
          await tripDraft
            .getByRole('button', { name: 'Create itinerary' })
            .click();
          await tripDraft
            .getByRole('button', { name: 'Replace itinerary' })
            .waitFor();
          assert.equal((await saved()).id, oldTrip.id);
          await tripDraft
            .getByRole('button', { name: 'Back to draft' })
            .click();
          assert.equal(
            await tripDraft.getByLabel('Meal for Paris Bistro').inputValue(),
            'dinner',
          );
          await tripDraft
            .getByRole('button', { name: 'Create itinerary' })
            .click();
          await page.evaluate(() => {
            const storageWrite = Storage.prototype.setItem;
            const indexedDb = window.indexedDB;
            Object.defineProperty(window, 'indexedDB', {
              configurable: true,
              value: null,
            });
            Storage.prototype.setItem = () => {
              throw new Error('fixture storage failure');
            };
            window.restoreTripStorageFixture = () => {
              Storage.prototype.setItem = storageWrite;
              Object.defineProperty(window, 'indexedDB', {
                configurable: true,
                value: indexedDb,
              });
            };
          });
          await tripDraft
            .getByRole('button', { name: 'Replace itinerary' })
            .click();
          await tripDraft.getByRole('alert').waitFor();
          assert.equal((await saved()).id, oldTrip.id);
          await page.evaluate(() => window.restoreTripStorageFixture());
          await tripDraft
            .getByRole('button', { name: 'Replace itinerary' })
            .click();
          await tripDraft.waitFor({ state: 'hidden' });
          await page.getByText(/Europe\/Paris/).waitFor();
          assert.equal((await saved()).days[6].stops[0].arrivalTime, '6:30 PM');
          await page
            .getByRole('button', { name: 'Explore places', exact: true })
            .click();
          await panel.getByText('Brooklyn Bistro', { exact: false }).waitFor();
          await showCategory('Nature');
          const parkRow = row('Paris Park');
          await parkRow
            .getByLabel('Itinerary day for Paris Park')
            .selectOption('7');
          await parkRow
            .getByRole('button', { name: 'Add Paris Park to day' })
            .click();
          await explore.getByText('Paris Park added to Day 7.').waitFor();
          await page.waitForFunction(
            () =>
              JSON.parse(localStorage.getItem('active_trip')).days[6].stops
                .length === 2,
          );
          await parkRow
            .getByRole('button', { name: 'Add Paris Park to day' })
            .click();
          await explore
            .getByRole('alert')
            .filter({ hasText: 'already in this trip' })
            .waitFor();
          const daySeven = page.getByRole('button', { name: /^Day 7\b/ });
          await daySeven.click();
          const travelLeg = (from, to) =>
            page.getByRole('group', { name: `Travel from ${from} to ${to}` });
          const setBike = async (from, to) => {
            const leg = travelLeg(from, to);
            await leg.getByRole('button', { name: 'Edit travel' }).click();
            await leg.getByLabel('Travel mode').selectOption('bike');
            await leg.getByLabel('Travel time (minutes)').fill('25');
            await leg
              .getByRole('button', { name: 'Apply', exact: true })
              .click();
            await leg.getByText(/25 min entered/).waitFor();
            await page.waitForFunction(() =>
              Object.values(
                JSON.parse(localStorage.getItem('active_trip'))
                  .transportation ?? {},
              ).some(({ mode, minutes }) => mode === 'bike' && minutes === 25),
            );
          };
          const noTravelChoices = () =>
            page.waitForFunction(
              () =>
                !JSON.parse(localStorage.getItem('active_trip')).transportation,
            );
          await setBike('Paris Park', 'Paris Bistro');
          await showCategory('History');
          const memorial = row('Paris Memorial');
          await memorial
            .getByLabel('Itinerary day for Paris Memorial')
            .selectOption('7');
          await memorial
            .getByRole('button', { name: 'Add Paris Memorial to day' })
            .click();
          await explore.getByText('Paris Memorial added to Day 7.').waitFor();
          await noTravelChoices();

          await setBike('Paris Park', 'Paris Memorial');
          const park = page
            .locator('.timeline .stop-card')
            .filter({ hasText: 'Paris Park' });
          await park.getByRole('button', { name: 'Move stop down' }).click();
          await travelLeg('Paris Memorial', 'Paris Park').waitFor();
          await noTravelChoices();

          await setBike('Paris Park', 'Paris Bistro');
          await park.getByRole('button', { name: /Swap venue/ }).click();
          const swap = page.locator('.swap-modal');
          await swap
            .locator('summary')
            .filter({ hasText: 'Find places nearby' })
            .click();
          await swap.getByLabel('Focus category').selectOption('Nature');
          await swap.getByRole('button', { name: 'Search nearby' }).click();
          const gardenOption = swap.locator('li').filter({
            has: page.getByRole('heading', {
              name: 'Paris Garden',
              exact: true,
            }),
          });
          await gardenOption.getByText('Visit information').click();
          await gardenOption
            .getByRole('button', { name: 'Swap in Paris Garden' })
            .click();
          await swap.waitFor({ state: 'hidden' });
          await noTravelChoices();
          await setBike('Paris Garden', 'Paris Bistro');
          const travel = travelLeg('Paris Garden', 'Paris Bistro');
          const beforeOffline = venueCalls.length;
          await context.setOffline(true);
          await page.reload();
          await page.getByText(/Europe\/Paris/).waitFor();
          await page
            .getByRole('button', { name: 'Explore places', exact: true })
            .click();
          await panel.getByText('Paris Gallery', { exact: false }).waitFor();
          await daySeven.click();
          await travel.getByText(/25 min entered/).waitFor();
          assert.equal(
            (await saved()).days[6].stops.at(-1).arrivalTime,
            '6:30 PM',
          );
          const garden = page
            .locator('.timeline .stop-card')
            .filter({ hasText: 'Paris Garden' });
          await garden.getByRole('button', { name: /Remove stop/ }).click();
          await garden.waitFor({ state: 'hidden' });
          await noTravelChoices();
          assert.equal(venueCalls.length, beforeOffline);
          await page.getByRole('button', { name: 'Clear saved trip' }).click();
          await page.getByText('Other ways to plan', { exact: true }).click();
          await page
            .getByRole('button', { name: 'Explore and plan selected places' })
            .click();
          await page
            .getByRole('button', {
              name: /Generate NYC from the offline catalog/,
            })
            .waitFor();
          await panel.getByText('Paris Gallery', { exact: false }).waitFor();
          await panel
            .getByRole('button', { name: 'Plan selected places' })
            .click();
          await tripDraft.getByLabel('Destination').selectOption('paris');
          await tripDraft
            .getByRole('button', { name: 'Create itinerary' })
            .click();
          await tripDraft.waitFor({ state: 'hidden' });
          await page.getByText(/Europe\/Paris/).waitFor();
          assert.equal((await saved()).durationDays, 1);
          assert.equal(venueCalls.length, beforeOffline);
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
      releaseLatePlaces();
      await context.close();
    }
  }
} finally {
  await browser.close();
}
