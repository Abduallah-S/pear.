import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { mockRouteGeometry } from './itinerary-routing.mjs';

// Use a production preview built with VITE_GEOAPIFY_API_KEY=pear-browser-fixture.
// Set PEAR_MOTION_BASELINE=1 to record measurements against the pre-E2 build.
const baseUrl = process.env.PEAR_PREVIEW_URL ?? 'http://127.0.0.1:43183';
const baseline = process.env.PEAR_MOTION_BASELINE === '1';
const samples = Number(process.env.PEAR_MOTION_SAMPLES ?? 20);
const artifacts = process.env.PEAR_MOTION_ARTIFACTS;
if (artifacts) await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.PEAR_CHROMIUM_PATH,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
});

async function fixture(width, reducedMotion = 'no-preference') {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    isMobile: width < 500,
    hasTouch: width < 500,
    reducedMotion,
  });
  const calls = { search: 0, tiles: 0, routes: 0, photos: 0 };
  let destinationAvailable = false;
  let generationResponse = Promise.resolve();
  let routeResponse = Promise.resolve();
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseUrl).origin) return route.continue();
    if (url.hostname === 'maps.geoapify.com') calls.tiles++;
    if (url.pathname.endsWith('/routing')) {
      calls.routes++;
      await routeResponse;
      return route.fulfill({ json: mockRouteGeometry(url) }).catch(() => {});
    }
    if (url.hostname === 'commons.wikimedia.org') calls.photos++;
    if (url.hostname === 'api.geoapify.com') {
      if (url.pathname.endsWith('/autocomplete')) {
        if (!destinationAvailable) return route.fulfill({ status: 503 });
        return route.fulfill({
          json: {
            results: [
              {
                place_id: 'flatiron',
                formatted: 'Flatiron, Manhattan',
                lat: 40.741,
                lon: -73.986,
              },
            ],
          },
        });
      }
      if (url.pathname.endsWith('/places')) {
        calls.search++;
        await generationResponse;
        return route.fulfill({ status: 429 }).catch(() => {});
      }
    }
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(baseUrl);
  return {
    context,
    page,
    calls,
    allowDestination: () => {
      destinationAvailable = true;
    },
    holdGeneration: () => {
      const { promise, resolve } = Promise.withResolvers();
      generationResponse = promise;
      return resolve;
    },
    holdRoutes: () => {
      const { promise, resolve } = Promise.withResolvers();
      routeResponse = promise;
      return resolve;
    },
  };
}

async function setup(
  page,
  interest = 'Food',
  pace = 'Moderate',
  duration = '1 day',
) {
  for (const label of [duration, pace, interest])
    await page
      .getByRole('button', { name: label, exact: label !== pace })
      .click();
}

async function chooseDestination(page) {
  await page.getByRole('combobox', { name: 'Destination' }).fill('Flatiron');
  await page.getByRole('option', { name: 'Flatiron, Manhattan' }).click();
}

async function screenshot(page, name) {
  if (artifacts)
    await page.screenshot({ path: join(artifacts, name + '.png') });
}

async function measureClick(button, acknowledgment, screen) {
  return button.evaluate(
    (element, { acknowledgment, screen }) =>
      new Promise((resolve) => {
        // Count a presentation opportunity after the DOM change, not the mutation itself.
        const rect = element.getBoundingClientRect();
        const started = performance.now();
        element.click();
        function frame() {
          const ready = document.querySelector(screen);
          const feedback = document.querySelector(acknowledgment);
          if (ready || feedback) {
            const next = element.getBoundingClientRect();
            requestAnimationFrame(() =>
              resolve({
                ms: performance.now() - started,
                pendingMoved: !ready && next.top !== rect.top,
              }),
            );
          } else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      }),
    { acknowledgment, screen },
  );
}

async function framing(page) {
  const map = page.locator('.itinerary-map .map-surface');
  const pins = map.locator('.leaflet-marker-icon');
  await pins.first().waitFor();
  // Read what the browser can present, including pre-paint ResizeObserver work.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  return map.evaluate((container) => {
    const viewport = container.getBoundingClientRect();
    const positions = [
      ...container.querySelectorAll('.leaflet-marker-icon'),
    ].map((pin) => {
      const box = pin.getBoundingClientRect();
      return {
        x: Math.round(box.x - viewport.x),
        y: Math.round(box.y - viewport.y),
        width: Math.round(box.width),
        height: Math.round(box.height),
      };
    });
    const controls = [
      ...container.parentElement.querySelectorAll(
        '.leaflet-control-zoom, .map-recenter',
      ),
    ].map((control) => control.getBoundingClientRect());
    const pins = [...container.querySelectorAll('.leaflet-marker-icon')].map(
      (pin) => pin.getBoundingClientRect(),
    );
    return {
      positions,
      controlsClear: pins.every((pin) =>
        controls.every(
          (control) =>
            pin.right <= control.left ||
            pin.left >= control.right ||
            pin.bottom <= control.top ||
            pin.top >= control.bottom,
        ),
      ),
      viewport: [viewport.width, viewport.height],
      pane: container.querySelector('.leaflet-map-pane').style.transform,
      spread:
        Math.max(...positions.map(({ y }) => y)) -
        Math.min(...positions.map(({ y }) => y)),
      inside: positions.every(
        ({ x, y, width, height }) =>
          x >= 0 &&
          y >= 0 &&
          x + width <= viewport.width &&
          y + height <= viewport.height,
      ),
    };
  });
}

async function recoveryAndCancellation() {
  const { context, page, calls, allowDestination, holdGeneration } =
    await fixture(360);
  try {
    await setup(page, 'Nightlife', 'Relaxed');
    allowDestination();
    await chooseDestination(page);
    const release = holdGeneration();
    const generate = page.getByRole('button', {
      name: 'Generate my itinerary',
    });
    const requested = page.waitForRequest((request) =>
      request.url().includes('/v2/places'),
    );
    await generate.evaluate((button) => {
      button.click();
      button.click();
    });
    await page
      .locator('.setup-submit button')
      .getByText('Finding nearby places…')
      .waitFor();
    await requested;
    await page.waitForFunction(() =>
      document.querySelector('.setup-generate-button[aria-busy="true"]'),
    );
    assert.equal(calls.search, 1);
    await page.getByRole('button', { name: 'Cancel generation' }).click();
    release();
    await page.getByText('Generation cancelled.').waitFor();
    assert.equal(
      await generate.evaluate((button) => button === document.activeElement),
      true,
    );
    assert.equal(await page.locator('.planner').count(), 0);

    await generate.click();
    const error = page
      .getByRole('alert')
      .filter({ hasText: 'offline NYC catalog could not fill' });
    await error.waitFor();
    const message = await error.textContent();
    assert.match(message, /request limit/i);
    assert.doesNotMatch(message, /fewer days/i);
    assert.equal(await generate.isEnabled(), true);
    await page
      .locator('.setup-submit + .error-banner')
      .scrollIntoViewIfNeeded();
    await screenshot(page, 'one-day-recovery');
    await page.getByRole('button', { name: 'Review interests' }).click();
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent),
      'Food',
    );
  } finally {
    await context.close();
  }
}

async function offlineAndReducedMotion() {
  const { context, page, calls } = await fixture(390, 'reduce');
  try {
    await setup(page);
    await page
      .getByRole('combobox', { name: 'Destination' })
      .fill('Unavailable');
    await page
      .getByText('Location suggestions are unavailable. Try again.')
      .waitFor();
    await screenshot(page, 'offline-nyc-recovery-390');
    await page.getByRole('button', { name: 'Plan NYC offline' }).click();
    const generate = page.getByRole('button', {
      name: 'Generate NYC from the offline catalog',
    });
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      const setItem = Storage.prototype.setItem;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'trips')
          throw new Error('Fixture IndexedDB write failure');
        return put.apply(this, args);
      };
      Storage.prototype.setItem = function (key, value) {
        if (key === 'active_trip')
          throw new Error('Fixture localStorage write failure');
        return setItem.call(this, key, value);
      };
      window.restoreLocalWrites = () => {
        IDBObjectStore.prototype.put = put;
        Storage.prototype.setItem = setItem;
      };
    });
    await generate.click();
    const heading = page.getByRole('heading', { name: 'New York City' });
    await heading.waitFor();
    assert.equal(
      await heading.evaluate((element) => element === document.activeElement),
      true,
    );
    assert.equal(
      await page
        .locator('.planner-title')
        .evaluate((el) => el.getAnimations().length),
      0,
    );
    assert.equal(calls.search, 0);
    const retry = page.getByRole('button', { name: 'Retry local save' });
    await retry.waitFor();
    assert.equal(
      await page
        .getByRole('button', { name: 'Details', exact: true })
        .first()
        .isEnabled(),
      true,
    );
    await page.evaluate(() => window.restoreLocalWrites());
    await retry.click();
    await page.getByText('Saved locally', { exact: true }).waitFor();
    await page
      .getByRole('button', { name: 'Save to account', exact: true })
      .waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.reload();
    await page.getByRole('button', { name: 'Resume trip' }).click();
    await heading.waitFor();
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    const frame = await framing(page);
    assert.ok(frame.inside && frame.spread > 100, JSON.stringify(frame));
    await page.getByRole('button', { name: 'List', exact: true }).click();
    const original = await page.locator('.stop-select').allTextContents();
    await moveFirstStop(page);
    assert.notDeepEqual(
      await page.locator('.stop-select').allTextContents(),
      original,
    );
    await page.getByText(/moved to stop 2/).waitFor({ state: 'attached' });
    assert.equal(
      await page
        .locator('.planner')
        .evaluate((el) => el.getAnimations({ subtree: true }).length),
      0,
    );
    await page.getByText('Saved locally', { exact: true }).waitFor();
    await page.reload();
    await page.getByRole('button', { name: 'Resume trip' }).click();
    assert.notDeepEqual(
      await page.locator('.stop-select').allTextContents(),
      original,
    );
    await screenshot(page, 'offline-reopened-390');
  } finally {
    await context.close();
  }
}

async function moveFirstStop(page) {
  const first = page.locator('.stop-card').first();
  await first.getByLabel(/Actions for/).click();
  await first.getByRole('button', { name: 'Move stop down' }).click();
}

async function interruptedMapAndEdit() {
  const { context, page, holdRoutes } = await fixture(1440);
  try {
    const release = holdRoutes();
    await setup(page);
    await page.getByText('Other ways to plan', { exact: true }).click();
    await page
      .getByRole('button', { name: 'Generate NYC from the offline catalog' })
      .click();
    const heading = page.getByRole('heading', { name: 'New York City' });
    await heading.waitFor();
    const firstFrame = await framing(page);
    assert.ok(firstFrame.inside && firstFrame.spread > 100);
    const map = page.locator('.itinerary-map .map-surface');
    const box = await map.boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + box.width / 2, box.y + 150);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 95, box.y + 150, {
      steps: 4,
    });
    await page.mouse.up();
    await map.getByRole('button', { name: 'Zoom in' }).click();
    const userFrame = await framing(page);
    assert.notDeepEqual(userFrame.positions, firstFrame.positions);
    release();
    await page.waitForFunction(() => document.querySelector('.mapped-route'));
    assert.deepEqual((await framing(page)).positions, userFrame.positions);
    const names = await page.locator('.stop-select').allTextContents();
    await moveFirstStop(page);
    await page
      .getByText(/moved to stop 2.*Arrival times updated/)
      .waitFor({ state: 'attached' });
    const activeAnimations = await page
      .locator('.planner')
      .evaluate((el) => el.getAnimations({ subtree: true }).length);
    assert.ok(activeAnimations > 0);
    assert.equal(
      await page.evaluate(() =>
        document.activeElement?.getAttribute('aria-label'),
      ),
      `Actions for ${names[0]}`,
    );
    const moved = page.locator('.stop-card').filter({
      has: page.getByRole('button', { name: names[0], exact: true }),
    });
    await moved.getByLabel(/Actions for/).click();
    await moved.getByRole('button', { name: 'Move stop up' }).click();
    await page.getByText(/moved to stop 1/).waitFor({ state: 'attached' });
    assert.deepEqual(
      await page.locator('.stop-select').allTextContents(),
      names,
    );
    assert.deepEqual((await framing(page)).positions, userFrame.positions);
    await screenshot(page, 'edited-itinerary-1440');
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        }),
    );
    const resized = await framing(page);
    assert.notEqual(resized.viewport[0], userFrame.viewport[0]);
    for (const [index, pin] of resized.positions.entries()) {
      const previous = userFrame.positions[index];
      assert.ok(
        Math.abs(
          pin.x -
            previous.x -
            (resized.viewport[0] - userFrame.viewport[0]) / 2,
        ) < 2,
      );
      assert.ok(Math.abs(pin.y - previous.y) < 2);
    }
  } finally {
    await context.close();
  }
}

try {
  for (const width of [360, 1440]) {
    const measurements = [];
    let firstFrame;
    let settledFrame;
    let firstRunRequests;
    for (let run = 0; run < samples; run++) {
      const { context, page, calls, allowDestination, holdGeneration } =
        await fixture(width);
      try {
        allowDestination();
        await setup(page);
        await chooseDestination(page);
        const release = run === 0 ? holdGeneration() : undefined;
        const generate = page.getByRole('button', {
          name: 'Generate my itinerary',
        });
        measurements.push(
          await measureClick(
            generate,
            '.setup-generate-button[aria-busy="true"]',
            '.planner',
          ),
        );
        let tilesBeforeReveal;
        if (release) {
          await screenshot(page, `generation-${width}`);
          tilesBeforeReveal = calls.tiles;
          release();
        }
        await page
          .getByRole('heading', { name: 'New York City', exact: true })
          .waitFor();
        assert.equal(calls.search, 1);
        if (run === 0) {
          if (width === 360)
            await page
              .getByRole('button', { name: 'Map', exact: true })
              .click();
          firstFrame = await framing(page);
          // Observe beyond Leaflet's initial 250 ms zoom transition.
          await page.waitForTimeout(350);
          settledFrame = await framing(page);
          await screenshot(page, `itinerary-${width}`);
          if (artifacts && width === 360)
            await page
              .locator('.itinerary-map')
              .screenshot({ path: join(artifacts, 'mobile-map.png') });
          firstRunRequests = {
            ...calls,
            revealTiles: calls.tiles - tilesBeforeReveal,
          };
          if (!baseline) {
            assert.ok(
              firstFrame.inside,
              JSON.stringify({ firstFrame, settledFrame }),
            );
            assert.ok(firstFrame.spread > 100);
            assert.ok(firstFrame.controlsClear);
            assert.ok(settledFrame.inside, JSON.stringify(settledFrame));
            assert.ok(settledFrame.controlsClear);
            assert.ok(Math.abs(settledFrame.spread - firstFrame.spread) < 1);
            assert.equal(
              await page.evaluate(() => document.documentElement.scrollWidth),
              width,
            );
          }
        }
      } finally {
        await context.close();
      }
    }
    const sorted = measurements.map(({ ms }) => ms).sort((a, b) => a - b);
    if (!baseline) {
      assert.ok(sorted[Math.ceil(samples * 0.95) - 1] < 100);
      assert.ok(measurements.every(({ pendingMoved }) => !pendingMoved));
    }
    console.log(
      JSON.stringify({
        width,
        samples,
        acknowledgmentMs: sorted,
        p95: sorted[Math.ceil(samples * 0.95) - 1],
        pendingMoved: measurements.filter(({ pendingMoved }) => pendingMoved)
          .length,
        firstFrame,
        settledFrame,
        firstRunRequests,
      }),
    );
  }
  if (!baseline) {
    await recoveryAndCancellation();
    await offlineAndReducedMotion();
    await interruptedMapAndEdit();
    console.log(
      'PASS generation recovery, cancellation, offline resume, reduced motion, edit feedback, and camera continuity',
    );
  }
} finally {
  await browser.close();
}
