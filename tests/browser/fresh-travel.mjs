import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { build, preview } from 'vite';
import {
  assertRouteRequests,
  exerciseItineraryRouting,
  mockRouteGeometry,
  routeRequestsForDay,
  waitForRoutes,
} from './itinerary-routing.mjs';
import { exerciseVenuePhotography } from './venue-photography.mjs';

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
const landmark = {
  ...paris,
  place_id: 'tower',
  formatted: 'Eiffel Tower, Paris',
  lat: 48.8584,
  lon: 2.2945,
  result_type: 'amenity',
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
  await build({
    build: { outDir, emptyOutDir: true },
    logLevel: 'warn',
    // Expose Leaflet's public camera getters to the browser check build only.
    plugins: [
      {
        name: 'pear-browser-map-camera',
        transform(code, id) {
          if (!id.endsWith('/src/components/maps/useLeafletMap.ts')) return;
          return code.replace(
            'map.current = instance;',
            `
          map.current = instance;
          (globalThis.__pearTestMaps ??= new WeakMap()).set(instance.getContainer(), instance);
        `,
          );
        },
      },
    ],
  });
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

function apiPayload(url, pendingPhoto) {
  if (url.pathname.endsWith('/autocomplete')) {
    return {
      results: [
        { Rome: rome, Taveuni: taveuni, Eiffel: landmark }[
          url.searchParams.get('text')
        ] ?? paris,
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
        ...(pendingPhoto &&
          name === 'Maison des Arts' && {
            wiki_and_media: { wikidata: 'Q991001' },
          }),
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

function mockAccountRoutes(failFirstSave) {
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
    if (url.pathname === '/auth/v1/token') {
      if (route.request().postDataJSON()?.password === 'mock-rejected-password')
        return route.fulfill({
          status: 400,
          headers,
          json: { msg: 'Invalid login credentials' },
        });
      return json(authResponse);
    }
    if (url.pathname === '/auth/v1/user') return json(mockUser);
    if (url.pathname.endsWith('/pear_saved_itineraries')) {
      if (method === 'POST') {
        if (failFirstSave) {
          failFirstSave = false;
          return route.fulfill({
            status: 400,
            headers,
            json: { message: 'Mock write failed' },
          });
        }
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
  {
    pwa = false,
    failTiles = false,
    seed,
    photoRoute,
    pendingPhoto,
    routingResponse,
    exhaustedRouting = false,
    failFirstSave = false,
  } = {},
) {
  const context = await browser.newContext({
    viewport: { width, height: width === desktop ? 980 : 900 },
    serviceWorkers: pwa ? 'allow' : 'block',
    reducedMotion: 'reduce',
    timezoneId: 'America/New_York',
  });
  const requests = [];
  const routingRequests = [];
  const tileRequests = [];
  const accountRoute = mockAccountRoutes(failFirstSave);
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
  if (exhaustedRouting) {
    await context.addInitScript(() => {
      sessionStorage.setItem(
        'pear-itinerary-route-dispatches',
        JSON.stringify(Array(30).fill('previous-day')),
      );
    });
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
      if (url.pathname === '/v1/routing') {
        routingRequests.push(
          `${url.searchParams.get('mode')}/${url.searchParams.get('waypoints')}`,
        );
        if (routingResponse) await routingResponse(url);
        return route.fulfill({ json: mockRouteGeometry(url) });
      }
      requests.push(url.pathname);
      return route.fulfill({ json: apiPayload(url, pendingPhoto) });
    }
    if (photoRoute) return photoRoute(url, route);
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.clock.setFixedTime(fixedTime);
  await page.goto(base);
  return { context, page, errors, requests, routingRequests, tileRequests };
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
  const map = destinationMap(page);
  if ((await map.getByRole('button', { name: 'Open street map' }).count()) === 0)
    await map.getByRole('button', { name: 'Return to globe view' }).click();
  await page.getByRole('combobox', { name: 'Destination' }).fill(query);
  await page.getByRole('option', { name: label }).click();
  await map
    .locator('.leaflet-marker-icon.destination-marker')
    .waitFor();
  assert.equal(
    await map
      .locator('.leaflet-marker-icon.destination-marker')
      .getAttribute('title'),
    label,
  );
  await map.getByRole('button', { name: 'Open street map' }).click();
  await map.locator('.globe-canvas[aria-hidden="true"]').waitFor();
  const destination = [paris, rome, taveuni, landmark].find(
    ({ formatted }) => label === formatted,
  );
  assert.ok(destination);
  const zoom = destination === landmark ? 15 : 12;
  await assertCamera(destinationMap(page), {
    latitude: destination.lat,
    longitude: destination.lon,
    minZoom: zoom - 0.1,
    maxZoom: zoom + 0.1,
  });
  if (label === 'Paris, France') {
    const map = destinationMap(page);
    const pin = map.locator('.leaflet-marker-icon.destination-marker');
    await assertPearAnchor(pin, map, destination.lat, destination.lon);
    assert.equal(await pin.locator('.pear-marker-dot').count(), 1);
    await map.screenshot({
      path: join(review, `pear-destination-${page.viewportSize().width}.png`),
    });
  }
}

async function mapCamera(map) {
  return map.evaluate((element) => {
    const surface = element.matches('.map-surface')
      ? element
      : element.querySelector('.map-surface');
    const instance = surface && globalThis.__pearTestMaps?.get(surface);
    if (!instance) return null;
    const center = instance.getCenter();
    return {
      latitude: center.lat,
      longitude: center.lng,
      zoom: instance.getZoom(),
    };
  });
}

async function assertCamera(
  map,
  { latitude, longitude, minZoom, maxZoom = 19, tolerance = 0.007 },
) {
  let actual;
  for (let attempt = 0; attempt < 120; attempt++) {
    actual = await mapCamera(map);
    if (
      actual &&
      actual.zoom >= minZoom &&
      actual.zoom <= maxZoom &&
      Math.abs(actual.latitude - latitude) < tolerance &&
      Math.abs(actual.longitude - longitude) < tolerance
    )
      return actual;
    await map.page().waitForTimeout(25);
  }
  assert.fail(
    `Unexpected map camera ${JSON.stringify(actual)}. Expected zoom ${minZoom}–${maxZoom} near ${latitude}, ${longitude}.`,
  );
}

async function assertPearAnchor(marker, map, lat, lng) {
  const drift = await map.evaluate(
    async (element, { label, lat, lng }) => {
      const surface = element.matches('.map-surface')
        ? element
        : element.querySelector('.map-surface');
      const instance = globalThis.__pearTestMaps.get(surface);
      let offset;
      for (let frame = 0; frame < 60; frame++) {
        const pin = [...element.querySelectorAll('.pear-marker')].find(
          (candidate) => candidate.title === label,
        );
        const point = instance.latLngToContainerPoint([lat, lng]);
        const mapRect = element.getBoundingClientRect();
        const rect = pin.getBoundingClientRect();
        offset = [
          rect.x + rect.width / 2 - mapRect.x - point.x,
          rect.bottom - 1 - mapRect.y - point.y,
        ];
        if (offset.every((axis) => Math.abs(axis) <= 1)) return offset;
        await new Promise(requestAnimationFrame);
      }
      return offset;
    },
    { label: await marker.getAttribute('title'), lat, lng },
  );
  assert.ok(
    drift.every((offset) => Math.abs(offset) <= 1),
    `Marker drift: ${drift}`,
  );
}

async function exercisePearRefinements(base, trip) {
  const seed = structuredClone(trip);
  const venues = [
    {
      id: 'geoapify:live-katz',
      name: "Katz's Delicatessen",
      address: '205 East Houston Street, New York',
      lat: 40.7223,
      lng: -73.9874,
    },
    {
      id: 'geoapify:live-chelsea',
      name: 'Chelsea Market',
      address: '75 9th Avenue, New York',
      lat: 40.7424,
      lng: -74.0061,
    },
  ];
  const original = seed.days[0].stops[0];
  seed.days[0].stops = Array.from({ length: 11 }, (_, index) => {
    const venue = venues[index] ?? {
      id: `pear-fixture-venue-${index}`,
      name: `Map fixture venue ${index + 1}`,
      lat: 40.725 + Math.min(index, 9) * 0.0015,
      lng: -73.992 - Math.min(index, 9) * 0.0015,
    };
    return {
      ...original,
      id: `pear-fixture-stop-${index}`,
      venueId: venue.id,
      venue: { ...original.venue, ...venue },
      isMealSlot: index === 1,
    };
  });
  for (const width of [desktop, 360]) {
    const { context, page, errors, requests } = await newSession(base, width, {
      seed,
      pwa: true,
    });
    try {
      await page.waitForFunction(
        () => navigator.serviceWorker.controller !== null,
      );
      await context.setOffline(true);
      await page.reload();
      await page.getByRole('button', { name: 'Resume trip' }).click();
      for (const [index, author, license] of [
        [0, 'City Foodsters', 'CC BY 2.0'],
        [1, 'Beyond My Ken', 'CC BY-SA 4.0'],
      ]) {
        const { name } = venues[index];
        const card = page.getByRole('article', {
          name: `Stop ${index + 1}: ${name}`,
          exact: true,
        });
        await card.scrollIntoViewIfNeeded();
        await card.locator('img[data-loaded=true]').waitFor();
        await card
          .getByRole('button', { name: `Photo credits for ${name}` })
          .click();
        const credits = page.getByRole('region', {
          name: `Photo credits for ${name}`,
        });
        await credits.getByText(author, { exact: true }).waitFor();
        assert.match(
          await credits
            .getByRole('link', { name: 'Original photo' })
            .getAttribute('href'),
          /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/,
        );
        await credits
          .getByRole('link', { name: license, exact: true })
          .waitFor();
        if (width === desktop)
          await shot(page, `pear-photo-${index + 1}`, false);
        await page.keyboard.press('Escape');
      }
      await page
        .locator('[data-stop-id="pear-fixture-stop-2"] .venue-media svg')
        .waitFor({ state: 'attached' });
      await openMap(page, width);
      const map = page.getByRole('region', { name: 'Itinerary map for day 1' });
      const meal = map.locator('.meal-marker');
      await assertPearAnchor(meal, map, venues[1].lat, venues[1].lng);
      assert.equal(
        await meal.locator('.pear-marker-number').textContent(),
        '2',
      );
      assert.equal(
        await meal
          .locator('.pear-marker-number')
          .evaluate((number) => getComputedStyle(number).fill),
        'rgb(75, 55, 12)',
      );
      assert.equal(
        await meal
          .locator('svg path')
          .first()
          .evaluate((path) => getComputedStyle(path).fill),
        'rgb(235, 203, 121)',
      );
      await meal.press('Enter');
      await page
        .locator('[data-stop-id="pear-fixture-stop-1"][data-selected=true]')
        .waitFor();
      if (width < 900) await openMap(page, width);
      await map.locator('.meal-marker.selected-marker').waitFor();
      await assertPearAnchor(meal, map, venues[1].lat, venues[1].lng);
      if (width < 900)
        await map.getByRole('button', { name: 'Zoom out' }).click();
      await map.screenshot({
        path: join(review, `pear-itinerary-${width}.png`),
      });

      const group = map.getByRole('button', {
        name: 'Stops 10, 11 at this location',
      });
      assert.equal(
        await group.locator('.pear-marker-number').textContent(),
        '10',
      );
      assert.equal(
        await group.locator('.pear-marker-count').textContent(),
        '+1',
      );
      await group.press('Enter');
      await map
        .getByRole('button', { name: '11. Map fixture venue 11' })
        .click();
      await page
        .locator('[data-stop-id="pear-fixture-stop-10"][data-selected=true]')
        .waitFor();
      if (width < 900) await openMap(page, width);
      await map
        .locator(
          '.itinerary-pin.selected-marker[title="Stops 10, 11 at this location"]',
        )
        .waitFor();
      assert.deepEqual(errors, []);
      assert.deepEqual(requests, []);
    } finally {
      await context.close();
    }
  }
  console.log(
    'PASS pear marker positioning and keyboard selection, grouped stops, and offline live-venue photos at 360 and 1440 px',
  );
}

function centerOfDay(trip, day) {
  const venues = trip.days
    .find(({ dayNumber }) => dayNumber === day)
    .stops.map(({ venue }) => venue);
  const midpoint = (points) => (Math.min(...points) + Math.max(...points)) / 2;
  return {
    latitude: midpoint(venues.map(({ lat }) => lat)),
    longitude: midpoint(venues.map(({ lng }) => lng)),
    minZoom: 12,
    maxZoom: 15.1,
  };
}

async function assertBlankPlan(page) {
  const setup = page.locator('.setup-layout');
  await setup.getByRole('heading', { name: 'Where to next?' }).waitFor();
  assert.equal(
    await setup.getByRole('combobox', { name: 'Destination' }).inputValue(),
    '',
  );
  assert.equal(await setup.locator('[aria-pressed="true"]').count(), 0);
  assert.equal(
    await setup
      .getByRole('button', { name: 'Trip dates (optional)' })
      .innerText(),
    'Select dates',
  );
  assert.equal(
    await setup.locator('.leaflet-marker-icon.destination-marker').count(),
    0,
  );
  assert.equal(
    await setup
      .getByRole('button', { name: 'Generate my itinerary' })
      .isEnabled(),
    false,
  );
}

async function exerciseBounds(page, map) {
  const globe = map.locator('.globe-canvas');
  if (await globe.count()) {
    const openStreetMap = map.getByRole('button', {
      name: 'Open street map',
    });
    if (await openStreetMap.count()) await openStreetMap.click();
    await map.locator('.globe-canvas[aria-hidden="true"]').waitFor();
  }
  await map.scrollIntoViewIfNeeded();
  const zoomOut = map.locator('.leaflet-control-zoom-out');
  const atMinimumZoom = () =>
    zoomOut.evaluate(
      (button) =>
        button.getAttribute('aria-disabled') === 'true' ||
        button.classList.contains('leaflet-disabled'),
    );
  for (let i = 0; i < 25 && !(await atMinimumZoom()); i++) {
    await zoomOut.click();
    await page.waitForTimeout(280);
  }
  assert.equal(await atMinimumZoom(), true);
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
let nycPhotoTrip;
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
    nycPhotoTrip = await readTrip(page);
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
    await assertBlankPlan(page);
    await page.getByRole('button', { name: 'Resume trip' }).click();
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

  await exercisePearRefinements(offlineBase, nycPhotoTrip);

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
    let releasePhoto;
    let releaseRoute;
    const pendingPhoto =
      width === desktop
        ? new Promise((resolve) => {
            releasePhoto = resolve;
          })
        : undefined;
    const pendingRoute =
      width === desktop
        ? new Promise((resolve) => {
            releaseRoute = resolve;
          })
        : undefined;
    const { context, page, requests, routingRequests, errors, tileRequests } =
      await newSession(onlineBase, width, {
        seed,
        failTiles: width === 768,
        pendingPhoto,
        routingResponse: pendingRoute && (() => pendingRoute),
        photoRoute:
          pendingPhoto &&
          (async (url, route) => {
            if (url.hostname === 'www.wikidata.org') {
              if (route.request().method() === 'OPTIONS') {
                return route.fulfill({
                  status: 204,
                  headers: {
                    'access-control-allow-origin': '*',
                    'access-control-allow-headers': '*',
                  },
                });
              }
              await pendingPhoto;
            }
            return route.abort();
          }),
      });
    try {
      const workspace = page.locator('.setup-layout');
      if (seed) {
        await assertBlankPlan(page);
        assert.equal((await readTrip(page)).id, seed.id);
        assert.deepEqual(requests, []);
        await page.getByRole('button', { name: 'Resume trip' }).click();
      }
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
          assert.equal(
            await page.getByRole('button', { name: 'Resume trip' }).count(),
            0,
          );
          await shot(page, '01-fresh-home');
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
            await resizedMap
              .locator('.leaflet-marker-icon.destination-marker')
              .isVisible(),
          );
          await page.setViewportSize({ width: desktop, height: 980 });
          await chooseDestination(page, 'Eiffel', 'Eiffel Tower, Paris');
          await assertCamera(destinationMap(page), {
            latitude: landmark.lat,
            longitude: landmark.lon,
            minZoom: 14.9,
            maxZoom: 15.1,
          });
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
          .locator('.leaflet-marker-icon.destination-marker')
          .waitFor({ state: 'detached' });
        await page.getByRole('option', { name: 'Paris, France' }).click();
        await destinationMap(page)
          .locator(
            '.leaflet-marker-icon.destination-marker[title="Paris, France"]',
          )
          .waitFor();
        assert.equal(
          requests.some((path) => /places|details|routing/.test(path)),
          false,
        );
        if (width === desktop) {
          await page
            .getByRole('button', { name: 'Trip dates (optional)' })
            .click();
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
        const parisCamera = {
          latitude: paris.lat,
          longitude: paris.lon,
          minZoom: 11.9,
          maxZoom: 12.1,
        };
        await assertCamera(destinationMap(page), parisCamera);
        if (width === desktop) {
          await shot(page, '03-selected-destination');
          const focusedMap = destinationMap(page);
          await page.setViewportSize({ width: 1100, height: 850 });
          await assertCamera(focusedMap, parisCamera);
          await focusedMap.scrollIntoViewIfNeeded();
          const bounds = await focusedMap.boundingBox();
          const x = bounds.x + bounds.width / 2;
          const y = bounds.y + bounds.height / 2;
          await page.mouse.move(x + 50, y + 60);
          await page.mouse.down();
          await page.mouse.move(x + 165, y + 60, { steps: 8 });
          await page.mouse.up();
          await page.waitForTimeout(350);
          const panned = await mapCamera(focusedMap);
          assert.ok(
            Math.abs(panned.longitude - paris.lon) > 0.015,
            'Manual pan keeps a different center.',
          );
          await focusedMap
            .locator('..')
            .getByRole('button', { name: 'Recenter map' })
            .click();
          await assertCamera(focusedMap, parisCamera);
          await page.setViewportSize({ width: desktop, height: 980 });
          const before = requests.length;
          const map = destinationMap(page);
          await map.getByRole('button', { name: 'Zoom out' }).click();
          await map
            .locator('..')
            .getByRole('button', { name: 'Recenter map' })
            .click();
          const [area, pin] = await Promise.all([
            map.boundingBox(),
            map
              .locator('.leaflet-marker-icon.destination-marker')
              .boundingBox(),
          ]);
          assert.ok(
            Math.abs(area.x + area.width / 2 - pin.x - pin.width / 2) < 25,
          );
          assert.equal(requests.length, before);
        }
        const photoLookup =
          pendingPhoto &&
          page.waitForRequest(
            (request) =>
              request.url().startsWith('https://www.wikidata.org/') &&
              request.method() === 'GET',
          );
        const routingLookup =
          pendingRoute &&
          page.waitForRequest((request) =>
            request.url().startsWith('https://api.geoapify.com/v1/routing?'),
          );
        await generate.click();
        await page
          .getByRole('heading', { name: 'Paris, France', exact: true })
          .waitFor();
        parisTrip = await readTrip(page);
        if (routingLookup) {
          await routingLookup;
          await page.getByText('Saved locally', { exact: true }).waitFor();
          await page
            .locator('.itinerary-map path.approximate-connections')
            .first()
            .waitFor();
          assert.equal(
            await page.locator('.itinerary-map path.mapped-route').count(),
            0,
          );
          releaseRoute();
          console.log(
            'PASS generated and saved locally before mocked route geometry arrived',
          );
        }
        if (photoLookup) {
          await photoLookup;
          await page
            .getByRole('article', { name: /Maison des Arts/ })
            .locator('.venue-media svg')
            .waitFor();
          releasePhoto();
          console.log(
            'PASS itinerary generation and persistence while a venue photo lookup is pending',
          );
        }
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
      const firstDayRoutes = routeRequestsForDay(await readTrip(page), 1);
      await assertRouteRequests(page, routingRequests, [], firstDayRoutes);
      const routingBeforeInteraction = [...routingRequests];
      const marker = markers(page).first();
      const firstVenue = (await readTrip(page)).days[0].stops[0].venue.name;
      const card = page.getByRole('article', {
        name: `Stop 1: ${firstVenue}`,
        exact: true,
      });
      await marker.focus();
      await page.keyboard.press('Enter');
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
      assert.deepEqual(routingRequests, routingBeforeInteraction);

      await dayTab(page, 2).click();
      await page
        .getByRole('region', { name: 'Itinerary map for day 2' })
        .waitFor();
      assert.equal(await dayTab(page, 2).getAttribute('aria-pressed'), 'true');
      assert.equal(
        await markers(page).count(),
        (await readTrip(page)).days[1].stops.length,
      );
      await assertRouteRequests(
        page,
        routingRequests,
        routingBeforeInteraction,
        routeRequestsForDay(await readTrip(page), 2),
      );

      if (width === desktop) {
        const itineraryMap = page.getByRole('region', {
          name: 'Itinerary map for day 2',
        });
        await assertCamera(itineraryMap, centerOfDay(await readTrip(page), 2));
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
        await assertCamera(
          swap.getByRole('application', { name: 'Map of nearby places' }),
          {
            latitude: meal.venue.lat,
            longitude: meal.venue.lng,
            minZoom: 12.9,
            maxZoom: 13.1,
          },
        );
        const tripBeforeSwap = await readTrip(page);
        const routingBeforeSwap = [...routingRequests];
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
        await assertRouteRequests(
          page,
          routingRequests,
          routingBeforeSwap,
          routeRequestsForDay(await readTrip(page), 2),
          'Swap',
        );

        const constrainedMap = await page.addStyleTag({
          content: '.discovery-map .map-surface { height:36px !important; }',
        });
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
        await constrainedMap.evaluate((style) => style.remove());
        await assertCamera(discoveryMap, {
          latitude: paris.lat,
          longitude: paris.lon,
          minZoom: 13,
          maxZoom: 15.1,
        });
        await shot(page, '04-add-stop-focused', false);
        const beforeDiscoveryPan = requests.length;
        await exerciseBounds(page, discoveryMap);
        await assertCamera(discoveryMap, {
          latitude: paris.lat,
          longitude: paris.lon,
          minZoom: 13,
          maxZoom: 15.1,
        });
        assert.deepEqual(
          requests.slice(beforeDiscoveryPan),
          [],
          'Map navigation should keep the current search results.',
        );
        await add.getByLabel('Focus category').waitFor({ state: 'visible' });
        const beforeEdit = (await readTrip(page)).days[1].stops.length;
        const routingBeforeAdd = [...routingRequests];
        await add
          .getByRole('button', { name: 'Add Studio du Pont to day' })
          .click();
        await add.getByText('Studio du Pont added to Day 2.').waitFor();
        await add
          .getByRole('combobox', { name: 'Address, landmark, or neighborhood' })
          .fill('Eiffel');
        await add.getByRole('option', { name: 'Eiffel Tower, Paris' }).click();
        await assertCamera(discoveryMap, {
          latitude: landmark.lat,
          longitude: landmark.lon,
          minZoom: 13,
          maxZoom: 15.1,
        });
        await add.getByRole('button', { name: 'Close', exact: true }).click();
        assert.equal(await markers(page).count(), beforeEdit + 1);
        await assertRouteRequests(
          page,
          routingRequests,
          routingBeforeAdd,
          routeRequestsForDay(await readTrip(page), 2),
          'Add',
        );
        const inserted = page.getByRole('article', { name: /Studio du Pont/ });
        const position = Number(
          (await inserted.getAttribute('aria-label')).match(/Stop (\d+)/)[1],
        );
        await inserted.getByLabel('Actions for Studio du Pont').click();
        const routingBeforeMove = [...routingRequests];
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
            const saved = JSON.parse(localStorage.getItem('active_trip'));
            const savedPosition =
              saved.days[1].stops.findIndex(
                ({ venue }) => venue.name === 'Studio du Pont',
              ) + 1;
            return (
              match &&
              savedPosition > 0 &&
              savedPosition !== position &&
              !match.getAttribute('aria-label').startsWith(`Stop ${position}:`)
            );
          },
          { position },
        );
        await assertRouteRequests(
          page,
          routingRequests,
          routingBeforeMove,
          routeRequestsForDay(await readTrip(page), 2),
          'Move',
        );
        await inserted.getByLabel('Actions for Studio du Pont').click();
        const routingBeforeRemove = [...routingRequests];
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
        await assertRouteRequests(
          page,
          routingRequests,
          routingBeforeRemove,
          routeRequestsForDay(await readTrip(page), 2),
          'Remove',
        );

        await page.getByRole('button', { name: 'Sign up / Sign in' }).click();
        await page.getByRole('textbox', { name: 'Email' }).fill(mockUser.email);
        await page.getByLabel('Password').fill('mock-browser-password');
        await page
          .getByRole('button', { name: 'Sign in', exact: true })
          .click();
        await page
          .getByRole('button', { name: 'My trips', exact: true })
          .waitFor();
        await page
          .getByRole('button', { name: 'Save to account', exact: true })
          .click();
        await page
          .getByRole('button', { name: 'Saved to account', exact: true })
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
        await page.reload();
        await page
          .getByRole('heading', { name: 'Paris, France', exact: true })
          .waitFor();
        assert.equal(new URL(page.url()).hash, `#trip=${mockShareId}`);
        assert.equal(
          await page.getByRole('button', { name: 'Resume trip' }).count(),
          0,
        );
        await page.getByLabel('Trip actions').click();
        await page
          .getByRole('button', { name: 'Leave shared trip', exact: true })
          .click();
        await page
          .getByRole('dialog', { name: 'Leave shared trip?' })
          .getByRole('button', { name: 'Leave shared trip', exact: true })
          .click();
        await page.waitForFunction(() => location.hash === '');

        const saved = await readTrip(page);
        await page.getByRole('button', { name: 'Pear home' }).click();
        await assertBlankPlan(page);
        await page.getByRole('button', { name: 'Resume trip' }).waitFor();
        await destinationMap(page)
          .locator('.leaflet-land-pane path')
          .first()
          .waitFor();
        await page.reload();
        await assertBlankPlan(page);
        await destinationMap(page)
          .locator('.leaflet-land-pane path')
          .first()
          .waitFor();
        await shot(page, '02-home-with-saved-trip');
        assert.deepEqual(await readTrip(page), saved);
        const beforeResume = requests.length;
        await page.getByRole('button', { name: 'Resume trip' }).click();
        await page
          .getByRole('heading', { name: 'Paris, France', exact: true })
          .waitFor();
        assert.equal(requests.length, beforeResume);
        await assertCamera(
          page.getByRole('region', { name: 'Itinerary map for day 1' }),
          centerOfDay(saved, 1),
        );
        await page.getByLabel('Trip actions').click();
        await page
          .getByRole('button', { name: 'Edit trip preferences' })
          .click();
        await page
          .getByRole('heading', { name: 'Edit trip preferences' })
          .waitFor();
        assert.equal(
          await page
            .getByRole('combobox', { name: 'Destination' })
            .inputValue(),
          'Paris, France',
        );
        assert.equal(
          await page
            .getByRole('button', { name: 'Relaxed', exact: true })
            .getAttribute('aria-pressed'),
          'true',
        );
        assert.equal(
          await page
            .getByRole('button', { name: 'Art', exact: true })
            .getAttribute('aria-pressed'),
          'true',
        );
        assert.match(
          await page
            .getByRole('button', { name: 'Trip dates (optional)' })
            .innerText(),
          /03\/28\/2026.*03\/29\/2026/,
        );
        await page
          .getByRole('button', { name: 'Itinerary', exact: true })
          .click();
        await page.getByLabel('Trip actions').click();
        await page
          .getByRole('button', { name: 'New trip', exact: true })
          .click();
        await assertBlankPlan(page);
        assert.deepEqual(await readTrip(page), saved);
        await page.getByRole('button', { name: '1 day', exact: true }).click();
        await page
          .getByRole('button', { name: 'Relaxed', exact: true })
          .click();
        await page
          .getByRole('button', { name: 'History', exact: true })
          .click();
        await page.getByRole('button', { name: 'Food', exact: true }).click();
        await page.getByText('Other ways to plan', { exact: true }).click();
        const generate = page.getByRole('button', {
          name: 'Generate NYC from the offline catalog',
        });
        await generate.click();
        const newTripConfirmation = page.getByRole('dialog', {
          name: 'Ready for a new adventure?',
        });
        await newTripConfirmation
          .getByText('Paris, France', { exact: true })
          .waitFor();
        assert.equal(
          await newTripConfirmation
            .getByRole('button', { name: 'Cancel', exact: true })
            .evaluate((button) => document.activeElement === button),
          true,
        );
        await shot(page, 'd4-replacement-desktop', false);
        await page.keyboard.press('Escape');
        await newTripConfirmation.waitFor({ state: 'hidden' });
        assert.deepEqual(await readTrip(page), saved);
        await generate.click();
        await newTripConfirmation
          .getByRole('button', { name: 'Create new trip', exact: true })
          .click();
        await page
          .getByRole('heading', { name: 'New York City', exact: true })
          .waitFor();
        await page
          .getByRole('button', { name: 'My trips', exact: true })
          .click();
        await page
          .getByRole('heading', { name: 'Paris, France', exact: true })
          .waitFor();
      }

      if (seed) {
        const beforePlan = requests.length;
        await page.getByRole('button', { name: 'Plan', exact: true }).click();
        await assertBlankPlan(page);
        await destinationMap(page)
          .locator('.leaflet-land-pane path')
          .first()
          .waitFor();
        assert.equal(requests.length, beforePlan);
        await assertNoOverflow(page);
        if (width === 1024) await shot(page, 'review-home-1024', false);
      }
      assert.deepEqual(errors, []);
      console.log(`PASS Fresh Travel at ${width}px`);
    } finally {
      releasePhoto?.();
      releaseRoute?.();
      await context.close();
    }
  }
  if (onlineBase)
    await exerciseVenuePhotography(
      onlineBase,
      nycPhotoTrip,
      newSession,
      review,
    );
  if (onlineBase && parisTrip)
    await exerciseItineraryRouting({
      base: onlineBase,
      trip: parisTrip,
      newSession,
      review,
      readTrip,
      dayTab,
      mapCamera,
      openMap,
    });
  if (onlineBase && parisTrip) {
    for (const width of [desktop, mobile]) {
      const label = width === desktop ? 'desktop' : 'mobile';
      const { context, page, errors, routingRequests } = await newSession(
        onlineBase,
        width,
        { seed: parisTrip, failFirstSave: width === mobile },
      );
      try {
        await page.getByRole('button', { name: 'Resume trip' }).click();
        if (width === desktop) await openMap(page, width);
        const starting = await readTrip(page);
        let move;
        let unavailable = false;
        for (const day of starting.days) {
          await dayTab(page, day.dayNumber).click();
          for (const [index, stop] of day.stops.entries()) {
            if (!stop.isMealSlot) continue;
            const card = page.locator('.stop-card').nth(index);
            const menu = card.getByLabel(`Actions for ${stop.venue.name}`);
            await menu.click();
            for (const [name, direction] of [
              ['Move stop up', -1],
              ['Move stop down', 1],
            ]) {
              const action = card.getByRole('button', { name, exact: true });
              if (await action.isEnabled())
                move ??= { day, index, stop, direction, name };
              else if (!unavailable) {
                assert.ok(await action.getAttribute('aria-describedby'));
                await shot(page, `d4-meal-unavailable-${label}`, false);
                unavailable = true;
              }
            }
            await page.keyboard.press('Escape');
          }
        }
        assert.ok(
          unavailable,
          'The fixture needs an unavailable meal movement.',
        );
        assert.ok(move, 'The fixture needs a feasible meal movement.');
        await dayTab(page, move.day.dayNumber).click();
        await openMap(page, width);
        await waitForRoutes(
          page,
          routeRequestsForDay(starting, move.day.dayNumber).length,
        );
        if (width === mobile)
          await page.getByRole('button', { name: 'List', exact: true }).click();
        const card = page.locator('.stop-card').nth(move.index);
        await card.getByLabel(`Actions for ${move.stop.venue.name}`).click();
        await shot(page, `d4-meal-available-${label}`, false);
        const beforeRoutes = [...routingRequests];
        await card
          .getByRole('button', { name: move.name, exact: true })
          .click();
        const target = move.index + move.direction;
        const expected = move.day.stops.map(({ id }) => id);
        [expected[target], expected[move.index]] = [
          expected[move.index],
          expected[target],
        ];
        await page.waitForFunction(
          ({ dayNumber, expectedOrder }) =>
            JSON.stringify(
              JSON.parse(localStorage.getItem('active_trip'))
                .days.find((day) => day.dayNumber === dayNumber)
                .stops.map(({ id }) => id),
            ) === JSON.stringify(expectedOrder),
          { dayNumber: move.day.dayNumber, expectedOrder: expected },
        );
        if (width === mobile) await openMap(page, width);
        const after = await readTrip(page);
        await assertRouteRequests(
          page,
          routingRequests,
          beforeRoutes,
          routeRequestsForDay(after, move.day.dayNumber),
          `Meal move ${label}`,
        );
        await shot(page, `d4-meal-route-${label}`, false);
        await page.reload();
        await page.getByRole('button', { name: 'Resume trip' }).click();
        await dayTab(page, move.day.dayNumber).click();
        assert.deepEqual(
          (await readTrip(page)).days
            .find(({ dayNumber }) => dayNumber === move.day.dayNumber)
            .stops.map(({ id }) => id),
          expected,
        );
        if (width === mobile) {
          await page.getByRole('button', { name: 'Plan', exact: true }).click();
          await page
            .getByRole('button', { name: '1 day', exact: true })
            .click();
          await page
            .getByRole('button', { name: 'Relaxed', exact: true })
            .click();
          await page.getByRole('button', { name: 'Food', exact: true }).click();
          await page.getByText('Other ways to plan', { exact: true }).click();
          await page
            .getByRole('button', {
              name: 'Generate NYC from the offline catalog',
            })
            .click();
          const replacement = page.getByRole('dialog', {
            name: 'Ready for a new adventure?',
          });
          await replacement
            .getByRole('button', { name: 'Sign in & save existing trip' })
            .click();
          await replacement
            .getByRole('button', { name: 'Back to replacement options' })
            .click();
          assert.deepEqual(await readTrip(page), after);
          await shot(page, 'd4-replacement-mobile', false);
          await replacement
            .getByRole('button', { name: 'Cancel', exact: true })
            .click();
          assert.deepEqual(await readTrip(page), after);
          await page
            .getByRole('button', {
              name: 'Generate NYC from the offline catalog',
            })
            .click();
          await replacement
            .getByRole('button', { name: 'Sign in & save existing trip' })
            .click();
          await replacement
            .getByRole('textbox', { name: 'Email' })
            .fill(mockUser.email);
          await replacement
            .getByLabel('Password')
            .fill('mock-rejected-password');
          await replacement
            .getByRole('button', { name: 'Sign in', exact: true })
            .click();
          await replacement.getByRole('alert').waitFor();
          assert.deepEqual(await readTrip(page), after);
          await replacement
            .getByLabel('Password')
            .fill('mock-browser-password');
          await replacement
            .getByRole('button', { name: 'Sign in', exact: true })
            .click();
          const saveExisting = replacement.getByRole('button', {
            name: 'Save existing trip to account',
          });
          await saveExisting.click();
          await replacement
            .getByText(
              'Could not save the existing trip to your account. Try again.',
            )
            .waitFor();
          assert.deepEqual(await readTrip(page), after);
          await saveExisting.click();
          await replacement
            .getByText('Existing trip saved to your account.')
            .waitFor();
          assert.deepEqual(await readTrip(page), after);
          await page.evaluate(() => {
            const originalSet = Storage.prototype.setItem;
            const originalPut = IDBObjectStore.prototype.put;
            let attempts = 0;
            Storage.prototype.setItem = function (key, value) {
              if (key === 'active_trip') {
                attempts++;
                throw new Error('Mock localStorage write failure');
              }
              return originalSet.call(this, key, value);
            };
            IDBObjectStore.prototype.put = function (...args) {
              if (this.name === 'trips')
                throw new Error('Mock IndexedDB write failure');
              return originalPut.apply(this, args);
            };
            globalThis.restoreD4Storage = () => {
              Storage.prototype.setItem = originalSet;
              IDBObjectStore.prototype.put = originalPut;
              return attempts;
            };
          });
          const confirm = replacement.getByRole('button', {
            name: 'Create new trip',
            exact: true,
          });
          await confirm.evaluate((button) => {
            button.click();
            button.click();
          });
          await replacement
            .getByText('Pear could not save the new itinerary. Try again.')
            .waitFor();
          assert.deepEqual(await readTrip(page), after);
          assert.equal(
            await page.evaluate(() => globalThis.restoreD4Storage()),
            1,
          );
          await confirm.click();
          await page
            .getByRole('heading', { name: 'New York City', exact: true })
            .waitFor();
          await page
            .getByRole('button', { name: 'My trips', exact: true })
            .click();
          await page
            .getByRole('heading', { name: 'Paris, France', exact: true })
            .waitFor();
          console.log(
            'PASS replacement auth, account save, local write, retry, and independent account copy',
          );
        }
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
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
