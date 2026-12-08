import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

const review =
  process.env.PEAR_REVIEW_DIR ?? join(tmpdir(), 'pear-ui-redesign-review');
const scratch = await mkdtemp(join(tmpdir(), 'pear-browser-'));
await mkdir(review, { recursive: true });
const widths = [360, 390, 768, 900, 1024, 1280, 1440];
const mobile = 390;
const desktop = 1440;
const fixedTime = new Date('2026-03-27T12:00:00Z');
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
const taveuni = {
  ...paris,
  place_id: 'taveuni',
  formatted: 'Taveuni, Fiji',
  lat: -16.82,
  lon: 179.985,
  city: 'Taveuni',
  country_code: 'fj',
  timezone: { name: 'Pacific/Fiji' },
};
const tile =
  '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>';
const tilePath = /^\/v1\/tile\/osm-carto\/(\d+)\/(\d+)\/(\d+)\.png$/;

async function serve(name, configured) {
  process.env.VITE_GEOAPIFY_API_KEY = configured ? 'pear-test-key' : '';
  process.env.VITE_SUPABASE_URL = configured
    ? 'https://pear-test.supabase.co'
    : '';
  process.env.VITE_SUPABASE_ANON_KEY = configured ? 'pear-test-key' : '';
  const outDir = join(scratch, name);
  await build({ build: { outDir, emptyOutDir: true }, logLevel: 'warn' });
  return preview({
    build: { outDir },
    preview: { host: '127.0.0.1', port: 0, strictPort: false },
    logLevel: 'warn',
  });
}

const browser = await chromium.launch({
  headless: true,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
});

function apiPayload(url) {
  if (url.pathname.endsWith('/autocomplete')) {
    return {
      results: [
        { Rome: rome, Taveuni: taveuni }[url.searchParams.get('text')] ?? paris,
      ],
    };
  }
  if (url.pathname.endsWith('/place-details')) {
    return {
      type: 'FeatureCollection',
      features: [
        {
          properties: {
            feature_type: 'details',
            datasource: { raw: { opening_hours: 'Mo-Su 09:00-22:00' } },
          },
        },
      ],
    };
  }
  assert.equal(url.pathname, '/v2/places');
  const filter = url.searchParams.get('filter');
  const generation = filter.endsWith(',1800');
  const categories = url.searchParams.get('categories');
  const food = categories.startsWith('catering.restaurant');
  const art = categories.includes('entertainment.culture.gallery');
  const names = food
    ? [
        'Bistro Sureau',
        'Café des Rives',
        'Maison des Dunes',
        'Petit Jardin',
        'La Table du Matin',
      ]
    : art
      ? [
          'Galerie du Canal',
          'Atelier de la Seine',
          'Maison des Arts',
          'Passage des Estampes',
          'Galerie du Marais',
        ]
      : [];
  if (art && !generation) names.push('Studio du Pont');
  return {
    type: 'FeatureCollection',
    features: names.map((name, index) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [
          paris.lon + (food ? -0.004 : 0.001) + index * 0.0013,
          paris.lat + index * 0.0008,
        ],
      },
      properties: {
        place_id: name,
        name,
        formatted: `${index + 1} rue du Canal, Paris, France`,
        city: 'Paris',
        country_code: 'fr',
        categories: [
          food ? 'catering.restaurant' : 'entertainment.culture.gallery',
        ],
      },
    })),
  };
}

const mockUser = {
  id: '10000000-0000-4000-8000-000000000001',
  email: 'traveler@example.test',
  app_metadata: {},
  user_metadata: {},
  aud: 'authenticated',
  created_at: '2026-03-27T12:00:00Z',
};
const mockShareId = '10000000-0000-4000-8000-000000000002';

function mockAccountRoutes() {
  let saved;
  let shared;
  const encoded = (value) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const authResponse = {
    access_token: `${encoded({ alg: 'HS256' })}.${encoded({ sub: mockUser.id, exp: Math.floor(fixedTime.getTime() / 1000) + 3600 })}.test`,
    token_type: 'bearer',
    refresh_token: 'pear-mock-refresh',
    expires_in: 3600,
    user: mockUser,
  };
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  };

  return (url, route) => {
    const method = route.request().method();
    const json = (body) => route.fulfill({ json: body, headers });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.pathname === '/auth/v1/token') return json(authResponse);
    if (url.pathname === '/auth/v1/user') return json(mockUser);
    if (url.pathname.endsWith('/pear_saved_itineraries')) {
      if (method === 'POST') {
        saved = route.request().postDataJSON();
        return route.fulfill({ status: 201, headers });
      }
      return json(saved ? [saved] : []);
    }
    if (url.pathname.endsWith('/pear_create_shared_trip')) {
      shared = {
        id: mockShareId,
        trip: route.request().postDataJSON().p_trip,
        revision: 1,
        host_id: mockUser.id,
        host_active: true,
      };
      return json(shared);
    }
    if (url.pathname.endsWith('/pear_shared_trips'))
      return json(shared ? [shared] : []);
    if (
      url.pathname.endsWith('/pear_join_shared_trip') ||
      url.pathname.endsWith('/pear_leave_shared_trip')
    )
      return json(shared);
    return route.abort();
  };
}

async function newSession(
  base,
  width,
  { pwa = false, failTiles = false, seed } = {},
) {
  const context = await browser.newContext({
    viewport: { width, height: width === desktop ? 980 : 900 },
    serviceWorkers: pwa ? 'allow' : 'block',
    reducedMotion: 'reduce',
    timezoneId: 'America/New_York',
  });
  const requests = [];
  const tileRequests = [];
  const accountRoute = mockAccountRoutes();
  await context.routeWebSocket('wss://pear-test.supabase.co/**', (socket) => {
    socket.onMessage((message) => {
      const event = JSON.parse(message);
      if (event.ref)
        socket.send(
          JSON.stringify({
            ...event,
            event: 'phx_reply',
            payload: { status: 'ok', response: {} },
          }),
        );
    });
  });
  if (seed) {
    await context.addInitScript((trip) => {
      if (!localStorage.getItem('active_trip'))
        localStorage.setItem('active_trip', JSON.stringify(trip));
    }, seed);
  }
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === base) {
      if (url.pathname === '/missing-review-image.png')
        return route.fulfill({ status: 404 });
      return route.continue();
    }
    if (url.hostname === 'maps.geoapify.com') {
      tileRequests.push(url.pathname);
      return failTiles
        ? route.abort()
        : route.fulfill({ contentType: 'image/svg+xml', body: tile });
    }
    if (url.hostname === 'pear-test.supabase.co')
      return accountRoute(url, route);
    if (url.hostname === 'api.geoapify.com') {
      requests.push(url.pathname);
      return route.fulfill({ json: apiPayload(url) });
    }
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.clock.setFixedTime(fixedTime);
  await page.goto(base);
  return { context, page, errors, requests, tileRequests };
}

const readTrip = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('active_trip')));
const dayTab = (page, number) =>
  page.getByRole('button', { name: new RegExp(`^Day ${number}\\b`) });
const markers = (page) => page.locator('.itinerary-pin');
const destinationMap = (page) =>
  page.getByRole('region', { name: 'Destination map' });
const shot = (page, name, fullPage = true) =>
  page.screenshot({
    path: join(review, `${name}.png`),
    fullPage,
    animations: 'disabled',
  });
const openMap = async (page, width) => {
  if (width < 900)
    await page.getByRole('button', { name: 'Map', exact: true }).click();
  await page.getByRole('region', { name: /Itinerary map/ }).waitFor();
};
async function assertNoOverflow(page) {
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  );
}
async function chooseDestination(page, query, label) {
  await page.getByRole('combobox', { name: 'Destination' }).fill(query);
  await page.getByRole('option', { name: label }).click();
  await destinationMap(page).locator('.destination-marker').waitFor();
  assert.equal(
    await destinationMap(page)
      .locator('.destination-marker')
      .getAttribute('title'),
    label,
  );
  const mapBounds = await destinationMap(page).boundingBox();
  const markerBounds = await destinationMap(page)
    .locator('.destination-marker')
    .boundingBox();
  assert.ok(
    Math.abs(
      mapBounds.x +
        mapBounds.width / 2 -
        (markerBounds.x + markerBounds.width / 2),
    ) < 25,
  );
}

async function exerciseBounds(page, map) {
  await map.scrollIntoViewIfNeeded();
  const zoomOut = map.getByRole('button', { name: 'Zoom out' });
  for (
    let i = 0;
    i < 25 && (await zoomOut.getAttribute('aria-disabled')) !== 'true';
    i++
  ) {
    await zoomOut.click();
  }
  assert.equal(await zoomOut.getAttribute('aria-disabled'), 'true');
  const box = await map.boundingBox();
  assert.ok(box);
  const pane = map.locator('.leaflet-map-pane');
  const offsetX = () =>
    pane.evaluate(
      (node) => new DOMMatrixReadOnly(getComputedStyle(node).transform).m41,
    );
  for (const direction of [-1, 1]) {
    const before = await offsetX();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    for (let repeat = 0; repeat < 3; repeat++) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + direction * box.width * 0.43, y, { steps: 8 });
      await page.mouse.up();
    }
    assert.ok(
      Math.abs((await offsetX()) - before) < 35,
      'The minimum-zoom map keeps a single world in view.',
    );
  }
  await map.locator('..').getByRole('button', { name: 'Recenter map' }).click();
}

function verifyTileRequests(paths) {
  const coords = [...new Set(paths)].map((path) => {
    const match = path.match(tilePath);
    assert.ok(match, `Unexpected tile URL: ${path}`);
    const [z, x, y] = match.slice(1).map(Number);
    assert.ok(
      z <= 19 && x < 2 ** z && y < 2 ** z,
      `Tile outside the provider grid: ${path}`,
    );
    return { z, x, y };
  });
  assert.ok(
    coords.length > 1,
    'The browser requested distinct tile coordinates.',
  );
  return coords;
}

let configured;
let unconfigured;
try {
  unconfigured = await serve('unconfigured', false);
  const offlineBase = unconfigured.resolvedUrls.local[0]
    .replace('localhost', '127.0.0.1')
    .replace(/\/$/, '');
  const { context, page, errors, requests } = await newSession(
    offlineBase,
    desktop,
    { pwa: true, failTiles: true },
  );
  try {
    await destinationMap(page)
      .locator('.leaflet-land-pane path')
      .first()
      .waitFor();
    await page
      .getByText(
        'Live search is unavailable because the provider is not configured.',
      )
      .waitFor();
    await page.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
    );
    const manifest = await context.request
      .get(`${offlineBase}/manifest.webmanifest`)
      .then((result) => result.json());
    assert.ok(
      manifest.icons.some(
        (icon) =>
          icon.src === '/pear-install.png' && icon.purpose.includes('maskable'),
      ),
    );
    await context.setOffline(true);
    await page.reload();
    await page.getByText('You are offline.', { exact: false }).waitFor();
    await destinationMap(page)
      .locator('.leaflet-land-pane path')
      .first()
      .waitFor();
    await page.getByRole('button', { name: '2 days', exact: true }).click();
    await page.getByRole('button', { name: 'Relaxed', exact: true }).click();
    await page.getByRole('button', { name: 'History', exact: true }).click();
    await page.getByRole('button', { name: 'Food', exact: true }).click();
    await page.getByText('Other ways to plan').click();
    await page
      .getByRole('button', { name: 'Generate NYC from the offline catalog' })
      .click();
    await page
      .getByRole('heading', { name: 'New York City', exact: true })
      .waitFor()
      .catch(async (error) => {
        const messages = await page.getByRole('alert').allTextContents();
        throw new Error(
          `Offline NYC generation: ${messages.join(' ')} ${errors.join(' ')}`,
          { cause: error },
        );
      });
    await markers(page).first().waitFor();
    const first = markers(page).first();
    await first.click();
    await page
      .getByRole('article', {
        name: await first.getAttribute('aria-label'),
        exact: true,
      })
      .waitFor();
    await dayTab(page, 2).click();
    const leg = page.getByRole('group', { name: /Travel from/ }).first();
    await leg.getByRole('button', { name: /Edit travel time/ }).click();
    await leg.getByLabel('Travel time in minutes').fill('8');
    await leg.getByRole('button', { name: 'Apply', exact: true }).click();
    await leg.getByRole('button', { name: /8 min entered/ }).waitFor();
    await page.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem('active_trip')).days[1].stops[1]
          .travelFromPrevious.durationMinutes === 8,
    );
    await page.getByText('Saved locally', { exact: true }).waitFor();
    await page.reload();
    await dayTab(page, 2).click();
    await leg.getByRole('button', { name: /8 min entered/ }).waitFor();
    await markers(page).first().waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    console.log(
      'PASS production PWA install assets, no-key world map, offline generation, map markers, transit editing, and offline restoration',
    );
  } finally {
    await context.close();
  }

  if (!process.env.PEAR_BROWSER_OFFLINE_ONLY)
    configured = await serve('configured', true);
  const onlineBase = configured?.resolvedUrls.local[0]
    .replace('localhost', '127.0.0.1')
    .replace(/\/$/, '');
  let parisTrip;
  const selectedWidth = Number(process.env.PEAR_BROWSER_WIDTH);
  const selectedWidths = process.env.PEAR_BROWSER_OFFLINE_ONLY
    ? []
    : selectedWidth
      ? [selectedWidth]
      : widths;
  for (const width of selectedWidths) {
    const seed =
      width !== mobile && width !== desktop
        ? structuredClone(parisTrip)
        : undefined;
    if (width === 768 && seed) {
      const [first, second] = seed.days[0].stops;
      first.venue.imageUrl = '/missing-review-image.png';
      second.venue.lat = first.venue.lat;
      second.venue.lng = first.venue.lng;
    }
    const { context, page, requests, errors, tileRequests } = await newSession(
      onlineBase,
      width,
      { seed, failTiles: width === 768 },
    );
    try {
      const workspace = page.locator('.setup-layout');
      if (width === desktop || width === mobile || !parisTrip) {
        await page.getByRole('heading', { name: 'Where to next?' }).waitFor();
        await destinationMap(page)
          .locator('.leaflet-land-pane path')
          .first()
          .waitFor();
        assert.equal(
          await workspace.locator('[aria-pressed="true"]').count(),
          0,
        );
        assert.equal(
          await page
            .getByRole('combobox', { name: 'Destination' })
            .inputValue(),
          '',
        );
        assert.equal(
          await page
            .getByRole('button', { name: 'Generate my itinerary' })
            .isEnabled(),
          false,
        );
        await assertNoOverflow(page);
        if (width === desktop) {
          await page
            .locator('header.topbar')
            .screenshot({ path: join(review, '00-header-logo.png') });
          await shot(page, '01-world-desktop');
          await chooseDestination(page, 'Taveuni', 'Taveuni, Fiji');
          await destinationMap(page)
            .locator('.leaflet-tile-loaded')
            .first()
            .waitFor();
          const coords = verifyTileRequests(tileRequests);
          assert.ok(coords.some(({ z, x }) => z === 12 && x === 0));
          assert.ok(coords.some(({ z, x }) => z === 12 && x === 2 ** z - 1));
          const resizedMap = destinationMap(page);
          await page.setViewportSize({ width: mobile, height: 860 });
          await exerciseBounds(page, resizedMap);
          assert.ok(
            await resizedMap.locator('.destination-marker').isVisible(),
          );
          await page.setViewportSize({ width: desktop, height: 980 });
        }
        if (width === mobile || width === desktop) {
          if (width === mobile)
            await page.locator('.destination-map').screenshot({
              path: join(review, '05-world-mobile.png'),
            });
          const before = requests.length;
          await exerciseBounds(page, destinationMap(page));
          assert.equal(requests.length, before);
        }
        await chooseDestination(page, 'Rome', 'Rome, Italy');
        await page.getByRole('combobox', { name: 'Destination' }).fill('Paris');
        await destinationMap(page)
          .locator('.destination-marker')
          .waitFor({ state: 'detached' });
        await page.getByRole('option', { name: 'Paris, France' }).click();
        await destinationMap(page)
          .locator('.destination-marker[title="Paris, France"]')
          .waitFor();
        assert.equal(
          requests.some((path) => /places|details|routing/.test(path)),
          false,
        );
        if (width === desktop) {
          await page.getByRole('button', { name: 'Trip dates' }).click();
          await page
            .getByRole('button', { name: 'Saturday, March 28, 2026' })
            .click();
          await page
            .getByRole('button', { name: 'Sunday, March 29, 2026' })
            .click();
          await page.getByText(/03\/28\/2026.*03\/29\/2026.*2 days/).waitFor();
          assert.equal(
            await page
              .getByRole('button', { name: '2 days', exact: true })
              .count(),
            0,
          );
        } else {
          await page
            .getByRole('button', { name: '2 days', exact: true })
            .click();
        }
        await page
          .getByRole('button', { name: 'Relaxed', exact: true })
          .click();
        await page.getByRole('button', { name: 'Art', exact: true }).click();
        const generate = page.getByRole('button', {
          name: 'Generate my itinerary',
        });
        assert.equal(await generate.isEnabled(), true);
        await page.getByRole('combobox', { name: 'Destination' }).fill('Par');
        assert.equal(await generate.isEnabled(), false);
        await chooseDestination(page, 'Paris', 'Paris, France');
        await destinationMap(page)
          .locator('.leaflet-tile-loaded')
          .first()
          .waitFor();
        if (width === desktop) {
          await shot(page, '02-destination-desktop');
          const before = requests.length;
          const map = destinationMap(page);
          await map.getByRole('button', { name: 'Zoom out' }).click();
          await map
            .locator('..')
            .getByRole('button', { name: 'Recenter map' })
            .click();
          const [area, pin] = await Promise.all([
            map.boundingBox(),
            map.locator('.destination-marker').boundingBox(),
          ]);
          assert.ok(
            Math.abs(area.x + area.width / 2 - pin.x - pin.width / 2) < 25,
          );
          assert.equal(requests.length, before);
        }
        await generate.click();
        await page
          .getByRole('heading', { name: 'Paris, France', exact: true })
          .waitFor();
        parisTrip = await readTrip(page);
        assert.equal(parisTrip.durationDays, 2);
        if (width === desktop) assert.equal(parisTrip.startDate, '2026-03-28');
        assert.ok(
          parisTrip.days.every(
            (day) => day.stops.filter((stop) => stop.isMealSlot).length === 2,
          ),
        );
      }

      await page
        .getByRole('heading', { name: 'Paris, France', exact: true })
        .waitFor();
      await assertNoOverflow(page);
      if (width === desktop) {
        await markers(page).first().waitFor();
        await page
          .locator('.itinerary-map .leaflet-tile-loaded')
          .first()
          .waitFor();
        await shot(page, '03-itinerary-desktop');
      }
      if (width === mobile) await shot(page, '06-itinerary-mobile');
      if (width === 768) {
        await page
          .locator('.stop-card')
          .first()
          .locator('.venue-media svg')
          .waitFor();
        assert.equal(
          await page
            .locator('.stop-card')
            .first()
            .locator('.venue-media img')
            .count(),
          0,
        );
      }

      await openMap(page, width);
      await markers(page).first().waitFor();
      if (width === 900) await shot(page, 'review-itinerary-900', false);
      if (width === 768)
        await page
          .getByText(
            'Street tiles are unavailable. Your stops are still marked.',
          )
          .waitFor();
      assert.equal(
        await markers(page).count(),
        (await readTrip(page)).days[0].stops.length - (width === 768 ? 1 : 0),
      );
      await page
        .locator('.approximate-connections')
        .waitFor({ state: 'attached' });
      const marker = markers(page).first();
      const firstVenue = (await readTrip(page)).days[0].stops[0].venue.name;
      const card = page.getByRole('article', {
        name: `Stop 1: ${firstVenue}`,
        exact: true,
      });
      await marker.click();
      if (width === 768)
        await page
          .getByRole('button', { name: `1. ${firstVenue}`, exact: true })
          .click();
      assert.equal(await card.getAttribute('data-selected'), 'true');
      await card.getByRole('button', { name: firstVenue, exact: true }).click();
      await openMap(page, width);
      assert.equal(
        await marker.evaluate((pin) =>
          pin.classList.contains('selected-marker'),
        ),
        true,
      );
      const beforePan = requests.length;
      const map = page.getByRole('region', { name: /Itinerary map/ });
      await map.getByRole('button', { name: 'Zoom out' }).click();
      assert.equal(requests.length, beforePan);

      await dayTab(page, 2).click();
      await page
        .getByRole('region', { name: 'Itinerary map for day 2' })
        .waitFor();
      assert.equal(await dayTab(page, 2).getAttribute('aria-pressed'), 'true');
      assert.equal(
        await markers(page).count(),
        (await readTrip(page)).days[1].stops.length,
      );

      if (width === desktop) {
        const before = requests.length;
        await exerciseBounds(
          page,
          page.getByRole('region', { name: 'Itinerary map for day 2' }),
        );
        assert.equal(requests.length, before);
        assert.ok(
          (await page.locator('.itinerary-pin.meal-marker').count()) > 0,
        );
        const meal = (await readTrip(page)).days[1].stops.find(
          (stop) => stop.isMealSlot,
        );
        const mealCard = page.locator(`[data-stop-id="${meal.id}"]`);
        const menu = mealCard.getByLabel(`Actions for ${meal.venue.name}`);
        await menu.press('Enter');
        assert.equal(
          await mealCard
            .getByRole('button', { name: 'Remove stop' })
            .isEnabled(),
          false,
        );
        assert.equal(
          await mealCard
            .getByRole('button', { name: 'Move stop up' })
            .isEnabled(),
          false,
        );
        await mealCard
          .getByRole('button', { name: 'Swap venue with alternative' })
          .click();
        const swap = page.getByRole('dialog', {
          name: `Swap ${meal.venue.name}`,
        });
        await swap.getByLabel('Focus category').waitFor();
        assert.equal(
          await swap.getByLabel('Focus category').locator('option').count(),
          1,
        );
        const tripBeforeSwap = await readTrip(page);
        const usedNames = new Set(
          tripBeforeSwap.days.flatMap((day) =>
            day.stops.map((stop) => stop.venue.name),
          ),
        );
        const replacement = [
          'Bistro Sureau',
          'Café des Rives',
          'Maison des Dunes',
          'Petit Jardin',
          'La Table du Matin',
        ].find((name) => !usedNames.has(name));
        assert.ok(replacement);
        await swap.getByRole('button', { name: 'Search nearby' }).click();
        await swap
          .getByRole('button', { name: `Swap in ${replacement}` })
          .click();
        await swap.waitFor({ state: 'hidden' });
        const mealNumber =
          tripBeforeSwap.days[1].stops.findIndex(({ id }) => id === meal.id) +
          1;
        await page
          .getByRole('button', {
            name: `Stop ${mealNumber}: ${replacement}`,
            exact: true,
          })
          .waitFor();

        await page.getByRole('button', { name: 'Add a stop' }).click();
        const add = page.getByRole('dialog', { name: /Find places.*Day 2/ });
        await add.getByLabel('Focus category').selectOption('Art');
        await add
          .locator('.discovery-categories')
          .getByRole('button', { name: 'Studio du Pont', exact: true })
          .waitFor();
        await add
          .getByRole('application', { name: 'Map of nearby places' })
          .locator('.leaflet-tile-loaded')
          .first()
          .waitFor();
        await shot(page, '04-discovery-desktop', false);
        const discoveryMap = add.getByRole('application', {
          name: 'Map of nearby places',
        });
        await page.waitForFunction(() => {
          const options = [
            ...document.querySelectorAll(
              'dialog[open] select[aria-label="Focus category"] option',
            ),
          ];
          return (
            options.length === 6 &&
            options.every(({ textContent }) => /\(\d+\)$/.test(textContent))
          );
        });
        const beforeDiscoveryPan = requests.length;
        await exerciseBounds(page, discoveryMap);
        assert.deepEqual(
          requests.slice(beforeDiscoveryPan),
          [],
          'Map navigation should keep the current search results.',
        );
        await add.getByLabel('Focus category').waitFor({ state: 'visible' });
        const beforeEdit = (await readTrip(page)).days[1].stops.length;
        await add
          .getByRole('button', { name: 'Add Studio du Pont to day' })
          .click();
        await add.getByText('Studio du Pont added to Day 2.').waitFor();
        await add.getByRole('button', { name: 'Close', exact: true }).click();
        assert.equal(await markers(page).count(), beforeEdit + 1);
        const inserted = page.getByRole('article', { name: /Studio du Pont/ });
        const position = Number(
          (await inserted.getAttribute('aria-label')).match(/Stop (\d+)/)[1],
        );
        await inserted.getByLabel('Actions for Studio du Pont').click();
        const moveUp = inserted.getByRole('button', { name: 'Move stop up' });
        if (await moveUp.isEnabled()) await moveUp.click();
        else
          await inserted
            .getByRole('button', { name: 'Move stop down' })
            .click();
        await page.waitForFunction(
          ({ position }) => {
            const match = [...document.querySelectorAll('.itinerary-pin')].find(
              (pin) =>
                pin.getAttribute('aria-label')?.endsWith(': Studio du Pont'),
            );
            return (
              match &&
              !match.getAttribute('aria-label').startsWith(`Stop ${position}:`)
            );
          },
          { position },
        );
        await inserted.getByLabel('Actions for Studio du Pont').click();
        await inserted.getByRole('button', { name: 'Remove stop' }).click();
        await inserted.waitFor({ state: 'detached' });
        assert.equal(await markers(page).count(), beforeEdit);
        assert.equal(
          await page
            .getByRole('button', { name: /Stop \d+: Studio du Pont/ })
            .count(),
          0,
        );
        await page.getByText('Saved locally', { exact: true }).waitFor();

        await page.getByRole('button', { name: 'Sign up / Sign in' }).click();
        await page.getByRole('textbox', { name: 'Email' }).fill(mockUser.email);
        await page.getByLabel('Password').fill('mock-browser-password');
        await page
          .getByRole('button', { name: 'Sign in', exact: true })
          .click();
        await page
          .getByRole('button', { name: 'My trips', exact: true })
          .waitFor();
        await page.getByRole('button', { name: 'Save', exact: true }).click();
        await page
          .getByText('Saved to your account', { exact: true })
          .waitFor();
        await page
          .getByRole('button', { name: 'My trips', exact: true })
          .click();
        await page.getByRole('button', { name: 'Open', exact: true }).click();
        await page
          .getByRole('heading', { name: 'Paris, France', exact: true })
          .waitFor();

        await page.getByRole('button', { name: 'Share', exact: true }).click();
        const share = page.getByRole('dialog', { name: 'Share trip' });
        await share.getByRole('button', { name: 'Create edit link' }).click();
        await share.getByRole('button', { name: 'Copy edit link' }).waitFor();
        assert.equal(new URL(page.url()).hash, `#trip=${mockShareId}`);
        await share.getByRole('button', { name: 'Close', exact: true }).click();
        await page.getByLabel('Trip actions').click();
        await page
          .getByRole('button', { name: 'Leave shared trip', exact: true })
          .click();
        await page
          .getByRole('dialog', { name: 'Leave shared trip?' })
          .getByRole('button', { name: 'Leave shared trip', exact: true })
          .click();
        await page.waitForFunction(() => location.hash === '');

        await page.getByRole('button', { name: 'Plan', exact: true }).click();
        assert.equal(
          await page
            .getByRole('combobox', { name: 'Destination' })
            .inputValue(),
          'Paris, France',
        );
        await page
          .getByRole('button', { name: 'Itinerary', exact: true })
          .click();
        await page.getByLabel('Trip actions').click();
        await page
          .getByRole('button', { name: 'New trip', exact: true })
          .click();
        assert.equal(
          await workspace.locator('[aria-pressed="true"]').count(),
          0,
        );
        assert.equal(
          await page
            .getByRole('combobox', { name: 'Destination' })
            .inputValue(),
          '',
        );
        assert.equal((await readTrip(page)).city, 'Paris, France');
      }

      if (seed) {
        const beforePlan = requests.length;
        await page.getByRole('button', { name: 'Plan', exact: true }).click();
        await destinationMap(page).locator('.destination-marker').waitFor();
        assert.equal(requests.length, beforePlan);
        await assertNoOverflow(page);
        if (width === 1024) {
          await destinationMap(page)
            .locator('.leaflet-tile-loaded')
            .first()
            .waitFor();
          await shot(page, 'review-setup-1024', false);
        }
      }
      assert.deepEqual(errors, []);
      console.log(`PASS Fresh Travel at ${width}px`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  await Promise.all(
    [configured?.httpServer, unconfigured?.httpServer]
      .filter(Boolean)
      .map((server) => new Promise((resolve) => server.close(resolve))),
  );
  await rm(scratch, { recursive: true, force: true });
}
