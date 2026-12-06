import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { selectTripDates } from './trip-dates.mjs';

// Run against a production preview so service-worker/offline checks are real.
const baseUrl = process.env.PEAR_PREVIEW_URL ?? 'http://127.0.0.1:4180';
const venues = JSON.parse(
  await readFile('public/data/nyc_venues.json', 'utf8'),
);
const details = JSON.parse(
  await readFile('public/data/nyc_venue_details.json', 'utf8'),
);
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PEAR_BROWSER_EXECUTABLE
    ? { executablePath: process.env.PEAR_BROWSER_EXECUTABLE }
    : { channel: 'chrome' }),
});
const saved = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('active_trip')));
const containsVenue = (page, id) =>
  page.waitForFunction(
    (id) =>
      JSON.parse(localStorage.getItem('active_trip'))?.days.some((day) =>
        day.stops.some((stop) => stop.venueId === id),
      ),
    id,
  );
const minutes = (time) => {
  const [clock, period] = time.split(' ');
  const [h, m] = clock.split(':').map(Number);
  return (h % 12) * 60 + m + (period === 'PM' ? 720 : 0);
};
function validate(trip) {
  const used = new Set();
  for (const day of trip.days) {
    let previous = 540,
      meals = 0,
      walking = 0,
      dwell = 0;
    for (const [index, stop] of day.stops.entries()) {
      assert(!used.has(stop.venueId));
      used.add(stop.venueId);
      assert.equal(stop.venue.id, stop.venueId);
      const arrival = minutes(stop.arrivalTime),
        departure = minutes(stop.departureTime);
      assert(arrival >= previous + stop.transitBufferMinutes);
      assert(departure <= 1260);
      assert.equal(departure - arrival, stop.venue.dwellTimeMinutes);
      if (index)
        assert.equal(
          stop.transitBufferMinutes,
          stop.travelFromPrevious.durationMinutes + 15,
        );
      if (stop.isMealSlot) {
        const [start, end] = meals++ === 0 ? [720, 840] : [1110, 1260];
        assert(arrival >= start && departure <= end);
        assert(departure - arrival >= 60);
        assert.equal(stop.venue.category, 'Food');
      }
      walking += stop.travelFromPrevious?.distanceMiles ?? 0;
      dwell += departure - arrival;
      previous = departure;
    }
    assert.equal(meals, 2);
    assert.equal(day.totalWalkingMiles, Number(walking.toFixed(1)));
    assert.equal(day.totalDwellHours, Number((dwell / 60).toFixed(1)));
  }
}
const addDrawer = async (page) => {
  await page.getByRole('button', { name: /^Add a venue to Day/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await page.getByLabel('Category', { exact: true }).selectOption('');
  return dialog;
};
const closeDrawer = (drawer) =>
  drawer.getByRole('button', { name: 'Close', exact: true }).click();
const swapCard = (page, name) =>
  page
    .locator('.alternatives-list .stop-card')
    .filter({ has: page.getByRole('heading', { name, exact: true }) });
const overflow = async (page) =>
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );

try {
  for (const width of [360, 1280]) {
    const context = await browser.newContext({
      viewport: { width, height: 800 },
    });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(baseUrl);
    await selectTripDates(page, 2);
    await page.getByRole('button', { name: 'Generate my itinerary' }).click();
    await page.locator('.day-tab').first().waitFor();
    const original = await saved(page);
    validate(original);
    assert.deepEqual(
      original.days.map((day) => day.stops.map((stop) => stop.venueId)),
      [
        ['castle-clinton', 'american-indian', 'balthazar', 'johns-bleecker'],
        ['intrepid', 'los-tacos-chelsea', 'veselka', 'katz-deli'],
      ],
    );
    let drawer = await addDrawer(page);
    assert.equal(
      await drawer.locator('li').count(),
      32,
      'Full catalog minus eight already scheduled venues',
    );
    await page.getByLabel('Category', { exact: true }).selectOption('Art');
    assert(
      await drawer
        .getByRole('button', {
          name: 'Add Neue Galerie New York to Day 1',
          exact: true,
        })
        .isDisabled(),
    );
    assert.match(await drawer.innerText(), /Date\/access unverified/);
    await page.getByLabel('Category', { exact: true }).selectOption('Food');
    await drawer
      .getByRole('button', {
        name: 'Add Tick Tock Diner to Day 1',
        exact: true,
      })
      .click();
    await containsVenue(page, 'tick-tock-diner');
    await closeDrawer(drawer);
    let far = await saved(page);
    validate(far);
    assert.equal(far.days[0].stops.length, 5);
    assert.match(
      await page
        .getByRole('status', { name: 'Planning adjustments' })
        .innerText(),
      /two-mile cluster/,
    );
    assert((await page.locator('.transit-warning').count()) > 0);
    await overflow(page);
    await page.screenshot({
      path: join(tmpdir(), `pear-manual-geography-${width}.png`),
      fullPage: true,
    });

    await page
      .locator('.timeline .stop-card')
      .filter({
        has: page.getByRole('heading', {
          name: 'Tick Tock Diner',
          exact: true,
        }),
      })
      .getByRole('button', { name: 'Swap venue with alternative', exact: true })
      .click();
    await swapCard(page, 'Grand Central Terminal').click();
    await containsVenue(page, 'grand-central');
    drawer = await addDrawer(page);
    await drawer
      .getByRole('button', {
        name: 'Add Tick Tock Diner to Day 1',
        exact: true,
      })
      .click();
    await containsVenue(page, 'tick-tock-diner');
    await closeDrawer(drawer);
    far = await saved(page);
    validate(far);
    const instances = far.days.flatMap((day) =>
      day.stops.map((stop) => stop.id),
    );
    assert.equal(
      new Set(instances).size,
      instances.length,
      'Swapping an added stop and re-adding its original venue must retain unique stop identities',
    );
    assert.match(
      await page
        .getByRole('status', { name: 'Planning adjustments' })
        .innerText(),
      /4 activities/,
    );

    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() =>
      Boolean(navigator.serviceWorker.controller),
    );
    await context.setOffline(true);
    await page.reload();
    await page.locator('.day-tab').first().waitFor();
    assert.deepEqual((await saved(page)).days, far.days);
    assert.equal(
      await page.locator('.error-banner').count(),
      0,
      'Manual geography must not trigger regeneration',
    );
    await page
      .getByRole('button', { name: 'Remove stop', exact: true })
      .first()
      .click();
    await page.waitForFunction(
      (count) =>
        JSON.parse(localStorage.getItem('active_trip')).days[0].stops.length ===
        count,
      far.days[0].stops.length - 1,
    );
    assert(
      (await saved(page)).days[0].stops.some(
        (stop) => stop.venueId === 'tick-tock-diner',
      ),
    );
    validate(await saved(page));

    const regenerate = async () => {
      const id = (await saved(page)).id;
      await page
        .getByRole('button', { name: 'Regenerate', exact: true })
        .click();
      await page.waitForFunction(
        (id) => JSON.parse(localStorage.getItem('active_trip')).id !== id,
        id,
      );
      assert.deepEqual((await saved(page)).days, original.days);
    };
    await regenerate();
    await page
      .getByRole('button', { name: 'Swap venue with alternative', exact: true })
      .first()
      .click();
    assert.equal(
      await page.locator('.alternatives-list .stop-card').count(),
      32,
    );
    await swapCard(page, 'Brooklyn Bridge').click();
    await containsVenue(page, 'brooklyn-bridge');
    await page.locator('.alternatives-list').waitFor({ state: 'hidden' });
    const swapped = await saved(page);
    validate(swapped);
    assert.equal(
      swapped.days[0].stops.find(
        (stop) => stop.id === original.days[0].stops[0].id,
      ).venue.category,
      'Architecture',
    );
    assert.deepEqual(swapped.selectedCategories, ['History', 'Food']);

    await regenerate();
    drawer = await addDrawer(page);
    await drawer
      .getByRole('button', {
        name: 'Add Empire State Building to Day 1',
        exact: true,
      })
      .click();
    await containsVenue(page, 'empire-state');
    await closeDrawer(drawer);
    const provisional = await saved(page);
    validate(provisional);
    assert.match(
      await page
        .getByRole('status', { name: 'Planning adjustments' })
        .innerText(),
      /Empire State Building: Hours unverified/,
    );
    await page
      .locator('.timeline .stop-card')
      .filter({
        has: page.getByRole('heading', {
          name: 'Empire State Building',
          exact: true,
        }),
      })
      .getByRole('button', { name: 'View details', exact: true })
      .click();
    let modal = page.getByRole('dialog');
    assert.match(
      await modal.getByRole('status').innerText(),
      /Availability unverified/,
    );
    assert.doesNotMatch(
      await modal.innerText(),
      /Within catalog hours now|12:00 AM–12:00 AM/,
    );
    await overflow(page);
    await page.screenshot({
      path: join(tmpdir(), `pear-manual-details-${width}.png`),
    });
    await page.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    await page.reload();
    await page.locator('.day-tab').first().waitFor();
    assert.deepEqual((await saved(page)).days, provisional.days);
    assert.match(
      await page
        .getByRole('status', { name: 'Planning adjustments' })
        .innerText(),
      /Empire State Building: Hours unverified/,
    );
    assert.equal(await page.locator('.error-banner').count(), 0);
    await overflow(page);
    await page.screenshot({
      path: join(tmpdir(), `pear-manual-provisional-offline-${width}.png`),
      fullPage: true,
    });

    await regenerate();
    await page.getByRole('button', { name: /^Day 2/ }).click();
    drawer = await addDrawer(page);
    const before = await saved(page);
    await drawer
      .getByRole('button', {
        name: 'Add Museum of Modern Art to Day 2',
        exact: true,
      })
      .click();
    await drawer.getByRole('alert').waitFor();
    assert.match(
      await drawer.getByRole('alert').innerText(),
      /Museum of Modern Art needs 120 uninterrupted minutes/,
    );
    assert.match(
      await drawer.getByRole('alert').innerText(),
      /Known access windows/,
    );
    assert.deepEqual(
      await saved(page),
      before,
      'A failed edit must preserve the entire trip',
    );
    await closeDrawer(drawer);

    await regenerate();
    const meals = page
      .locator('.timeline .stop-card')
      .filter({ hasText: 'Protected meal' });
    await meals
      .nth(1)
      .getByRole('button', { name: 'Swap venue with alternative', exact: true })
      .click();
    const expectedFood = venues.filter(
      (v) =>
        v.category === 'Food' &&
        !original.days
          .flatMap((d) => d.stops.map((s) => s.venueId))
          .includes(v.id),
    );
    assert.deepEqual(
      await page.locator('.alternatives-list h3').allTextContents(),
      expectedFood.map((v) => v.name),
    );
    await swapCard(page, 'Chelsea Market').click();
    await containsVenue(page, 'chelsea-market');
    const replacedMeal = (await saved(page)).days[0].stops.find(
      (stop) => stop.venueId === 'chelsea-market',
    );
    assert(replacedMeal.isMealSlot);
    assert.equal(replacedMeal.venue.category, 'Food');
    validate(await saved(page));
    assert.match(
      await page
        .getByRole('status', { name: 'Planning adjustments' })
        .innerText(),
      /Chelsea Market: Date\/access unverified/,
    );
    assert.deepEqual(errors, []);
    await overflow(page);
    console.log(
      `PASS ${width}px: default; full catalog; distant Add; cross-category Swap; provisional hours; impossible edit; offline reload/editing; Food-only meals; warnings; no overflow/page errors`,
    );
    await context.close();
  }

  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
    serviceWorkers: 'block',
  });
  const fixtureVenues = venues.map((v) => ({
    ...v,
    lat: 40.7484,
    lng: -73.9857,
    dwellTimeMinutes: 45,
    openingHour: 0,
    closingHour: 24,
  }));
  const fixtureDetails = Object.fromEntries(
    Object.entries(details).map(([id, d]) => {
      const copy = {
        ...d,
        requiresDate: false,
        weeklyHours: Array.from({ length: 7 }, () => [[0, 1440]]),
      };
      delete copy.manualClosure;
      delete copy.manualNotBeforeMinutes;
      return [id, copy];
    }),
  );
  await context.route('**/data/*.json', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(
        route.request().url().endsWith('nyc_venues.json')
          ? fixtureVenues
          : fixtureDetails,
      ),
    }),
  );
  const page = await context.newPage();
  await page.goto(baseUrl);
  await selectTripDates(page, 1);
  await page.getByRole('button', { name: 'Relaxed', exact: true }).click();
  await page.getByRole('button', { name: 'Food', exact: true }).click();
  await page.getByRole('button', { name: 'Generate my itinerary' }).click();
  await page.locator('.day-tab').first().waitFor();
  const original = await saved(page),
    activities = () =>
      page
        .locator('.timeline .stop-card')
        .filter({ hasNotText: 'Protected meal' });
  await activities()
    .first()
    .getByRole('button', { name: 'Move stop down', exact: true })
    .click();
  await page.waitForFunction(
    (id) =>
      JSON.parse(localStorage.getItem('active_trip')).days[0].stops.filter(
        (s) => !s.isMealSlot,
      )[1].venueId === id,
    original.days[0].stops[0].venueId,
  );
  await activities()
    .nth(1)
    .getByRole('button', { name: 'Move stop up', exact: true })
    .click();
  await page.waitForFunction(
    (id) =>
      JSON.parse(localStorage.getItem('active_trip')).days[0].stops[0]
        .venueId === id,
    original.days[0].stops[0].venueId,
  );
  assert.deepEqual((await saved(page)).days, original.days);
  await context.close();
  console.log(
    'PASS controlled fixture: valid Move Down and Move Up retain the activity order requested by the user',
  );
} finally {
  await browser.close();
}
