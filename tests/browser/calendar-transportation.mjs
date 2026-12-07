import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.env.PEAR_PREVIEW_URL ?? 'http://127.0.0.1:4180';
const browser = await chromium.launch({ headless: true });

try {
  for (const [width, timezoneId] of [
    [360, 'America/Los_Angeles'],
    [1280, 'Asia/Tokyo'],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      timezoneId,
    });
    try {
      await context.route('https://*.geoapify.com/**', (route) =>
        route.abort(),
      );
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      await page.clock.setFixedTime(new Date('2026-03-10T02:00:00Z'));
      await page.goto(baseUrl);

      for (let day = 1; day <= 7; day++) {
        await page
          .getByRole('button', {
            name: `${day} day${day === 1 ? '' : 's'}`,
            exact: true,
          })
          .waitFor();
      }
      await page.getByText('Other ways to plan', { exact: true }).click();
      const generate = page.getByRole('button', {
        name: /Generate NYC from the offline catalog/,
      });
      const startDate = page.getByRole('button', { name: 'Start date' });
      const endDate = page.getByRole('button', { name: 'End date' });
      const march5 = page.getByRole('button', {
        name: 'Thursday, March 5, 2026',
      });
      const undatedDuration = page.getByRole('button', {
        name: '3 days',
        exact: true,
      });
      await undatedDuration.click();
      await startDate.click();
      await march5.click();
      assert.equal(await generate.isEnabled(), false);
      await endDate.click();
      await march5.click();
      await page.getByText('1 day selected').waitFor();
      assert.equal(await generate.isEnabled(), true);
      await startDate.click();
      await page.getByRole('button', { name: 'Friday, March 6, 2026' }).click();
      assert.equal(await generate.isEnabled(), false);
      await page.getByRole('button', { name: 'Clear dates' }).click();
      assert.match(await undatedDuration.getAttribute('class'), /\bactive\b/);
      assert.equal(await generate.isEnabled(), true);

      await startDate.click();
      await march5.click();
      await endDate.click();
      assert.equal(
        await page
          .getByRole('button', { name: 'Wednesday, March 4, 2026' })
          .isEnabled(),
        false,
      );
      assert.equal(
        await page
          .getByRole('button', { name: 'Thursday, March 12, 2026' })
          .isEnabled(),
        false,
      );
      await page
        .getByRole('button', { name: 'Wednesday, March 11, 2026' })
        .click();
      await page.getByText('7 days selected').waitFor();
      await generate.click();

      const daySeven = page.getByRole('button', { name: /^Day 7\b/ });
      await daySeven.getByText('Wed, Mar 11').waitFor();
      await daySeven.click();
      const readTrip = () =>
        page.evaluate(() => JSON.parse(localStorage.getItem('active_trip')));
      const trip = await readTrip();
      assert.equal(trip.startDate, '2026-03-05');
      assert.equal(trip.durationDays, 7);
      assert.equal(trip.days.length, 7);
      assert.ok(
        trip.days.every(
          (day) => day.stops.filter((stop) => stop.isMealSlot).length === 2,
        ),
      );

      const [first, second] = trip.days[6].stops;
      const travel = page.getByRole('group', {
        name: `Travel from ${first.venue.name} to ${second.venue.name}`,
      });
      const editTravel = travel.getByRole('button', { name: 'Edit travel' });
      await editTravel.click();
      await travel.getByLabel('Travel mode').selectOption('bike');
      await travel.getByLabel('Travel time (minutes)').fill('500');
      const apply = travel.getByRole('button', { name: 'Apply', exact: true });
      await apply.click();
      await travel.getByRole('alert').waitFor();
      assert.deepEqual(await readTrip(), trip);
      await travel.getByLabel('Travel time (minutes)').fill('8');
      await apply.click();
      await travel.getByText(/8 min entered/).waitFor();
      await page.waitForFunction(
        () => JSON.parse(localStorage.getItem('active_trip')).transportation,
      );
      await page.waitForFunction(
        () => navigator.serviceWorker.controller !== null,
      );

      await context.setOffline(true);
      await page.reload();
      await daySeven.getByText('Wed, Mar 11').waitFor();
      await daySeven.click();
      await travel.getByText(/8 min entered/).waitFor();
      const restored = await readTrip();
      assert.equal(restored.days[6].stops[0].arrivalTime, first.arrivalTime);
      assert.equal(
        restored.days[6].stops[1].travelFromPrevious.durationMinutes,
        8,
      );
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      console.log(
        `PASS calendar and transportation at ${width}px in ${timezoneId}`,
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
