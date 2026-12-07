import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.env.PEAR_PREVIEW_URL ?? 'http://127.0.0.1:4180';
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    viewport: {
      width: Number(process.env.PEAR_BROWSER_WIDTH ?? 360),
      height: 900,
    },
    timezoneId: 'America/Los_Angeles',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.clock.setFixedTime(new Date('2026-03-27T12:00:00Z'));
  const paris = {
    place_id: 'paris',
    formatted: 'Paris, France',
    lat: 48.856,
    lon: 2.352,
    city: 'Paris',
    country_code: 'fr',
    timezone: { name: 'Europe/Paris' },
  };
  const rome = {
    ...paris,
    place_id: 'rome',
    formatted: 'Rome, Italy',
    lat: 41.903,
    lon: 12.496,
    city: 'Rome',
    country_code: 'it',
    timezone: { name: 'Europe/Rome' },
  };
  const searchCalls = [];
  let detailCalls = 0;
  let holdRome;
  await context.route('https://maps.geoapify.com/**', (route) => route.abort());
  await context.route('https://api.geoapify.com/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/autocomplete'))
      return route.fulfill({
        json: {
          results: [url.searchParams.get('text') === 'Rome' ? rome : paris],
        },
      });
    if (url.pathname.endsWith('/place-details')) {
      detailCalls++;
      const id = url.searchParams.get('id');
      const opening_hours =
        id === 'Saturday Gallery'
          ? 'Sa 09:00-22:00'
          : 'Sa 09:00-22:00; Su 10:15-22:00';
      return route.fulfill({
        json: {
          type: 'FeatureCollection',
          features: [
            {
              properties: {
                feature_type: 'details',
                datasource: { raw: { opening_hours } },
              },
            },
          ],
        },
      });
    }
    const filter = url.searchParams.get('filter');
    searchCalls.push(filter);
    const generation = filter.endsWith(',1800');
    if (generation && filter.includes('12.496')) {
      if (holdRome) await holdRome;
      return route.fulfill({ status: 429 }).catch(() => {});
    }
    const categories = url.searchParams.get('categories');
    const food = categories.startsWith('catering.restaurant');
    const art = categories.includes('entertainment.culture.gallery');
    const names = food
      ? ['Paris Lunch', 'Paris Dinner']
      : art
        ? [
            'A Gallery',
            'B Gallery',
            'C Gallery',
            'D Gallery',
            ...(!generation ? ['Saturday Gallery', 'Weekend Gallery'] : []),
          ]
        : [];
    return route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: names.map((name) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [paris.lon, paris.lat] },
          properties: {
            place_id: name,
            name,
            formatted: 'Paris, France',
            city: 'Paris',
            country_code: 'fr',
            categories: [
              food ? 'catering.restaurant' : 'entertainment.culture.gallery',
            ],
          },
        })),
      },
    });
  });
  const saved = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('active_trip')));
  const explore = page.locator('#explore-places');
  const choose = async (query, option) => {
    await page
      .getByRole('combobox', { name: 'Destination', exact: true })
      .fill(query);
    await page.getByRole('option', { name: option }).click();
  };
  const live = page.getByRole('button', { name: 'Generate my itinerary' });
  await page.goto(baseUrl);
  await choose('Paris', 'Paris, France');
  assert.deepEqual(searchCalls, []);
  await page.getByRole('button', { name: 'Start date' }).click();
  await page.getByRole('button', { name: 'Saturday, March 28, 2026' }).click();
  await page.getByRole('button', { name: 'End date' }).click();
  await page.getByRole('button', { name: 'Sunday, March 29, 2026' }).click();
  for (const name of ['History', 'Food', 'Art', 'Packed'])
    await page.getByRole('button', { name, exact: true }).click();
  await live.click();
  await page.getByText('YOUR ITINERARY · PARIS, FRANCE').waitFor();
  await page.waitForFunction(
    () =>
      JSON.parse(localStorage.getItem('active_trip'))?.planningMode ===
      'automatic',
  );
  const generated = await saved();
  assert.equal(generated.startDate, '2026-03-28');
  assert.equal(generated.durationDays, 2);
  assert.deepEqual(
    generated.days.map((day) => day.stops[0].arrivalTime),
    ['9:00 AM', '10:15 AM'],
  );
  assert.deepEqual(
    generated.days.map(
      (day) => day.stops.filter((stop) => stop.isMealSlot).length,
    ),
    [2, 2],
  );
  await page.getByText('Repeated venues', { exact: true }).click();
  await page.getByText(/A Gallery · Days 1, 2/).waitFor();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const requestsBeforeReload = searchCalls.length;
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: /^Day 2\b/ }).click();
  await page
    .locator('.timeline .stop-card')
    .first()
    .getByRole('button', { name: 'Details' })
    .click();
  await page.getByRole('dialog').getByText('10:15 AM–10:00 PM').waitFor();
  await page.getByRole('button', { name: 'Close venue details' }).click();
  assert.equal(searchCalls.length, requestsBeforeReload);
  assert.equal(await page.locator('.error-banner').count(), 0);
  const firstLeg = page.getByRole('group', { name: /^Travel from/ }).first();
  await firstLeg.getByRole('button', { name: 'Edit travel' }).click();
  await firstLeg.getByLabel('Travel mode').selectOption('bike');
  await firstLeg.getByLabel('Travel time (minutes)').fill('5');
  await firstLeg.getByRole('button', { name: 'Apply', exact: true }).click();
  await firstLeg.getByText(/5 min entered/).waitFor();
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem('active_trip')).transportation,
  );

  await context.setOffline(false);
  const beforeRegeneration = await saved();
  const callsBeforeRegeneration = [searchCalls.length, detailCalls];
  await page.getByRole('button', { name: 'Plan another trip' }).click();
  await page.getByText('2 days selected').waitFor();
  await choose('Paris', 'Paris, France');
  const replacement = page.waitForEvent('dialog').then(async (dialog) => {
    const message = dialog.message();
    await dialog.dismiss();
    return message;
  });
  const [message] = await Promise.all([replacement, live.click()]);
  assert.match(message, /Replace your saved itinerary/);
  assert.deepEqual([searchCalls.length, detailCalls], callsBeforeRegeneration);
  assert.deepEqual(await saved(), beforeRegeneration);
  await page.getByRole('button', { name: 'Back to itinerary' }).click();
  assert.equal(
    searchCalls.filter((filter) => !filter.endsWith(',1800')).length,
    0,
  );
  await page
    .getByRole('button', { name: 'Explore places', exact: true })
    .click();
  await page.waitForFunction(() =>
    document
      .querySelector('#explore-places option[value=Nightlife]')
      ?.textContent.includes('(0)'),
  );
  assert.equal(
    searchCalls.filter((filter) => !filter.endsWith(',1800')).length,
    6,
  );
  const exploreButton = page.getByRole('button', {
    name: 'Explore places',
    exact: true,
  });
  await exploreButton.click();
  await exploreButton.click();
  assert.equal(
    searchCalls.filter((filter) => !filter.endsWith(',1800')).length,
    6,
  );
  const artToggle = explore.getByRole('button', { name: /^Art / });
  if ((await artToggle.getAttribute('aria-expanded')) === 'false')
    await artToggle.click();
  const gallery = explore.locator('li').filter({
    has: page.getByRole('button', { name: 'Saturday Gallery', exact: true }),
  });
  const add = gallery.getByRole('button', {
    name: 'Add Saturday Gallery to day',
  });
  const day = gallery.getByLabel('Itinerary day for Saturday Gallery');
  await day.selectOption('2');
  await add.click();
  await page
    .getByText(
      'The provider reports no opening window for this itinerary day.',
      { exact: false },
    )
    .first()
    .waitFor();
  await day.selectOption('1');
  await add.click();
  await explore.getByText('Saturday Gallery added to Day 1.').waitFor();
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem('active_trip')).days[0].stops.some(
      (stop) => stop.venue.name === 'Saturday Gallery',
    ),
  );
  await page.getByRole('button', { name: /^Day 1\b/ }).click();
  const timeline = page.locator('.timeline');
  const saturdayCard = timeline
    .locator('.stop-card')
    .filter({ hasText: 'Saturday Gallery' });
  const beforeMove = (await saved()).days[0].stops.findIndex(
    (stop) => stop.venue.name === 'Saturday Gallery',
  );
  await saturdayCard.getByRole('button', { name: 'Move stop up' }).click();
  await page.waitForFunction(
    (index) =>
      JSON.parse(localStorage.getItem('active_trip')).days[0].stops.findIndex(
        (stop) => stop.venue.name === 'Saturday Gallery',
      ) < index,
    beforeMove,
  );
  await saturdayCard.getByRole('button', { name: /Swap venue/ }).click();
  const swap = page.locator('.swap-modal');
  await swap
    .locator('summary')
    .filter({ hasText: 'Find places nearby' })
    .click();
  await swap.getByLabel('Focus category').selectOption('Art');
  await swap.getByRole('button', { name: 'Search nearby' }).click();
  const weekendOption = swap.locator('li').filter({
    has: page.getByRole('heading', { name: 'Weekend Gallery', exact: true }),
  });
  await weekendOption.getByText('Visit information').click();
  await weekendOption
    .getByRole('button', { name: 'Swap in Weekend Gallery' })
    .click();
  await swap.waitFor({ state: 'hidden' });
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem('active_trip')).days[0].stops.some(
      (stop) =>
        stop.venue.name === 'Weekend Gallery' &&
        typeof stop.venue.reportedOpeningHours === 'string',
    ),
  );
  const weekendCard = timeline
    .locator('.stop-card')
    .filter({ hasText: 'Weekend Gallery' });
  await weekendCard.getByRole('button', { name: 'Remove stop' }).click();
  await page.waitForFunction(
    () =>
      !JSON.parse(localStorage.getItem('active_trip')).days[0].stops.some(
        (stop) => stop.venue.name === 'Weekend Gallery',
      ),
  );
  const beforeFailure = await saved();
  assert.deepEqual(
    beforeFailure.days.map(
      (day) => day.stops.filter((stop) => stop.isMealSlot).length,
    ),
    [2, 2],
  );

  await page.getByRole('button', { name: 'Plan another trip' }).click();
  await choose('Rome', 'Rome, Italy');
  let releaseRome;
  holdRome = new Promise((resolve) => {
    releaseRome = resolve;
  });
  const requestStarted = page.waitForRequest(
    (request) =>
      request.url().includes('1800') && request.url().includes('12.496'),
  );
  await live.click();
  await requestStarted;
  await page
    .getByRole('status')
    .filter({ hasText: 'Searching nearby venues' })
    .waitFor();
  await page.getByRole('button', { name: 'Relaxed', exact: true }).click();
  releaseRome();
  await live.waitFor();
  assert.deepEqual(await saved(), beforeFailure);
  await live.click();
  await page
    .getByRole('alert')
    .filter({ hasText: /Geoapify’s request limit was reached/ })
    .waitFor();
  assert.deepEqual(await saved(), beforeFailure);
  await page.getByRole('button', { name: 'Back to itinerary' }).click();
  await page.getByText('YOUR ITINERARY · PARIS, FRANCE').waitFor();
  await page.getByRole('button', { name: 'Plan another trip' }).click();
  await page.getByRole('button', { name: 'Clear dates' }).click();
  await page.getByRole('button', { name: '1 day', exact: true }).click();
  assert.deepEqual(await saved(), beforeFailure);
  for (const name of ['History', 'Food', 'Art'])
    await page.getByRole('button', { name, exact: true }).click();
  await page.getByText('Other ways to plan', { exact: true }).click();
  const curated = page.getByRole('button', {
    name: 'Generate NYC from the offline catalog',
  });
  page.once('dialog', (dialog) => dialog.dismiss());
  await curated.click();
  assert.deepEqual(await saved(), beforeFailure);
  await page.evaluate(() => {
    const indexedDb = window.indexedDB;
    const setItem = Storage.prototype.setItem;
    Object.defineProperty(window, 'indexedDB', {
      configurable: true,
      value: null,
    });
    Storage.prototype.setItem = () => {
      throw new Error('fixture storage failure');
    };
    window.restoreStorage = () => {
      Storage.prototype.setItem = setItem;
      Object.defineProperty(window, 'indexedDB', {
        configurable: true,
        value: indexedDb,
      });
    };
  });
  page.once('dialog', (dialog) => dialog.accept());
  await curated.click();
  await page
    .getByText('Pear could not save the new itinerary. Try again.')
    .waitFor();
  assert.deepEqual(await saved(), beforeFailure);
  await page.evaluate(() => window.restoreStorage());
  page.once('dialog', (dialog) => dialog.accept());
  await curated.click();
  await page.getByText('YOUR ITINERARY · NEW YORK CITY').waitFor();
  const undated = await saved();
  assert.equal(undated.city, 'New York City');
  assert.equal(undated.durationDays, 1);
  assert.equal(undated.startDate, undefined);
  console.log(
    'PASS worldwide dated generation, repeat disclosure, offline hours and travel, Add/Swap/Move/Remove, cancellation and quota rollback',
  );
} finally {
  await browser.close();
}
