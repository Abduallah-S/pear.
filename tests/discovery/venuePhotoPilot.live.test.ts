import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import { record } from '../../src/lib/discovery/venuePhotoEvidence';
import { createVenuePhotoResolver } from '../../src/lib/discovery/venuePhotoResolver';
import type { VenuePhotoIdentity } from '../../src/lib/discovery/venuePhotoVerification';

const searchOnly = process.env.PEAR_D41_WIKIMEDIA_PILOT === '1';
const run =
  searchOnly || process.env.PEAR_D4_PHOTO_PILOT === '1' ? it : it.skip;

run(
  'audits Derek’s retrieval under the selected live budget',
  async () => {
    const apiKey = searchOnly
      ? undefined
      : import.meta.env.VITE_GEOAPIFY_API_KEY?.trim();
    const capturePath = process.env.PEAR_D4_PARIS_ID_EXPORT;
    const output = process.env.PEAR_D4_PHOTO_OUTPUT;
    if ((!searchOnly && !apiKey) || !capturePath || !output)
      throw new Error(
        'Configure Geoapify, the Paris ID export, and a pilot output directory.',
      );

    const capture = JSON.parse(await readFile(capturePath, 'utf8')) as {
      records: {
        payload: {
          features?: {
            geometry?: { coordinates?: [number, number] };
            properties: {
              name?: string;
              place_id?: string;
              formatted?: string;
            };
          }[];
        };
      }[];
    };
    const parisFeatures = capture.records.flatMap(
      ({ payload }) => payload?.features ?? [],
    );
    const parisTargets: Array<[string, VenuePhotoIdentity['category']]> = [
      ['Fluctuart', 'Art'],
      ['Jardin des Tuileries', 'Nature'],
      ["Musée d'Orsay", 'Art'],
      ['Tour Eiffel', 'Architecture'],
    ];
    const paris = parisTargets
      .filter(
        ([name]) =>
          !searchOnly || name === 'Fluctuart' || name === "Musée d'Orsay",
      )
      .flatMap(([name, category]) => {
        const match = parisFeatures.find(
          ({ properties, geometry }) =>
            properties?.name === name &&
            Boolean(geometry?.coordinates) &&
            /^[0-9a-f]{30,}$/i.test(properties.place_id ?? ''),
        );
        const coordinates = match?.geometry?.coordinates;
        const id = match?.properties.place_id;
        return coordinates && id
          ? [
              {
                id: `geoapify:${id}`,
                name,
                category,
                lat: coordinates[1],
                lng: coordinates[0],
                address: match.properties.formatted,
              },
            ]
          : [];
      });
    const catalog = JSON.parse(
      await readFile('public/data/nyc_venues.json', 'utf8'),
    ) as VenuePhotoIdentity[];
    const curated = ['katz-deli', 'chelsea-market'].flatMap((id) =>
      catalog.filter((venue) => venue.id === id),
    );
    expect(paris.length).toBeGreaterThan(0);
    expect(curated.length).toBeGreaterThan(0);
    if (searchOnly) expect(paris.length + curated.length).toBe(4);
    await mkdir(output, { recursive: true });
    await writeFile(join(output, 'started'), 'D4 pilot started\n', {
      flag: 'wx',
    });

    const counts = { details: 0, coordinates: 0, wikimedia: 0, thumbnails: 0 };
    let backoff = false;
    const boundedFetch: typeof fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (backoff) throw new Error('Provider backoff');
      if (
        url.hostname === 'api.geoapify.com' &&
        url.pathname === '/v2/place-details'
      ) {
        if (searchOnly)
          throw new Error('Geoapify is disabled for the Wikimedia pilot');
        const coordinate = url.searchParams.has('lat');
        if (counts.details >= 6 || (coordinate && counts.coordinates >= 2))
          throw new Error('Details budget exhausted');
        counts.details++;
        if (coordinate) counts.coordinates++;
      } else if (
        url.pathname === '/w/api.php' &&
        (url.hostname === 'www.wikidata.org' ||
          url.hostname === 'commons.wikimedia.org' ||
          /^[a-z][a-z0-9-]{1,11}\.wikipedia\.org$/.test(url.hostname))
      ) {
        if (counts.wikimedia >= (searchOnly ? 24 : 30))
          throw new Error('Wikimedia budget exhausted');
        counts.wikimedia++;
      } else if (
        url.hostname === 'thumb.wikimedia.org' ||
        url.hostname === 'upload.wikimedia.org'
      ) {
        if (counts.thumbnails >= 6)
          throw new Error('Thumbnail budget exhausted');
        counts.thumbnails++;
      } else {
        throw new Error('Unapproved pilot endpoint');
      }
      const response = await fetch(url, { ...init, redirect: 'error' });
      if (response.status === 429 || response.headers.has('retry-after'))
        backoff = true;
      if (url.pathname === '/w/api.php' && response.ok) {
        const body: unknown = await response
          .clone()
          .json()
          .catch(() => null);
        const code = record(record(body)?.error)?.code;
        if (
          code === 'maxlag' ||
          code === 'ratelimited' ||
          code === 'cirrussearch-too-busy-error'
        )
          backoff = true;
      }
      return response;
    };

    const discovery = searchOnly
      ? undefined
      : createGeoapifyDiscovery({
          apiKey,
          fetcher: boundedFetch,
        });
    const report = [];
    for (const [index, venue] of [...curated, ...paris].entries()) {
      if (backoff) break;
      const stages: string[] = [];
      const before = { ...counts };
      const isParis = index >= curated.length;
      const resolver = createVenuePhotoResolver({
        fetcher: boundedFetch,
        readHints: async () => undefined,
        readCache: async () => undefined,
        writeCache: async () => {},
        wikipediaSearch: searchOnly
          ? {
              city: isParis ? 'Paris' : 'New York City',
              language: isParis ? 'fr' : 'en',
              observe: (stage) => stages.push(stage),
            }
          : undefined,
        enrichment: discovery && {
          observe(stage) {
            stages.push(stage);
          },
          async lookupDetails(identity, signal) {
            const result = await discovery.lookupVenuePhotoHints(
              identity,
              signal,
              (event) => stages.push(event),
            );
            if (result.kind === 'rate-limited') backoff = true;
            return result;
          },
        },
      });
      const result = await resolver.resolve(venue, AbortSignal.timeout(30_000));
      let thumbnail: string | undefined;
      if (result.kind === 'photo' && !backoff) {
        try {
          const response = await boundedFetch(result.photo.thumbnailUrl, {
            signal: AbortSignal.timeout(8_000),
          });
          if (
            response.ok &&
            /^image\/(jpeg|png|webp)\b/i.test(
              response.headers.get('content-type') ?? '',
            )
          ) {
            const name = `photo-${index + 1}.image`;
            await writeFile(
              join(output, name),
              new Uint8Array(await response.arrayBuffer()),
            );
            thumbnail = name;
          }
        } catch {
          stages.push('thumbnail-failure');
        }
      }
      report.push({
        venue: venue.name,
        category: venue.category,
        stages,
        requests: {
          details: counts.details - before.details,
          wikimedia: counts.wikimedia - before.wikimedia,
          thumbnails: counts.thumbnails - before.thumbnails,
        },
        outcome: result.kind === 'missing' ? result.reason : result.kind,
        ...(result.kind === 'photo' && { photo: result.photo, thumbnail }),
      });
      await writeFile(
        join(output, 'report.json'),
        JSON.stringify(
          {
            counts,
            backoff,
            estimatedCredits: counts.details,
            conservativeCredits: 2 * counts.details,
            report,
          },
          null,
          2,
        ),
      );
    }
  },
  210_000,
);
