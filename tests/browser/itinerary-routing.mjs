import assert from 'node:assert/strict';
import { join } from 'node:path';

const profiles = { walk: 'walk', bike: 'bicycle', drive: 'drive' };

export function mockRouteGeometry(url) {
  assert.equal(url.searchParams.get('format'), 'geojson');
  const profile = url.searchParams.get('mode');
  assert.ok(Object.values(profiles).includes(profile));
  const [[fromLat, fromLng], [toLat, toLng]] = url.searchParams
    .get('waypoints')
    .split('|')
    .map((point) => point.split(',').map(Number));
  const bend = [
    (fromLng + toLng) / 2 + (profile === 'drive' ? 0.0006 : 0.0003),
    (fromLat + toLat) / 2 - (profile === 'bicycle' ? 0.0006 : 0.0003),
  ];
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { mode: profile },
        geometry: {
          type: 'MultiLineString',
          coordinates: [
            [[fromLng, fromLat], bend],
            [bend, [toLng, toLat]],
          ],
        },
      },
    ],
  };
}

export function routeRequestsForDay(trip, day) {
  const { stops } = trip.days.find(({ dayNumber }) => dayNumber === day);
  return stops.slice(1).flatMap(({ venue: to }, index) => {
    const { venue: from } = stops[index];
    if (from.lat === to.lat && from.lng === to.lng) return [];
    const choice =
      trip.transportation?.[JSON.stringify([day, from.id, to.id])] ??
      trip.transportation?.[JSON.stringify([from.id, to.id])];
    const profile = profiles[choice?.mode ?? 'walk'];
    return profile
      ? [`${profile}/${from.lat},${from.lng}|${to.lat},${to.lng}`]
      : [];
  });
}

export async function waitForRoutes(page, mapped, approximate) {
  await page.waitForFunction(
    ({ mapped, approximate }) => {
      const figure = document.querySelector('.itinerary-map');
      return (
        figure &&
        (mapped === undefined ||
          figure.querySelectorAll('path.mapped-route').length === mapped) &&
        (approximate === undefined ||
          figure.querySelectorAll('path.approximate-connections').length ===
            approximate) &&
        !figure
          .querySelector('figcaption [role="status"]')
          ?.textContent.includes('Loading routes.')
      );
    },
    { mapped, approximate },
  );
}

export async function assertRouteRequests(
  page,
  observed,
  previous,
  active,
  operation,
) {
  await waitForRoutes(page, active.length);
  const expected = [...new Set(active)]
    .filter((key) => !previous.includes(key))
    .sort();
  assert.deepEqual(observed.slice(previous.length).sort(), expected, operation);
  if (operation)
    console.log(`PASS ${operation}: ${expected.length} routing requests`);
}

async function screenshot(page, review, name, caption) {
  const figure = page.locator('.itinerary-map');
  await figure.getByRole('button', { name: 'Recenter map' }).click();
  await figure.getByRole('button', { name: 'Zoom in' }).click();
  await figure.evaluate((element, caption) => {
    const note = document.createElement('div');
    note.id = 'mocked-route-caption';
    note.textContent = `Mocked route geometry · ${caption}`;
    note.style.cssText =
      'position:absolute;z-index:1000;top:8px;left:58px;right:58px;padding:5px 9px;background:white;color:#243b23;border:1px solid #365737;border-radius:5px;font:600 12px system-ui;pointer-events:none';
    element.append(note);
  }, caption);
  await figure.screenshot({
    path: join(review, `d3b-mocked-${name}.png`),
    animations: 'disabled',
    style: '.planning-toast { visibility: hidden; }',
  });
  await page.locator('#mocked-route-caption').evaluate((note) => note.remove());
}

async function routeCacheRecords(page) {
  return page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('PearDB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction('discoveryCache', 'readonly');
        const request = transaction.objectStore('discoveryCache').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  });
}

async function seedCachePartitions(page) {
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('PearDB');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      await new Promise((resolve, reject) => {
        const transaction = db.transaction('discoveryCache', 'readwrite');
        const cache = transaction.objectStore('discoveryCache');
        const expiresAt = Date.now() + 3_600_000;
        for (const [prefix, limit] of [
          ['itinerary-route:fixture:', 128],
          ['venue-photo:fixture:', 256],
          ['places-fixture:', 256],
        ]) {
          for (let index = 0; index < limit; index++)
            cache.put({ key: prefix + index, expiresAt, payload: null });
        }
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  });
}

export async function exerciseItineraryRouting({
  base,
  trip,
  newSession,
  review,
  readTrip,
  dayTab,
  mapCamera,
  openMap,
}) {
  for (const [width, device] of [
    [1440, 'desktop'],
    [390, 'mobile'],
  ]) {
    let releaseWalk;
    const holdWalk = new Promise((resolve) => {
      releaseWalk = resolve;
    });
    let releaseDrive;
    const holdDrive = new Promise((resolve) => {
      releaseDrive = resolve;
    });
    const session = await newSession(base, width, {
      pwa: true,
      seed: trip,
      routingResponse: async (url) => {
        const profile = url.searchParams.get('mode');
        if (profile === 'walk') await holdWalk;
        if (profile === 'drive') await holdDrive;
      },
    });
    const { page, context, errors, routingRequests } = session;
    const firstDay = routeRequestsForDay(trip, 1);
    const firstDayStops = trip.days[0].stops;
    const group = (index) =>
      page.getByRole('group', {
        name: `Travel from ${firstDayStops[index].venue.name} to ${firstDayStops[index + 1].venue.name}`,
        exact: true,
      });
    async function openList() {
      if (device === 'mobile')
        await page.getByRole('button', { name: 'List', exact: true }).click();
    }
    async function setMode(index, current, next) {
      await openList();
      await group(index)
        .getByRole('button', { name: `Travel mode: ${current}` })
        .click();
      await group(index)
        .getByRole('button', { name: next, exact: true })
        .click();
      await group(index)
        .getByRole('button', { name: `Travel mode: ${next}` })
        .waitFor();
    }
    try {
      await page.waitForFunction(
        () => navigator.serviceWorker.controller !== null,
      );
      assert.deepEqual(routingRequests, []);
      if (device === 'desktop') await seedCachePartitions(page);
      await page.getByRole('button', { name: 'Resume trip' }).click();
      await openMap(page, width);
      await page
        .locator('.itinerary-map path.approximate-connections')
        .first()
        .waitFor();
      const map = page.getByRole('region', { name: 'Itinerary map for day 1' });
      await map.getByRole('button', { name: 'Zoom out' }).click();
      const zoomed = await mapCamera(map);
      assert.equal((await readTrip(page)).id, trip.id);
      releaseWalk();
      await assertRouteRequests(
        page,
        routingRequests,
        [],
        firstDay,
        `${device} cold day 1`,
      );
      assert.deepEqual(await mapCamera(map), zoomed);
      await map
        .locator('..')
        .getByRole('button', { name: 'Recenter map' })
        .click();
      await screenshot(
        page,
        review,
        `${device}-fully-resolved`,
        'Fully resolved',
      );

      let previous = [...routingRequests];
      await dayTab(page, 2).click();
      await assertRouteRequests(
        page,
        routingRequests,
        previous,
        routeRequestsForDay(trip, 2),
        `${device} cold day 2`,
      );
      previous = [...routingRequests];
      await dayTab(page, 1).click();
      await assertRouteRequests(
        page,
        routingRequests,
        previous,
        firstDay,
        `${device} warm day 1`,
      );

      await openList();
      await group(0)
        .getByRole('button', { name: /Edit travel time:/ })
        .click();
      await group(0)
        .getByRole('spinbutton', { name: 'Travel time in minutes' })
        .fill('1');
      await group(0).getByRole('button', { name: 'Apply' }).click();
      await group(0)
        .getByRole('button', { name: /1 min entered/ })
        .waitFor();
      await openMap(page, width);
      await assertRouteRequests(
        page,
        routingRequests,
        previous,
        firstDay,
        `${device} duration edit`,
      );

      const driveRequest = page.waitForRequest((request) => {
        const url = new URL(request.url());
        return (
          url.pathname === '/v1/routing' &&
          url.searchParams.get('mode') === 'drive'
        );
      });
      await setMode(0, 'Walk', 'Drive');
      await driveRequest;
      await setMode(0, 'Drive', 'Subway');
      releaseDrive();
      await openMap(page, width);
      await waitForRoutes(page, firstDay.length - 1, 1);
      assert.deepEqual(routingRequests.slice(previous.length), [
        firstDay[0].replace(/^walk/, 'drive'),
      ]);
      await screenshot(
        page,
        review,
        `${device}-mixed`,
        'Mapped routes and Subway fallback',
      );

      previous = [...routingRequests];
      await setMode(1, 'Walk', 'Bus');
      await openMap(page, width);
      await waitForRoutes(page, firstDay.length - 2, 2);
      assert.deepEqual(routingRequests, previous);
      await screenshot(
        page,
        review,
        `${device}-subway-and-bus`,
        'Dashed Subway and Bus connections',
      );
      await setMode(0, 'Subway', 'Bike');
      await openMap(page, width);
      await waitForRoutes(page, firstDay.length - 1, 1);
      assert.deepEqual(routingRequests.slice(previous.length), [
        firstDay[0].replace(/^walk/, 'bicycle'),
      ]);
      console.log(
        `PASS ${device} mode edits: 1 Drive, 0 Subway, 0 Bus, 1 Bike; late Drive response ignored`,
      );

      if (device === 'desktop') {
        const stored = await routeCacheRecords(page);
        assert.equal(
          stored.filter(({ key }) => key.startsWith('places-fixture:')).length,
          256,
        );
        assert.equal(
          stored.filter(({ key }) => key.startsWith('venue-photo:fixture:'))
            .length,
          256,
        );
        assert.equal(
          stored.filter(({ key }) => key.startsWith('itinerary-route:')).length,
          128,
        );
        console.log(
          'PASS route cache eviction preserves all 256 Places and 256 photo fixtures',
        );
        previous = [...routingRequests];
        await context.setOffline(true);
        await page.reload();
        await page.getByText('You are offline.', { exact: false }).waitFor();
        await page.getByRole('button', { name: 'Resume trip' }).click();
        await openMap(page, width);
        await waitForRoutes(page, firstDay.length - 1, 1);
        await page
          .locator('.itinerary-map .leaflet-control-attribution')
          .getByRole('link', { name: 'Geoapify' })
          .waitFor();
        await page
          .locator('.itinerary-map .leaflet-control-attribution')
          .getByRole('link', { name: 'OpenStreetMap contributors' })
          .waitFor();
        assert.deepEqual(routingRequests, previous);
        console.log(
          'PASS production offline route reload with attribution, dashed fallback, and zero dispatches',
        );
        await context.setOffline(false);
        await page
          .getByText('You are offline.', { exact: false })
          .waitFor({ state: 'hidden' });
      }
      previous = [...routingRequests];
      const removable = firstDayStops.find((stop) => !stop.isMealSlot);
      assert.ok(removable);
      const card = page.getByRole('article', {
        name: new RegExp(removable.venue.name),
      });
      await openList();
      await card.getByLabel(`Actions for ${removable.venue.name}`).click();
      await card.getByRole('button', { name: 'Remove stop' }).click();
      await card.waitFor({ state: 'detached' });
      await page.getByText('Saved locally', { exact: true }).waitFor();
      await openMap(page, width);
      await assertRouteRequests(
        page,
        routingRequests,
        previous,
        routeRequestsForDay(await readTrip(page), 1),
        `${device} removal`,
      );
      await screenshot(
        page,
        review,
        `${device}-after-edits`,
        'After removing an itinerary stop',
      );
      assert.deepEqual(errors, []);
    } finally {
      releaseWalk();
      releaseDrive();
      await context.close();
    }
  }

  const { context, page, errors, routingRequests } = await newSession(
    base,
    1440,
    {
      seed: trip,
      exhaustedRouting: true,
    },
  );
  try {
    await page.getByRole('button', { name: 'Resume trip' }).click();
    await openMap(page, 1440);
    await waitForRoutes(page, 0, routeRequestsForDay(trip, 1).length);
    await page
      .getByRole('button', { name: /Edit travel time:/ })
      .first()
      .click();
    await page
      .getByRole('spinbutton', { name: 'Travel time in minutes' })
      .fill('1');
    await page.getByRole('button', { name: 'Apply' }).click();
    await page.getByRole('button', { name: /1 min entered/ }).waitFor();
    await page.getByText('Saved locally', { exact: true }).waitFor();
    assert.deepEqual(routingRequests, []);
    assert.deepEqual(errors, []);
    console.log(
      'PASS exhausted tab budget keeps editing and local saving available with zero dispatches',
    );
  } finally {
    await context.close();
  }
}
