import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const results = [];
const minutes = (text) => {
  const [, hours, mins, period] = text.match(/(\d+):(\d+) (AM|PM)/);
  return (Number(hours) % 12) * 60 + Number(mins) + (period === 'PM' ? 720 : 0);
};
try {
  for (const duration of [1, 2, 3]) {
    for (const pace of ['Relaxed', 'Moderate', 'Packed']) {
      const context = await browser.newContext({
        viewport: { width: 360, height: 800 },
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto('http://127.0.0.1:5174');
      await page
        .getByRole('button', { name: 'Generate my itinerary' })
        .waitFor();
      await page
        .getByRole('button', {
          name: `${duration} day${duration === 1 ? '' : 's'}`,
          exact: true,
        })
        .click();
      await page.getByRole('button', { name: pace, exact: true }).click();
      // Keep History/Food defaults and exercise four additional categories.
      for (const category of ['Art', 'Nature', 'Architecture', 'Nightlife'])
        await page.getByRole('button', { name: category, exact: true }).click();
      await page.getByRole('button', { name: 'Generate my itinerary' }).click();
      await page.locator('.stop-card').first().waitFor();
      assert.equal(await page.locator('.day-tab').count(), duration);
      const snapshot = () =>
        page.evaluate(() => JSON.parse(localStorage.getItem('active_trip')));
      const validate = async (dayNumber) => {
        const trip = await snapshot();
        const day = trip.days[dayNumber - 1];
        let previousDeparture = 0;
        for (const stop of day.stops) {
          const arrival = minutes(stop.arrivalTime);
          const departure = minutes(stop.departureTime);
          assert(
            arrival >= previousDeparture,
            'Schedule must remain chronological',
          );
          assert.equal(departure - arrival, stop.venue.dwellTimeMinutes);
          if (previousDeparture)
            assert.equal(
              arrival - previousDeparture,
              stop.transitBufferMinutes,
            );
          previousDeparture = departure;
        }
        assert.equal(
          day.totalDwellHours,
          Number(
            (
              day.stops.reduce(
                (sum, stop) => sum + stop.venue.dwellTimeMinutes,
                0,
              ) / 60
            ).toFixed(1),
          ),
        );
        assert.equal(
          day.totalWalkingMiles,
          Number(
            day.stops
              .reduce(
                (sum, stop) =>
                  sum + (stop.travelFromPrevious?.distanceMiles ?? 0),
                0,
              )
              .toFixed(1),
          ),
        );
        return day;
      };
      for (let day = 1; day <= duration; day++) {
        await page
          .getByRole('button', { name: new RegExp(`^Day ${day}`) })
          .click();
        await validate(day);
        const names = await page.locator('.stop-card h2').allTextContents();
        await page
          .getByRole('button', { name: 'Move stop down', exact: true })
          .first()
          .click();
        assert.equal(
          await page.locator('.stop-card h2').nth(1).innerText(),
          names[0],
        );
        await validate(day);
        await page
          .getByRole('button', { name: 'Remove stop', exact: true })
          .first()
          .click();
        assert.equal(
          await page.locator('.stop-card').count(),
          names.length - 1,
        );
        await validate(day);
        await page
          .getByRole('button', { name: 'View details', exact: true })
          .first()
          .click();
        const modal = page.getByRole('dialog');
        assert((await modal.getByRole('heading').innerText()).length > 0);
        const url = new URL(await modal.getByRole('link').getAttribute('href'));
        assert(
          url.searchParams
            .get('query')
            .includes(await modal.getByRole('heading').innerText()),
        );
        await page.keyboard.press('Escape');
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      }
      const before = (await snapshot()).days;
      await page.reload();
      await page.locator('.stop-card').first().waitFor();
      assert.deepEqual((await snapshot()).days, before);
      await page.getByRole('button', { name: 'New trip', exact: true }).click();
      await page
        .getByRole('button', { name: 'Generate my itinerary' })
        .waitFor();
      await page.reload();
      await page
        .getByRole('button', { name: 'Generate my itinerary' })
        .waitFor();
      assert.deepEqual(errors, []);
      results.push({ duration, pace, categories: 'all six', status: 'passed' });
      console.log(
        `PASS ${duration} day(s), ${pace}: generate, each day, reorder, remove, times/totals, details/map, refresh, reset`,
      );
      await context.close();
    }
  }
} finally {
  await browser.close();
  const directory = new URL('../../artifacts/venue-checks/', import.meta.url);
  await mkdir(directory, { recursive: true });
  await writeFile(
    new URL('d4-results.json', directory),
    JSON.stringify(results, null, 2),
  );
}
