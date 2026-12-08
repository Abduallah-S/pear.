import { describe, expect, it, vi } from 'vitest';
import { createGeoapifyDiscovery } from '../../src/lib/discovery/geoapify';
import { createVenuePhotoResolver } from '../../src/lib/discovery/venuePhotoResolver';
import type { VenuePhotoIdentity } from '../../src/lib/discovery/venuePhotoVerification';
import type { DiscoveryCacheEntry } from '../../src/lib/storage/dexieStorage';

const venue: VenuePhotoIdentity = {
  id: 'geoapify:fixture-restaurant',
  name: "Nicole's",
  category: 'Food',
  lat: 48.8566,
  lng: 2.3522,
  address: '15 rue du Canal, Paris',
};
const file = 'Restaurant Nicole exterior.jpg';
const source =
  'https://commons.wikimedia.org/wiki/File:Restaurant_Nicole_exterior.jpg';
const thumbnail =
  'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a8/Restaurant_Nicole_exterior.jpg/330px-Restaurant_Nicole_exterior.jpg';
const claim = (value: unknown) => ({
  rank: 'normal',
  mainsnak: { datavalue: { value } },
});

function entity({
  name = venue.name,
  lat = venue.lat,
  lng = venue.lng,
  type = 'Q11707',
  image = file,
  address = '15 rue du Canal',
} = {}) {
  return {
    entities: {
      Q12345: {
        id: 'Q12345',
        labels: { en: { value: name } },
        sitelinks: { enwiki: { title: venue.name } },
        claims: {
          P31: [claim({ id: type })],
          P625: [
            claim({
              latitude: lat,
              longitude: lng,
              globe: 'http://www.wikidata.org/entity/Q2',
            }),
          ],
          P18: image ? [claim(image)] : [],
          P6375: [claim({ text: address })],
        },
      },
    },
  };
}

function fileInfo({
  licenseUrl = 'https://creativecommons.org/licenses/by/4.0',
  license = 'CC BY 4.0',
  licenseTag = '',
  description = "<i>Nicole's</i>",
  category = "Category:Nicole's",
  thumb = thumbnail + '?utm_source=commons.wikimedia.org',
  restriction = '',
} = {}) {
  const metadata = {
    Artist: '<a href="javascript:alert(1)">Camille &amp; André</a>',
    Credit: 'Own work',
    ImageDescription: description,
    LicenseUrl: licenseUrl,
    LicenseShortName: license,
    License: licenseTag,
    Restrictions: restriction,
  };
  return {
    query: {
      pages: [
        {
          title: `File:${file}`,
          pageid: 100,
          categories: [{ title: category }],
          imageinfo: [
            {
              mediatype: 'BITMAP',
              mime: 'image/jpeg',
              thumbwidth: 320,
              descriptionurl: source,
              thumburl: thumb,
              metadata: [
                { name: 'Make', value: 'Canon' },
                { name: 'Model', value: 'EOS' },
                { name: 'DateTimeOriginal', value: '2017:01:02 10:00:00' },
              ],
              extmetadata: Object.fromEntries(
                Object.entries(metadata).map(([name, value]) => [
                  name,
                  { value },
                ]),
              ),
            },
          ],
        },
      ],
    },
  };
}

function depicts(...ids: string[]) {
  return {
    entities: {
      M100: {
        id: 'M100',
        statements: ids.length ? { P180: ids.map((id) => claim({ id })) } : {},
      },
    },
  };
}

function withCopyright(statements: Record<string, unknown>) {
  const media = depicts('Q12345');
  Object.assign(media.entities.M100.statements, statements);
  return media;
}

function copyrightForPart(id: string, part: string) {
  return {
    ...claim({ id }),
    qualifiers: { P518: [{ datavalue: { value: { id: part } } }] },
  };
}

const publicDomainSummary = () =>
  fileInfo({
    license: 'Public domain',
    licenseUrl: '',
    licenseTag: 'pd',
    category: 'Category:CC-BY-SA-3.0',
  });

const mixedCopyright = () =>
  withCopyright({
    P275: [claim({ id: 'Q14946043' })],
    P6216: [claim({ id: 'Q19652' }), claim({ id: 'Q50423863' })],
  });

function licensingSection(tag: string) {
  return {
    query: {
      pages: [
        {
          pageid: 100,
          revisions: [
            {
              slots: {
                main: {
                  content: `
=={{int:license-header}}==
{{Licensed-PD
|1={{PD-old-auto-expired|deathyear=1923}}
|2={{self|${tag}}}
}}
[[Category:Photographs]]
`,
                },
              },
            },
          ],
        },
      ],
    },
  };
}

function setup({
  references = { wikidata: 'Q12345' } as {
    wikidata?: string;
    wikipedia?: string;
    file?: string;
  },
  responses = [entity(), fileInfo(), depicts('Q12345')] as unknown[],
  disk = new Map<string, DiscoveryCacheEntry>(),
  isOnline = () => true,
} = {}) {
  const queue = [...responses];
  const fetcher = vi.fn<typeof fetch>(async () => {
    const next = queue.shift();
    return next instanceof Response ? next : Response.json(next);
  });
  const readHints = vi.fn(async () =>
    references ? { references } : undefined,
  );
  const writeCache = vi.fn(async (entry: DiscoveryCacheEntry) => {
    disk.set(entry.key, entry);
  });
  const resolver = createVenuePhotoResolver({
    fetcher,
    readHints,
    writeCache,
    readCache: async (key) => disk.get(key),
    spacingMs: 0,
    isOnline,
  });
  return { fetcher, readHints, writeCache, resolve: resolver.resolve, disk };
}

const signal = () => new AbortController().signal;

describe('venue photography', () => {
  it('credits the photograph’s license when the API summarizes the depicted object as public domain', async () => {
    const { resolve, fetcher, disk } = setup({
      responses: [
        entity(),
        publicDomainSummary(),
        mixedCopyright(),
        licensingSection('cc-by-sa-3.0'),
      ],
    });
    const expected = {
      kind: 'photo',
      photo: {
        author: 'Camille & André',
        sourceUrl: source,
        license: 'CC BY-SA 3.0',
        licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0/',
      },
    };
    expect(await resolve(venue, signal())).toMatchObject(expected);
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(
      new URL(String(fetcher.mock.calls[3][0])).searchParams.get('pageids'),
    ).toBe('100');
    expect(
      await setup({ disk, isOnline: () => false }).resolve(venue, signal()),
    ).toMatchObject(expected);
  });

  it('uses a corroborated license scoped to the photograph with a separate public-domain object', async () => {
    const { resolve, fetcher } = setup({
      responses: [
        entity(),
        publicDomainSummary(),
        withCopyright({
          P275: [copyrightForPart('Q14946043', 'Q51954352')],
          P6216: [
            copyrightForPart('Q19652', 'Q112134971'),
            copyrightForPart('Q50423863', 'Q51954352'),
          ],
        }),
      ],
    });
    expect(await resolve(venue, signal())).toMatchObject({
      kind: 'photo',
      photo: { license: 'CC BY-SA 3.0' },
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['contradictory photograph template', licensingSection('cc-by-4.0')],
    [
      'license outside a scoped template',
      {
        query: {
          pages: [
            {
              pageid: 100,
              revisions: [{ slots: { main: { content: '{{cc-by-sa-3.0}}' } } }],
            },
          ],
        },
      },
    ],
  ])('rejects a public-domain summary with %s', async (_, fileRevision) => {
    const { resolve } = setup({
      responses: [
        entity(),
        publicDomainSummary(),
        mixedCopyright(),
        fileRevision,
      ],
    });
    expect(await resolve(venue, signal())).toEqual({
      kind: 'missing',
      reason: 'license',
    });
  });

  it.each([
    ['Wikimedia Commons file', 'Q51954352', true],
    ['depicted object only', 'Q112134971', false],
    ['ambiguous scope', undefined, false],
  ] as const)(
    'checks whether public-domain status applies to the %s',
    async (_, part, permitted) => {
      const status = {
        ...claim({ id: 'Q19652' }),
        ...(part && {
          qualifiers: { P518: [{ datavalue: { value: { id: part } } }] },
        }),
      };
      const { resolve, fetcher } = setup({
        responses: [
          entity(),
          publicDomainSummary(),
          withCopyright({ P6216: [status] }),
        ],
      });
      const result = await resolve(venue, signal());
      expect(result).toMatchObject(
        permitted
          ? {
              kind: 'photo',
              photo: {
                license: 'Public domain',
                author: 'Camille & André',
                sourceUrl: source,
              },
            }
          : { kind: 'missing', reason: 'license' },
      );
      expect(fetcher).toHaveBeenCalledTimes(3);
    },
  );

  it('rejects a photograph subject to a stated reuse restriction', async () => {
    const { resolve, fetcher } = setup({
      responses: [
        entity(),
        fileInfo({
          license: 'Public domain',
          licenseTag: 'pd',
          licenseUrl: '',
          restriction: 'Only in the United States',
        }),
      ],
    });
    expect(await resolve(venue, signal())).toEqual({
      kind: 'missing',
      reason: 'license',
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it('verifies a direct entity and file, coalesces callers, and reuses metadata after a reload', async () => {
    const { resolve, fetcher, disk } = setup();
    const results = await Promise.all([
      resolve(venue, signal()),
      resolve(venue, signal()),
    ]);
    const photo = {
      kind: 'photo',
      photo: {
        author: 'Camille & André',
        thumbnailUrl: thumbnail,
        sourceUrl: source,
        license: 'CC BY 4.0',
      },
    };
    expect(results).toMatchObject([photo, photo]);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(
      fetcher.mock.calls.map(([url]) => new URL(String(url)).hostname),
    ).toEqual([
      'www.wikidata.org',
      'commons.wikimedia.org',
      'commons.wikimedia.org',
    ]);
    const offline = setup({ disk, isOnline: () => false });
    expect(await offline.resolve(venue, signal())).toMatchObject(photo);
    expect(offline.fetcher).not.toHaveBeenCalled();
  });

  it('accepts a direct Wikipedia article and corroborated P18 without P180', async () => {
    const { resolve, fetcher } = setup({
      references: { wikipedia: "en:Nicole's" },
      responses: [entity(), fileInfo(), depicts()],
    });
    expect(await resolve(venue, signal())).toMatchObject({ kind: 'photo' });
    const first = new URL(String(fetcher.mock.calls[0][0]));
    expect(first.searchParams.get('sites')).toBe('enwiki');
    expect(first.searchParams.get('titles')).toBe("Nicole's");
    expect(first.searchParams.has('search')).toBe(false);
  });

  it('verifies a provider-linked Commons file with one depicted venue', async () => {
    const { resolve, fetcher } = setup({
      references: { file },
      responses: [fileInfo(), depicts('Q12345'), entity({ image: '' })],
    });
    expect(await resolve(venue, signal())).toMatchObject({ kind: 'photo' });
    expect(
      fetcher.mock.calls.map(([url]) => new URL(String(url)).hostname),
    ).toEqual([
      'commons.wikimedia.org',
      'commons.wikimedia.org',
      'www.wikidata.org',
    ]);
  });

  it('requires a venue-specific entity when the provider supplies only a file', async () => {
    const { resolve, fetcher } = setup({
      references: { file },
      responses: [fileInfo(), depicts()],
    });
    expect(await resolve(venue, signal())).toEqual({
      kind: 'missing',
      reason: 'depiction',
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['similar name', entity({ name: 'Nicole' })],
    ['historical portrait subject', entity({ type: 'Q5' })],
    ['business brand', entity({ type: 'Q431289' })],
    ['different branch', entity({ lat: 48.858 })],
    ['different street number', entity({ address: '35 rue du Canal' })],
  ])('rejects %s before contacting Commons', async (_, item) => {
    const { resolve, fetcher } = setup({ responses: [item] });
    expect(await resolve(venue, signal())).toEqual({
      kind: 'missing',
      reason: 'identity',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'landmark in the UK',
      'Architecture',
      'Q12280',
      'Tower Bridge',
      51.5055,
      -0.0754,
    ],
    ['park in Japan', 'Nature', 'Q22698', 'Ueno Park', 35.7156, 139.7737],
    [
      'art museum in Spain',
      'Art',
      'Q207694',
      'Museo del Prado',
      40.4138,
      -3.6921,
    ],
    [
      'historic house museum in the US',
      'History',
      'Q2087181',
      "Merchant's House Museum",
      40.7277,
      -73.9924,
    ],
  ] as const)(
    'checks the type and coordinates of a %s',
    async (_, category, type, name, lat, lng) => {
      const { resolve } = setup({
        responses: [
          entity({ type, name, lat, lng, address: '' }),
          fileInfo(),
          depicts('Q12345'),
        ],
      });
      expect(
        await resolve(
          { ...venue, category, name, lat, lng, address: '' },
          signal(),
        ),
      ).toMatchObject({ kind: 'photo' });
    },
  );

  it.each([
    [
      'no corroboration',
      fileInfo({ description: 'Street scene', category: 'Category:Paris' }),
      depicts(),
    ],
    [
      'nearby building',
      fileInfo({
        description: "View from Nicole's",
        category: "Category:Views from Nicole's",
      }),
      depicts(),
    ],
    ['conflicting depicts', fileInfo(), depicts('Q12345', 'Q99')],
    [
      'portrait metadata',
      fileInfo({ category: 'Category:Portrait photographs' }),
      depicts('Q12345'),
    ],
    [
      'synthetic metadata',
      fileInfo({ category: 'Category:AI-generated photographs' }),
      depicts('Q12345'),
    ],
  ])('rejects %s despite a direct P18', async (_, item, media) => {
    const { resolve } = setup({ responses: [entity(), item, media] });
    expect(await resolve(venue, signal())).toEqual({
      kind: 'missing',
      reason: 'depiction',
    });
  });

  it.each([
    ['missing license', fileInfo({ licenseUrl: '' })],
    [
      'blocked reuse',
      fileInfo({ restriction: 'Freedom of panorama exception' }),
    ],
    ['mismatching license', fileInfo({ license: 'CC BY-SA 4.0' })],
  ])('rejects %s', async (_, item) => {
    const { resolve, fetcher } = setup({ responses: [entity(), item] });
    expect(await resolve(venue, signal())).toEqual({
      kind: 'missing',
      reason: 'license',
    });
    expect(await resolve(venue, signal())).toEqual({
      kind: 'missing',
      reason: 'license',
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('distinguishes no reference from no associated file', async () => {
    const missing = setup({ responses: [entity({ image: '' })] });
    expect(await missing.resolve(venue, signal())).toEqual({
      kind: 'missing',
      reason: 'no-file',
    });
    const noReference = createVenuePhotoResolver({
      readHints: async () => undefined,
      fetcher: missing.fetcher,
    });
    expect(await noReference.resolve(venue, signal())).toEqual({
      kind: 'no-reference',
    });
    expect(missing.fetcher).toHaveBeenCalledTimes(1);
  });

  it('does not persist transient errors and honors Retry-After', async () => {
    const { resolve, fetcher, writeCache } = setup({
      responses: [
        new Response(null, { status: 429, headers: { 'Retry-After': '30' } }),
        entity(),
        fileInfo(),
        depicts('Q12345'),
      ],
    });
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      expect(await resolve(venue, signal())).toEqual({ kind: 'temporary' });
      expect(await resolve(venue, signal())).toEqual({ kind: 'temporary' });
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(writeCache).not.toHaveBeenCalled();
      clock.mockReturnValue(now + 30_001);
      expect(await resolve(venue, signal())).toMatchObject({ kind: 'photo' });
    } finally {
      clock.mockRestore();
    }
  });

  it('retries incomplete API responses instead of caching a missing photo', async () => {
    const { resolve, writeCache } = setup({
      responses: [
        { entities: { Q12345: { id: 'Q12345' } } },
        entity(),
        fileInfo(),
        depicts('Q12345'),
      ],
    });
    expect(await resolve(venue, signal())).toEqual({ kind: 'temporary' });
    expect(writeCache).not.toHaveBeenCalled();
    expect(await resolve(venue, signal())).toMatchObject({ kind: 'photo' });
  });

  it('does not abort a shared venue request until the last caller leaves', async () => {
    let requestSignal: AbortSignal | null | undefined;
    const fetcher = vi.fn<typeof fetch>(async (_input, init) => {
      requestSignal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        requestSignal?.addEventListener(
          'abort',
          () => reject(requestSignal?.reason),
          { once: true },
        );
      });
    });
    const writeCache = vi.fn(async () => {});
    const { resolve } = createVenuePhotoResolver({
      fetcher,
      readHints: async () => ({ references: { wikidata: 'Q12345' } }),
      writeCache,
    });
    const first = new AbortController();
    const second = new AbortController();
    const firstResult = resolve(venue, first.signal);
    const secondResult = resolve(venue, second.signal);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    first.abort();
    expect(await firstResult).toEqual({ kind: 'aborted' });
    expect(requestSignal?.aborted).toBe(false);
    second.abort();
    expect(await secondResult).toEqual({ kind: 'aborted' });
    expect(requestSignal?.aborted).toBe(true);
    expect(writeCache).not.toHaveBeenCalled();
  });

  it('reads Places and already cached Details media without adding Geoapify requests', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const details = new URL(String(input)).pathname.endsWith('place-details');
      return Response.json({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [venue.lng, venue.lat] },
            properties: {
              place_id: 'fixture-restaurant',
              name: venue.name,
              categories: ['catering.restaurant'],
              ...(details
                ? {
                    feature_type: 'details',
                    opening_hours: 'Mo-Su 10:00-20:00',
                    wiki_and_media: {
                      wikidata: 'Q12345',
                      wikipedia: "en:Nicole's",
                    },
                  }
                : {
                    datasource: { raw: { wikidata: 'Q12345' } },
                  }),
            },
          },
        ],
      });
    });
    const proof = createGeoapifyDiscovery({ apiKey: 'fixture', fetcher });
    expect(
      await proof.readCachedVenuePhotoHints('fixture-restaurant', signal()),
    ).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
    await proof.searchNearby({
      category: 'Food',
      area: { kind: 'radius', center: venue, radiusMeters: 500 },
    });
    expect(
      await proof.readCachedVenuePhotoHints('fixture-restaurant', signal()),
    ).toMatchObject({ references: { wikidata: 'Q12345' } });
    expect(fetcher).toHaveBeenCalledTimes(1);
    await proof.placeHours('fixture-restaurant');
    expect(
      await proof.readCachedVenuePhotoHints('fixture-restaurant', signal()),
    ).toMatchObject({
      references: { wikidata: 'Q12345', wikipedia: "en:Nicole's" },
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])(
    'requires corroboration for a coordinate Details result (matching address: %s)',
    async (match) => {
      const fetcher = vi.fn<typeof fetch>(async () =>
        Response.json({
          type: 'FeatureCollection',
          features: [
            {
              properties: {
                feature_type: 'details',
                name: venue.name,
                housenumber: match ? '15' : '16',
                street: 'rue du Canal',
                wiki_and_media: { wikidata: 'Q12345' },
              },
            },
          ],
        }),
      );
      const discovery = createGeoapifyDiscovery({ apiKey: 'fixture', fetcher });
      const curated = { ...venue, id: 'curated-restaurant' };
      const result = await discovery.lookupVenuePhotoHints(curated, signal());
      expect(result).toEqual({
        kind: 'details',
        hints: match
          ? {
              references: {
                wikidata: 'Q12345',
                wikipedia: undefined,
                file: undefined,
              },
              osm: undefined,
              countryCode: undefined,
            }
          : undefined,
      });
      const query = new URL(String(fetcher.mock.calls[0][0])).searchParams;
      expect(query.get('lat')).toBe(String(venue.lat));
      expect(query.get('lon')).toBe(String(venue.lng));
      expect(query.has('id')).toBe(false);
      await discovery.lookupVenuePhotoHints(curated, signal());
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ['Q12345', 'Q12345', 'photo'],
    ['Q999', 'Q12345', 'no-file'],
    ['Q12345', 'Q999', 'depiction'],
  ])(
    'uses a tagged article only with the matching entity and file depiction (%s, %s)',
    async (articleEntity, depicted, outcome) => {
      const responses = [
        entity({ image: '' }),
        {
          query: {
            pages: [
              {
                title: venue.name,
                pageimage: file,
                pageprops: { wikibase_item: articleEntity },
              },
            ],
          },
        },
        fileInfo(),
        depicts(depicted),
      ];
      const fetcher = vi.fn<typeof fetch>(async () =>
        Response.json(responses.shift()),
      );
      const lookupDetails =
        vi.fn<
          ReturnType<typeof createGeoapifyDiscovery>['lookupVenuePhotoHints']
        >();
      lookupDetails.mockResolvedValue({
        kind: 'details',
        hints: {
          references: { wikidata: 'Q12345', wikipedia: `en:${venue.name}` },
        },
      });
      const { resolve } = createVenuePhotoResolver({
        fetcher,
        readHints: async () => undefined,
        readCache: async () => undefined,
        writeCache: async () => {},
        spacingMs: 0,
        enrichment: { lookupDetails },
      });
      const result = await resolve(
        { ...venue, id: 'curated-restaurant' },
        signal(),
      );
      if (outcome === 'photo')
        expect(result).toMatchObject({
          kind: 'photo',
          photo: { sourceUrl: source, license: 'CC BY 4.0' },
        });
      else expect(result).toEqual({ kind: 'missing', reason: outcome });
      expect(lookupDetails).toHaveBeenCalledTimes(1);
      const article = new URL(String(fetcher.mock.calls[1][0]));
      expect(article.hostname).toBe('en.wikipedia.org');
      expect(article.searchParams.get('titles')).toBe(venue.name);
      expect(article.searchParams.has('generator')).toBe(false);
    },
  );

  const searchPage = (title: string, id: string) => ({
    title,
    pageprops: { wikibase_item: id },
  });

  function searchSetup(
    pages: ReturnType<typeof searchPage>[],
    ...responses: unknown[]
  ) {
    const disk = new Map<string, DiscoveryCacheEntry>();
    const queue = [{ query: { pages } }, ...responses];
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json(queue.shift()),
    );
    const options = {
      fetcher,
      readHints: async () => undefined,
      readCache: async (key: string) => disk.get(key),
      writeCache: async (entry: DiscoveryCacheEntry) => {
        disk.set(entry.key, entry);
      },
      spacingMs: 0,
      wikipediaSearch: { language: 'en', city: 'Paris' } as const,
    };
    return {
      fetcher,
      disk,
      options,
      resolve: createVenuePhotoResolver(options).resolve,
    };
  }

  it('coalesces opt-in article searches and caches only a verified photo for display', async () => {
    const { fetcher, resolve, disk, options } = searchSetup(
      [searchPage(venue.name, 'Q12345')],
      entity(),
      fileInfo(),
      depicts('Q12345'),
    );
    const [first, second] = await Promise.all([
      resolve(venue, signal()),
      resolve(venue, signal()),
    ]);
    expect(first).toMatchObject({
      kind: 'photo',
      photo: { sourceUrl: source, license: 'CC BY 4.0' },
    });
    expect(second).toEqual(first);
    const query = new URL(String(fetcher.mock.calls[0][0])).searchParams;
    expect(query.get('gsrsearch')).toBe("Nicole's Paris");
    expect(query.get('gsrlimit')).toBe('3');
    expect(fetcher).toHaveBeenCalledTimes(4);
    expect(
      [...disk.keys()].some((key) => key.startsWith('venue-photo:search:')),
    ).toBe(true);
    expect(
      await createVenuePhotoResolver({
        ...options,
        wikipediaSearch: undefined,
      }).resolve(venue, signal()),
    ).toEqual(first);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['historical portrait subject with the exact name', entity({ type: 'Q5' })],
    ['partial title match', entity({ name: 'Nicole' })],
    [
      'different branch with the exact name',
      entity({ address: '35 rue du Canal' }),
    ],
  ])(
    'rejects a search result for Nicole’s with a %s before contacting Commons',
    async (_, candidate) => {
      const { fetcher, resolve } = searchSetup(
        [searchPage(venue.name, 'Q12345')],
        candidate,
      );
      expect(await resolve(venue, signal())).toEqual({
        kind: 'missing',
        reason: 'identity',
      });
      expect(fetcher).toHaveBeenCalledTimes(2);
    },
  );

  it('rejects two independently plausible search results without checking either image', async () => {
    const first = entity().entities.Q12345;
    const branchTitle = "Nicole's (Paris)";
    const second = {
      ...first,
      id: 'Q67890',
      sitelinks: { enwiki: { title: branchTitle } },
    };
    const { resolve, fetcher } = searchSetup(
      [searchPage(venue.name, 'Q12345'), searchPage(branchTitle, 'Q67890')],
      { entities: { Q12345: first, Q67890: second } },
    );
    expect(await resolve(venue, signal())).toEqual({
      kind: 'missing',
      reason: 'identity',
    });
    const query = new URL(String(fetcher.mock.calls[1][0])).searchParams;
    expect(query.get('ids')).toBe('Q12345|Q67890');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('rejects a historical portrait even when the search found the correct venue', async () => {
    const { resolve } = searchSetup(
      [searchPage(venue.name, 'Q12345')],
      entity(),
      fileInfo({
        description: 'Historical portrait of Nicole',
        category: 'Category:Portrait photographs',
      }),
      depicts('Q12345'),
    );
    expect(await resolve(venue, signal())).toEqual({
      kind: 'missing',
      reason: 'depiction',
    });
  });
});
