import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

const scratch = await mkdtemp(join(tmpdir(), 'pear-globe-integration-'));
const screenshots = join(process.cwd(), 'artifacts/globe-integration');
await mkdir(screenshots, { recursive: true });
process.env.VITE_GEOAPIFY_API_KEY = 'pear-test-key';
process.env.VITE_SUPABASE_URL = '';
process.env.VITE_SUPABASE_ANON_KEY = '';

const output = join(scratch, 'dist');
await build({
  build: { outDir: output, emptyOutDir: true },
  logLevel: 'warn',
  plugins: [
    {
      name: 'pear-browser-map-camera',
      transform(code, id) {
        if (!id.endsWith('/src/components/maps/useLeafletMap.ts')) return;
        return code.replace(
          'map.current = instance;',
          'map.current = instance; (globalThis.__pearTestMaps ??= new WeakMap()).set(instance.getContainer(), instance);',
        );
      },
    },
  ],
});
const server = await preview({
  build: { outDir: output },
  preview: { host: '127.0.0.1', port: 0, strictPort: false },
  logLevel: 'warn',
});
const address = server.httpServer.address();
assert(address && typeof address !== 'string');
const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({
  executablePath: process.env.PEAR_CHROMIUM_PATH,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
});
const traffic = { autocomplete: 0, reverse: 0, tiles: 0, blocked: [] };
const errors = [];
const suggestions = {
  paris: {
    place_id: 'paris',
    formatted: 'Paris, France',
    lat: 48.856,
    lon: 2.352,
    city: 'Paris',
    country_code: 'fr',
    timezone: { name: 'Europe/Paris' },
  },
  rome: {
    place_id: 'rome',
    formatted: 'Rome, Italy',
    lat: 41.903,
    lon: 12.496,
    city: 'Rome',
    country_code: 'it',
    timezone: { name: 'Europe/Rome' },
  },
};

async function createPage(width, height, { touch = false, reducedMotion = 'no-preference' } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: touch,
    hasTouch: touch,
    reducedMotion,
  });
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === base) return route.continue();
    if (url.hostname === 'maps.geoapify.com') {
      traffic.tiles++;
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>',
      });
    }
    if (url.hostname === 'api.geoapify.com') {
      if (url.pathname.endsWith('/autocomplete')) {
        traffic.autocomplete++;
        const selected = /rome/i.test(url.searchParams.get('text') ?? '');
        return route.fulfill({ json: { results: [selected ? suggestions.rome : suggestions.paris] } });
      }
      if (url.pathname.endsWith('/reverse')) {
        traffic.reverse++;
        return route.fulfill({ json: { results: [{
          place_id: 'focused-point',
          formatted: 'Selected location',
          lat: Number(url.searchParams.get('lat')),
          lon: Number(url.searchParams.get('lon')),
          city: 'Selected location',
          country_code: 'pt',
          timezone: { name: 'Europe/Lisbon' },
        }] } });
      }
    }
    traffic.blocked.push(url.hostname);
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.goto(base);
  await page.getByRole('heading', { name: 'Where to next?' }).waitFor();
  await page.locator('.globe-canvas').waitFor();
  await page.waitForFunction(() => {
    const canvas = document.querySelector('.globe-canvas');
    return canvas instanceof HTMLCanvasElement && canvas.width > 0 &&
      canvas.dataset.geographyReady === 'true';
  });
  return { context, page };
}

function readCanvas(page) {
  return page.locator('.globe-canvas').evaluate((canvas) => canvas.toDataURL()).then(
    (image) => createHash('sha1').update(image).digest('hex'),
  );
}

async function rotateWithMouse(page) {
  const canvas = page.locator('.globe-canvas');
  const box = await canvas.boundingBox();
  assert(box);
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.48);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.54, box.y + box.height * 0.4, { steps: 12 });
  await page.mouse.up();
}

async function chooseSearch(page, query, label) {
  const before = traffic.autocomplete;
  await page.getByRole('combobox', { name: 'Destination' }).fill(query);
  await page.getByRole('option', { name: label }).waitFor();
  assert(traffic.autocomplete > before);
  await page.getByRole('option', { name: label }).click();
  await page.waitForTimeout(680);
}

try {
  const desktop = await createPage(1440, 1000);
  const page = desktop.page;
  await page.screenshot({ path: join(screenshots, 'desktop-globe.png'), fullPage: true });
  const initial = await readCanvas(page);
  await page.evaluate(() => {
    window.__globeFrameTimes = [];
    let last = performance.now();
    window.__globeSampling = true;
    const sample = (now) => {
      window.__globeFrameTimes.push(now - last);
      last = now;
      if (window.__globeSampling) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await rotateWithMouse(page);
  await page.waitForTimeout(850);
  assert.notEqual(await readCanvas(page), initial, 'Mouse drag rotates the globe');
  const frames = await page.evaluate(() => {
    window.__globeSampling = false;
    const samples = window.__globeFrameTimes.slice(2);
    const sorted = [...samples].sort((a, b) => a - b);
    return {
      count: samples.length,
      meanMs: samples.reduce((sum, value) => sum + value, 0) / Math.max(samples.length, 1),
      p95Ms: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
    };
  });
  assert(frames.count > 20, 'Globe continues rendering during and after drag');
  assert.equal(traffic.autocomplete, 0, 'Rotation makes no autocomplete request');
  assert.equal(traffic.reverse, 0, 'Rotation makes no reverse-geocode request');
  assert.equal(traffic.tiles, 0, 'Globe view makes no tile request');

  const canvasBox = await page.locator('.globe-canvas').boundingBox();
  assert(canvasBox);
  await page.mouse.click(canvasBox.x + canvasBox.width * 0.5, canvasBox.y + canvasBox.height * 0.5);
  await page.getByRole('button', { name: 'Use this location' }).waitFor();
  assert.equal(traffic.reverse, 0, 'Point focus does not look up a destination');
  await page.getByRole('button', { name: 'Use this location' }).click();
  await page.getByRole('combobox', { name: 'Destination' }).waitFor();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('input')].some((input) => input.value === 'Selected location'),
  );
  assert.equal(traffic.reverse, 1, 'Explicit location selection uses existing reverse geocoding');

  const destinationInput = page.getByRole('combobox', { name: 'Destination' });
  await destinationInput.fill('Paris');
  await page.getByRole('option', { name: 'Paris, France' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await destinationInput.fill('Rome');
  await page.getByRole('option', { name: 'Rome, Italy' }).click();
  await page.waitForTimeout(680);
  const globeMarker = page.locator('.globe-marker.destination-marker');
  await globeMarker.waitFor({ state: 'visible' });
  assert.equal(await globeMarker.locator('.pear-marker-art svg').count(), 1);
  const street = page.getByRole('button', { name: 'Open street map' });
  await street.click();
  await page.getByRole('region', { name: 'Destination street map' }).waitFor();
  await page.waitForTimeout(500);
  assert.equal(
    await page.locator('.globe-controls').evaluate((element) => getComputedStyle(element).display),
    'none',
    'Globe zoom controls are removed when Leaflet controls are active',
  );
  assert.equal(await page.locator('.leaflet-control-zoom').count(), 1);
  const camera = await page.locator('.map-surface').evaluate((element) => {
    const map = globalThis.__pearTestMaps?.get(element);
    const center = map?.getCenter();
    return center && { lat: center.lat, lng: center.lng, zoom: map.getZoom() };
  });
  assert(camera && Math.abs(camera.lat - 41.903) < 0.02, 'Street handoff keeps the latest destination latitude');
  assert(camera && Math.abs(camera.lng - 12.496) < 0.02, 'Street handoff keeps the latest destination longitude');
  assert(traffic.tiles > 0, 'Street tiles load only after handoff');
  await page.screenshot({ path: join(screenshots, 'desktop-street-transition.png'), fullPage: true });
  await page.getByRole('button', { name: 'Return to globe view' }).click();
  await page.getByRole('button', { name: 'Open street map' }).click();
  await page.getByRole('button', { name: 'Return to globe view' }).waitFor();
  await page.getByRole('button', { name: 'Return to globe view' }).click();
  await page.getByRole('button', { name: 'Open street map' }).click();
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: 'Return to globe view' }).click();
  const desktopLayout = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
  assert.equal(desktopLayout.width, desktopLayout.scrollWidth, 'Desktop has no horizontal overflow');
  assert.deepEqual(errors, []);
  await desktop.context.close();

  const mobile = await createPage(360, 800, { touch: true });
  const mobilePage = mobile.page;
  await mobilePage.screenshot({ path: join(screenshots, 'mobile-globe.png'), fullPage: true });
  const touchCanvas = mobilePage.locator('.globe-canvas');
  await touchCanvas.scrollIntoViewIfNeeded();
  const touchBox = await touchCanvas.boundingBox();
  assert(touchBox);
  const touchStart = await readCanvas(mobilePage);
  const cdp = await mobile.context.newCDPSession(mobilePage);
  const x = touchBox.x + touchBox.width * 0.36;
  const y = touchBox.y + touchBox.height * 0.47;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 62, y: y - 23, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await mobilePage.waitForTimeout(250);
  assert.notEqual(await readCanvas(mobilePage), touchStart, 'Touch drag rotates the globe');
  const mobileLayout = await mobilePage.evaluate(() => ({ width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
  assert.equal(mobileLayout.width, mobileLayout.scrollWidth, 'Mobile has no horizontal overflow');
  assert.equal(traffic.autocomplete, 2, 'Exploration does not call autocomplete');
  assert.deepEqual(errors, []);
  await mobile.context.close();

  const reduced = await createPage(900, 850, { reducedMotion: 'reduce' });
  await chooseSearch(reduced.page, 'Paris', 'Paris, France');
  await reduced.page.getByRole('button', { name: 'Open street map' }).click();
  await reduced.page.getByRole('region', { name: 'Destination street map' }).waitFor();
  const reducedDuration = await reduced.page.locator('.street-map-bridge').evaluate((element) => getComputedStyle(element).transitionDuration);
  assert(reducedDuration.split(',').every((value) => parseFloat(value) <= 0.001), 'Reduced motion shortens renderer transition');
  await reduced.context.close();

  const offline = await createPage(390, 850);
  await offline.context.setOffline(true);
  await offline.page.getByText(/You are offline/).waitFor();
  const tilesBeforeOffline = traffic.tiles;
  await offline.page.getByRole('button', { name: 'Open street map' }).click();
  await offline.page.getByRole('button', { name: 'Return to globe view' }).waitFor();
  assert.match(await offline.page.locator('figcaption').innerText(), /unavailable offline/i);
  assert.equal(traffic.tiles, tilesBeforeOffline, 'Offline handoff does not request street tiles');
  await offline.page.getByRole('button', { name: 'Plan NYC offline' }).click();
  await offline.page.getByRole('button', { name: '1 day', exact: true }).click();
  await offline.page.getByRole('button', { name: 'Relaxed', exact: true }).click();
  await offline.page.getByRole('button', { name: 'Food', exact: true }).click();
  await offline.page.getByText('Other ways to plan', { exact: true }).click();
  await offline.page.getByRole('button', { name: 'Generate NYC from the offline catalog' }).click();
  await offline.page.getByRole('heading', { name: 'New York City', exact: true }).waitFor();
  await offline.context.close();

  assert.deepEqual(traffic.blocked, [], 'All external traffic is mocked or blocked');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ traffic, frames, desktopLayout, mobileLayout, reducedMotion: 'transition duration 1ms', screenshots, errors }, null, 2));
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
  await rm(scratch, { recursive: true, force: true });
}
