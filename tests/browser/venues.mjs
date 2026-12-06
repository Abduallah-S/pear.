import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { selectTripDates } from './trip-dates.mjs';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const output = new URL('../../artifacts/venue-checks/', import.meta.url);
await mkdir(output, { recursive: true });
try {
  for (const width of [360, 1280]) {
    const context = await browser.newContext({
      viewport: { width, height: 800 },
      timezoneId: 'Asia/Tokyo',
    });
    const page = await context.newPage();
    await page.clock.install({ time: new Date('2026-11-04T13:59:59Z') });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const overflow = async () =>
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `Overflow at ${width}px`,
      );
    const screenshot = async (name) =>
      page.screenshot({
        path: fileURLToPath(new URL(`${width}-${name}.png`, output)),
        fullPage: !['details', 'catalog'].includes(name),
      });
    await page.goto('http://127.0.0.1:5174');
    await page.getByRole('button', { name: 'Generate my itinerary' }).waitFor();
    await overflow();
    await screenshot('setup');
    await selectTripDates(page, 3);
    await page.getByRole('button', { name: 'Generate my itinerary' }).click();
    await page.getByRole('button', { name: 'View details' }).first().waitFor();
    await overflow();
    await screenshot('timeline');
    await page.getByRole('button', { name: 'View details' }).first().click();
    const modal = page.getByRole('dialog');
    await modal.waitFor();
    assert.match(
      await modal.getByRole('status').innerText(),
      /8:59 AM in New York/,
    );
    await page.clock.fastForward(1000);
    assert.match(
      await modal.getByRole('status').innerText(),
      /9:00 AM in New York/,
    );
    assert.match(
      await modal.getByRole('status').innerText(),
      /(Open|Closed) now.*\d{1,2}:\d{2} [AP]M in New York/,
    );
    assert.match(
      await modal.getByRole('link').getAttribute('href'),
      /^https:\/\/www.google.com\/maps\/search/,
    );
    await overflow();
    await screenshot('details');
    await page.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    const initialCount = await page.locator('.stop-card').count();
    const initialDwell = parseFloat(
      await page.locator('.summary-row strong').nth(1).innerText(),
    );
    await page
      .getByRole('button', { name: 'Add a venue to Day 1', exact: true })
      .click();
    await modal.waitFor();
    await page.getByLabel('Category', { exact: true }).selectOption('Art');
    assert((await modal.locator('li').count()) > 0);
    for (const text of await modal.locator('li').allTextContents())
      assert(text.includes('Art ·'));
    await overflow();
    await screenshot('catalog');
    const addedName = await modal.locator('li h3').first().innerText();
    const visitMinutes = Number(
      (await modal.locator('li').first().innerText()).match(/(\d+) min/)[1],
    );
    await modal
      .getByRole('button', { name: /^Add .+ to Day 1$/ })
      .first()
      .click();
    assert.equal(
      await modal
        .getByRole('heading', { name: addedName, exact: true })
        .count(),
      0,
    );
    await modal.getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal(await page.locator('.stop-card').count(), initialCount + 1);
    assert.equal(
      await page.locator('.stop-card h2').last().innerText(),
      addedName,
    );
    assert(
      Math.abs(
        parseFloat(
          await page.locator('.summary-row strong').nth(1).innerText(),
        ) -
          initialDwell -
          visitMinutes / 60,
      ) < 0.11,
    );
    assert((await page.locator('.transit-divider').count()) > 0);
    assert.match(
      await page.locator('.stop-card .time-column strong').last().innerText(),
      /\d+:\d{2} [AP]M/,
    );
    await page.reload();
    await page.getByRole('button', { name: 'View details' }).first().waitFor();
    assert.equal(await page.locator('.stop-card').count(), initialCount + 1);
    await page.getByRole('button', { name: /^Day 2/ }).click();
    while (
      await page
        .getByRole('button', { name: 'Remove stop', exact: true })
        .count()
    )
      await page
        .getByRole('button', { name: 'Remove stop', exact: true })
        .first()
        .click();
    await page
      .getByRole('button', { name: 'Add a venue to Day 2', exact: true })
      .click();
    await page.getByLabel('Category', { exact: true }).selectOption('');
    assert.equal(
      await modal
        .getByRole('heading', { name: addedName, exact: true })
        .count(),
      0,
    );
    await modal
      .getByRole('button', { name: /^Add .+ to Day 2$/ })
      .first()
      .click();
    await modal.getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal(await page.locator('.stop-card').count(), 1);
    assert.equal(
      await page.locator('.time-column strong').innerText(),
      '9:00 AM',
    );
    await page
      .getByRole('button', { name: 'Add a venue to Day 2', exact: true })
      .click();
    while (
      await modal.getByRole('button', { name: /^Add .+ to Day 2$/ }).count()
    )
      await modal
        .getByRole('button', { name: /^Add .+ to Day 2$/ })
        .first()
        .click();
    assert.match(
      await modal.innerText(),
      /All catalog venues are already in your trip/,
    );
    await page.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    await overflow();
    assert.deepEqual(errors, []);
    console.log(
      `PASS ${width}px: setup, modal, filters, insertion, duplicate exclusion, refresh persistence, empty-day insertion, overflow and runtime errors`,
    );
    await context.close();
  }
} finally {
  await browser.close();
}
