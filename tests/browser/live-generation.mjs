import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { selectTripDates } from './trip-dates.mjs';

// Run against the production preview built with a fixture Geoapify key.
const baseUrl = process.env.PEAR_PREVIEW_URL ?? 'http://127.0.0.1:4181';
const browser = await chromium.launch({ headless: true });
try {
  for (const width of [360, 1280]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.name));
    let calls = 0;
    let generationCalls = 0;
    let mode = 'quota';
    let release;
    const held = new Promise((resolve) => {
      release = resolve;
    });
    await context.route('https://maps.geoapify.com/**', (route) =>
      route.abort(),
    );
    await context.route('https://api.geoapify.com/**', async (route) => {
      calls++;
      const url = new URL(route.request().url());
      if (
        url.pathname.endsWith('/place-details') ||
        url.searchParams.get('filter')?.endsWith(',1800')
      )
        generationCalls++;
      if (mode === 'held') {
        await held;
        await route.fulfill({ status: 429 }).catch(() => {});
        return;
      }
      if (mode === 'quota') return route.fulfill({ status: 429 });
      if (url.pathname.endsWith('/autocomplete')) {
        const inManhattan = url.searchParams.get('text')?.includes('Flatiron');
        return route.fulfill({
          json: {
            results: [
              {
                place_id: inManhattan ? 'flatiron' : 'brooklyn',
                formatted: inManhattan ? 'Flatiron, Manhattan' : 'Brooklyn, NY',
                lat: inManhattan ? 40.741 : 40.69,
                lon: inManhattan ? -73.986 : -73.99,
              },
            ],
          },
        });
      }
      if (url.pathname.endsWith('/place-details')) {
        return route.fulfill({
          json: {
            type: 'FeatureCollection',
            features: [
              {
                properties: {
                  feature_type: 'details',
                  datasource: { raw: { opening_hours: 'Mo-Su 09:00-22:00' } },
                },
              },
            ],
          },
        });
      }
      const isFood =
        url.searchParams.get('categories') === 'catering.restaurant';
      const kind = isFood ? 'Restaurant' : 'Nightlife';
      return route.fulfill({
        json: {
          type: 'FeatureCollection',
          features: Array.from({ length: 12 }, (_, index) => ({
            type: 'Feature',
            geometry: {
              type: 'Point',
              coordinates: [-73.986 + index * 0.00005, 40.741],
            },
            properties: {
              place_id: `${kind}-${index}`,
              name: `Live ${kind} ${index}`,
              categories: [isFood ? 'catering.restaurant' : 'adult.nightclub'],
            },
          })),
        },
      });
    });
    const save = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem('active_trip')));
    const liveButton = page.getByRole('button', {
      name: 'Generate my itinerary',
    });
    const newTrip = async () => {
      await page.getByRole('button', { name: 'Clear saved trip' }).click();
      await liveButton.waitFor();
    };
    try {
      await page.clock.setFixedTime(new Date('2026-03-10T12:00:00Z'));
      await page.goto(baseUrl);
      await selectTripDates(page, 2);
      await liveButton.click();
      await page
        .getByText(/Generated from the curated catalog. Geoapify/)
        .waitFor();
      assert.equal(calls, 1);
      const curated = await save();
      assert.ok(
        curated.days.every((day) =>
          day.stops.every((stop) => !stop.venueId.startsWith('geoapify:')),
        ),
      );
      await newTrip();
      await page.reload(); // Clear the in-memory provider quota window before the next independent scenario.
      await selectTripDates(page, 2);
      mode = 'held';
      const started = page.waitForRequest(
        (request) => new URL(request.url()).pathname === '/v2/places',
      );
      await liveButton.evaluate((button) => {
        button.click();
        button.click();
      });
      await started;
      await selectTripDates(page, 1, { keepStart: true });
      release();
      await liveButton.waitFor();
      assert.equal(calls, 2);
      assert.equal(
        await page.getByText(/Generated from the curated catalog/).count(),
        0,
      );
      assert.equal(await save(), null);

      mode = 'success';
      const input = page.getByRole('combobox', {
        name: 'Destination',
      });
      await input.fill('Brooklyn');
      await page.getByRole('option', { name: 'Brooklyn, NY' }).click();
      assert.equal(await liveButton.isEnabled(), false);
      await page.getByText(/Choose a verified destination/).waitFor();
      await input.fill('Flatiron');
      await page.getByRole('option', { name: 'Flatiron, Manhattan' }).click();
      await page.getByRole('button', { name: 'Start date' }).click();
      await page
        .getByRole('button', { name: 'Saturday, March 7, 2026' })
        .click();
      assert.equal(await liveButton.isEnabled(), false);
      await page.getByRole('button', { name: 'End date' }).click();
      await page.getByRole('button', { name: 'Monday, March 9, 2026' }).click();
      for (const name of ['History', 'Food', 'Nightlife', 'Relaxed'])
        await page.getByRole('button', { name, exact: true }).click();
      const beforeGeneration = generationCalls;
      await liveButton.click();
      await page.getByText(/Generated with live Manhattan venues/).waitFor();
      assert.equal(generationCalls - beforeGeneration, 14);
      const expanded = await save();
      const liveStops = expanded.days
        .flatMap((day) => day.stops)
        .filter((stop) => stop.venueId.startsWith('geoapify:'));
      assert.equal(expanded.days.length, 3);
      assert.equal(expanded.startDate, '2026-03-07');
      assert.ok(liveStops.length > 0);
      assert.ok(
        liveStops.every(
          (stop) =>
            stop.venue.openingHour === 9 && stop.venue.closingHour === 22,
        ),
      );
      const dayIndex = expanded.days.findIndex((day) =>
        day.stops.some(
          (stop) => stop.venueId.startsWith('geoapify:') && !stop.isMealSlot,
        ),
      );
      assert.ok(dayIndex >= 0);
      await page.waitForFunction(
        () => navigator.serviceWorker.controller !== null,
      );
      await context.setOffline(true);
      const beforeOfflineReload = calls;
      await page.reload();
      await page
        .getByRole('button', { name: new RegExp(`Day ${dayIndex + 1}`) })
        .click();
      const liveActivity = expanded.days[dayIndex].stops.find(
        (stop) => stop.venueId.startsWith('geoapify:') && !stop.isMealSlot,
      );
      const card = page.locator('.stop-card').filter({
        has: page.getByRole('heading', {
          name: liveActivity.venue.name,
          exact: true,
        }),
      });
      await card.getByText(/Provider-reported hours/).waitFor();
      await card.getByRole('button', { name: 'Details' }).click();
      const details = page.getByRole('dialog');
      await details
        .getByText('Provider-reported hours', { exact: true })
        .waitFor();
      await details.getByText('9:00 AM–10:00 PM', { exact: true }).waitFor();
      await details.getByText('Price unknown').waitFor();
      await details.getByRole('link', { name: 'Geoapify' }).waitFor();
      await details
        .getByRole('button', { name: 'Close venue details' })
        .click();
      await card.getByRole('button', { name: 'Remove stop' }).click();
      await card.waitFor({ state: 'hidden' });
      assert.equal(calls, beforeOfflineReload);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      assert.deepEqual(errors, []);
      console.log(
        `PASS live generation browser ${width}px, admitted 12 and scheduled ${liveStops.length} live stops`,
      );
    } finally {
      release();
      await context.close();
    }
  }
} finally {
  await browser.close();
}
