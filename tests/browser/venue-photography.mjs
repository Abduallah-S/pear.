import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const venue = {
  id: 'geoapify:d3a-museum',
  name: "Merchant's House Museum",
  category: 'History',
  address: '29 East 4th Street, New York',
  lat: 40.727667,
  lng: -73.992361,
};
const file = "Merchant's House Museum (48072654706).jpg";
const thumbPath =
  '/wikipedia/commons/thumb/f/f7/Merchant%27s_House_Museum_%2848072654706%29.jpg/330px-Merchant%27s_House_Museum_%2848072654706%29.jpg';
const claim = (value) => ({
  rank: 'normal',
  mainsnak: { datavalue: { value } },
});

async function sampleData(sampleDir) {
  const read = async (kind, fallback) =>
    sampleDir
      ? JSON.parse(
          await readFile(join(sampleDir, `merchants-${kind}.json`), 'utf8'),
        )
      : fallback;
  const author = sampleDir
    ? 'Ajay Suresh from New York, NY, USA'
    : 'Mock photo author';
  const entity = await read('entity', {
    entities: {
      Q3306353: {
        id: 'Q3306353',
        labels: { en: { value: venue.name } },
        sitelinks: { enwiki: { title: venue.name } },
        claims: {
          P31: [claim({ id: 'Q2087181' })],
          P625: [
            claim({
              latitude: venue.lat,
              longitude: venue.lng,
              globe: 'http://www.wikidata.org/entity/Q2',
            }),
          ],
          P18: [claim(file)],
        },
      },
    },
  });
  const fileInfo = await read('file', {
    query: {
      pages: [
        {
          title: `File:${file}`,
          pageid: 79739231,
          categories: [{ title: `Category:${venue.name}` }],
          imageinfo: [
            {
              mediatype: 'BITMAP',
              mime: 'image/jpeg',
              thumbwidth: 320,
              descriptionurl:
                'https://commons.wikimedia.org/wiki/File:Merchant%27s_House_Museum_(48072654706).jpg',
              thumburl: `https://thumb.wikimedia.org${thumbPath}`,
              metadata: [
                { name: 'Make', value: 'Canon' },
                { name: 'Model', value: 'EOS' },
                { name: 'DateTimeOriginal', value: '2019:06:15 19:22:09' },
              ],
              extmetadata: {
                Artist: { value: author },
                LicenseShortName: { value: 'CC BY 2.0' },
                LicenseUrl: {
                  value: 'https://creativecommons.org/licenses/by/2.0',
                },
              },
            },
          ],
        },
      ],
    },
  });
  const depicts = await read('depicts', {
    entities: { M79739231: { id: 'M79739231', statements: {} } },
  });
  const pixels = sampleDir
    ? await readFile(join(sampleDir, 'merchants-thumb.jpg'))
    : Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
        'base64',
      );
  return { author, entity, fileInfo, depicts, pixels };
}

export async function exerciseVenuePhotography(
  base,
  nycTrip,
  newSession,
  review,
) {
  const sampleDir = process.env.PEAR_D3A_SAMPLE_DIR;
  const { author, entity, fileInfo, depicts, pixels } =
    await sampleData(sampleDir);
  const seed = structuredClone(nycTrip);
  for (const day of seed.days) {
    const first = day.stops[0];
    first.venueId = venue.id;
    first.venue = { ...first.venue, ...venue };
  }

  const requests = [];
  let release;
  let sawLookup;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const firstLookup = new Promise((resolve) => {
    sawLookup = resolve;
  });
  let breakThumbnail = false;
  const photoRoute = async (url, route) => {
    if (url.hostname === 'thumb.wikimedia.org' && url.pathname === thumbPath) {
      return breakThumbnail
        ? route.fulfill({ status: 404 })
        : route.fulfill({
            body: pixels,
            contentType: sampleDir ? 'image/jpeg' : 'image/png',
          });
    }
    if (!['www.wikidata.org', 'commons.wikimedia.org'].includes(url.hostname))
      return route.abort();
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
    };
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers });
    requests.push(url);
    sawLookup();
    await pending;
    return route.fulfill({
      headers,
      json:
        url.hostname === 'www.wikidata.org'
          ? entity
          : url.searchParams.get('ids')
            ? depicts
            : fileInfo,
    });
  };

  const {
    context,
    page,
    requests: geoapify,
    errors,
  } = await newSession(base, 390, { seed, photoRoute });
  try {
    const resume = page.getByRole('button', { name: 'Resume trip' });
    await resume.waitFor();
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('PearDB');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const db = open.result;
            const transaction = db.transaction('discoveryCache', 'readwrite');
            transaction.objectStore('discoveryCache').put({
              key: 'venue-photo:places:d3a-museum',
              expiresAt: Date.now() + 60_000,
              payload: {
                references: { wikipedia: "en:Merchant's House Museum" },
              },
            });
            transaction.oncomplete = () => {
              db.close();
              resolve();
            };
            transaction.onerror = () => {
              db.close();
              reject(transaction.error);
            };
          };
        }),
    );
    await resume.click();
    const card = page.getByRole('article', {
      name: `Stop 1: ${venue.name}`,
      exact: true,
    });
    const fallback = card.locator('.venue-media svg');
    const img = card.getByRole('img', { name: venue.name });
    const credits = card.getByRole('button', {
      name: `Photo credits for ${venue.name}`,
    });
    await card.scrollIntoViewIfNeeded();
    await fallback.waitFor();
    const before = await card.locator('.venue-media').boundingBox();
    await Promise.race([
      firstLookup,
      page.waitForFunction(() => false, null, { timeout: 5000 }),
    ]);
    assert.equal(requests.length, 1);
    assert.equal(await card.locator('img').count(), 0);
    release();
    await img.waitFor();
    const after = await card.locator('.venue-media').boundingBox();
    assert.deepEqual(
      [before.width, before.height],
      [after.width, after.height],
    );
    assert.equal(requests.length, 3);
    assert.deepEqual(geoapify, []);
    await credits.focus();
    await page.keyboard.press('Enter');
    const popover = card.getByRole('region', {
      name: `Photo credits for ${venue.name}`,
    });
    await popover.getByText(author).waitFor();
    assert.equal(
      await popover
        .getByRole('link', { name: 'CC BY 2.0' })
        .getAttribute('href'),
      'https://creativecommons.org/licenses/by/2.0',
    );
    await page.screenshot({
      path: join(review, 'd3a-photo-credits-mobile.png'),
    });
    await page.setViewportSize({ width: 1440, height: 980 });
    await page.screenshot({
      path: join(review, 'd4-photo-credits-desktop.png'),
    });
    await page.setViewportSize({ width: 390, height: 900 });
    await page.keyboard.press('Escape');
    await popover.waitFor({ state: 'hidden' });
    await credits.blur();
    await card.screenshot({ path: join(review, 'd3a-venue-photo-card.png') });
    await page.getByRole('button', { name: /^Day 2\b/ }).click();
    await card.scrollIntoViewIfNeeded();
    await img.waitFor();
    assert.equal(requests.length, 3);

    breakThumbnail = true;
    await page.reload();
    const failed = page.waitForResponse(
      (response) =>
        response.url().startsWith('https://thumb.wikimedia.org/') &&
        response.status() === 404,
    );
    await resume.click();
    await card.scrollIntoViewIfNeeded();
    await failed;
    await card.locator('.venue-media img').waitFor({ state: 'detached' });
    await fallback.waitFor();
    assert.equal(await credits.count(), 0);
    assert.equal(requests.length, 3);
    assert.deepEqual(geoapify, []);
    assert.deepEqual(errors, []);
    console.log(
      'PASS venue photo and credits, stable media slot, warm day switching, thumbnail failure, and zero Geoapify calls',
    );
  } finally {
    release();
    await context.close();
  }
}
