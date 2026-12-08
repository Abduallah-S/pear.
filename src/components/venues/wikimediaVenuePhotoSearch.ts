import { calculateDistanceMiles } from '../../engine/haversine';
import { commonsPhotoLicense } from '../../lib/discovery/commonsPhotoLicense';
import { isCoordinate } from '../../lib/discovery/nearbyArea';
import {
  subscribeToLookup,
  type PendingLookup,
} from '../../lib/discovery/pendingLookup';
import {
  commonsFile,
  entityId,
  record,
  text,
} from '../../lib/discovery/venuePhotoEvidence';
import {
  readCommonsDepiction,
  readCommonsPhoto,
  readCommonsStatements,
  readVerifiedVenuePhoto,
  type VenuePhotoIdentity,
  type VerifiedVenuePhoto,
} from '../../lib/discovery/venuePhotoVerification';
import {
  PHOTO_CACHE_PREFIX,
  readDiscoveryCache,
  writeDiscoveryCache,
} from '../../lib/storage/dexieStorage';

const agent = 'Pear Travel Planner/1.0 (https://github.com/elginator/pear)';
const day = 86_400_000;
let queue = Promise.resolve();
let nextRequestAt = 0;
let retryAt = 0;
const pending = new Map<
  string,
  PendingLookup<VerifiedVenuePhoto | undefined>
>();

function request(
  host: 'en.wikipedia.org' | 'commons.wikimedia.org',
  params: Record<string, string>,
  signal: AbortSignal,
) {
  const result = queue.then(async () => {
    if (signal.aborted || Date.now() < retryAt) return;
    const delay = nextRequestAt - Date.now();
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    if (signal.aborted) return;
    nextRequestAt = Date.now() + 1000;

    const query = new URLSearchParams({
      origin: '*',
      format: 'json',
      formatversion: '2',
      maxlag: '5',
      ...params,
    });
    try {
      const response = await fetch(`https://${host}/w/api.php?${query}`, {
        credentials: 'omit',
        redirect: 'error',
        headers: { 'Api-User-Agent': agent },
        signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
      });
      const body = record(await response.json().catch(() => undefined));
      const error = record(body?.error)?.code;
      const retryAfter = response.headers.get('Retry-After');
      if (
        response.status === 429 ||
        retryAfter ||
        error === 'maxlag' ||
        error === 'ratelimited' ||
        error === 'cirrussearch-too-busy-error'
      ) {
        const retryTime =
          retryAfter &&
          (/^\d+$/.test(retryAfter)
            ? Date.now() + Number(retryAfter) * 1000
            : Date.parse(retryAfter));
        retryAt = Math.max(Date.now() + 60_000, Number(retryTime) || 0);
        return;
      }
      if (response.ok && !error && !signal.aborted) return body;
    } catch {
      // A thumbnail is optional when the provider is unreachable.
    }
  });
  queue = result.then(() => undefined);
  return result;
}

function pages(payload: unknown) {
  const rows = record(record(payload)?.query)?.pages;
  return Array.isArray(rows)
    ? (rows as unknown[]).flatMap((row) => {
        const page = record(row);
        return page ? [page] : [];
      })
    : [];
}

function articleVenue(payload: unknown, venue: VenuePhotoIdentity) {
  const rows = pages(payload);
  if (rows.length !== 1) return;
  const article = rows[0];
  if (article.ns !== 0) return;
  const redirects = record(record(payload)?.query)?.redirects;
  if (
    Array.isArray(redirects) &&
    redirects.some((entry: unknown) => record(entry)?.tofragment)
  )
    return;
  const props = record(article.pageprops);
  const item = entityId(props?.wikibase_item);
  const coords = Array.isArray(article.coordinates)
    ? article.coordinates.map(record)
    : [];
  const primary = coords.filter(
    (point) => point?.primary === true && point.globe === 'earth',
  );
  if (
    primary.length !== 1 ||
    !item ||
    !props ||
    Object.hasOwn(props, 'disambiguation')
  )
    return;
  const { lat, lon } = primary[0] ?? {};
  if (
    typeof lat !== 'number' ||
    typeof lon !== 'number' ||
    !isCoordinate(lat, lon) ||
    calculateDistanceMiles(venue, { lat, lng: lon }) * 1609.344 > 100
  )
    return;
  return { item, lead: commonsFile(article.pageimage, true) };
}

function commonsCandidate(page: Record<string, unknown>) {
  const file = commonsFile(page.title);
  if (!file || /\b(?:former foundations?|scale model|demolition)\b/i.test(file))
    return;
  const images = page.imageinfo;
  const info = Array.isArray(images) ? record(images[0]) : undefined;
  const fields = record(info?.extmetadata);
  const license = text(record(fields?.LicenseUrl)?.value)?.match(
    /^https?:\/\/creativecommons\.org\/(licenses\/by(?:-sa)?\/(?:2\.0|2\.5|3\.0|4\.0)|publicdomain\/zero\/1\.0)\/?(?:deed\.[a-z-]+)?$/i,
  );
  if (!license) return readCommonsPhoto({ query: { pages: [page] } }, file);

  const shortName = text(record(fields?.LicenseShortName)?.value);
  const normalized = {
    ...fields,
    LicenseUrl: {
      value: `https://creativecommons.org/${license[1].toLowerCase()}/`,
    },
    LicenseShortName: {
      value:
        license[1].startsWith('publicdomain/zero/') && shortName === 'CC0'
          ? 'CC0 1.0'
          : shortName,
    },
  };
  return readCommonsPhoto(
    {
      query: {
        pages: [{ ...page, imageinfo: [{ ...info, extmetadata: normalized }] }],
      },
    },
    file,
  );
}

const imageInfo = {
  action: 'query',
  prop: 'imageinfo|categories',
  iiprop: 'url|mime|mediatype|metadata|extmetadata',
  iiurlwidth: '320',
  cllimit: 'max',
};

async function verifyPhotos(
  payload: unknown,
  item: string,
  signal: AbortSignal,
) {
  if (record(record(payload)?.continue)?.clcontinue) return;
  const ranked = pages(payload).sort(
    (first, second) => Number(first.index ?? 0) - Number(second.index ?? 0),
  );
  const candidates = ranked.flatMap((page) => {
    const photo = commonsCandidate(page);
    return photo?.kind === 'candidate' ? [photo] : [];
  });
  if (!candidates.length) return;

  const metadata = await request(
    'commons.wikimedia.org',
    {
      action: 'wbgetentities',
      ids: candidates.map(({ pageId }) => `M${pageId}`).join('|'),
    },
    signal,
  );
  const entities = record(metadata?.entities);
  for (const candidate of candidates) {
    const key = `M${candidate.pageId}`;
    const entity = entities?.[key];
    if (!entity) continue;
    const single = { entities: { [key]: entity } };
    const depiction = readCommonsDepiction(single, candidate.pageId);
    if (depiction.kind !== 'depicts' || depiction.id !== item) continue;

    const license = commonsPhotoLicense(
      candidate.licenseSummary,
      readCommonsStatements(single, candidate.pageId),
      candidate.fileCategories,
    );
    if (license && !('scopedTag' in license))
      return { ...candidate.photo, ...license };
  }
}

function cacheKey({ name, lat, lng }: VenuePhotoIdentity) {
  return `${PHOTO_CACHE_PREFIX}alternate:${JSON.stringify([name, lat, lng])}`;
}

export async function readCachedWikimediaVenuePhoto(venue: VenuePhotoIdentity) {
  return readVerifiedVenuePhoto(
    (await readDiscoveryCache(cacheKey(venue)))?.payload,
  );
}

async function searchVenuePhoto(
  venue: VenuePhotoIdentity,
  signal: AbortSignal,
) {
  const { name } = venue;

  // Resolve the venue's own article title (including redirects) and its primary
  // coordinates before looking for files depicting that article's Wikidata item.
  const article = await request(
    'en.wikipedia.org',
    {
      action: 'query',
      titles: name,
      redirects: '1',
      prop: 'coordinates|pageprops|pageimages',
      ppprop: 'wikibase_item|disambiguation',
      piprop: 'name',
      pilicense: 'free',
    },
    signal,
  );
  const place = articleVenue(article, venue);
  if (!place) return;

  const phrase = name.replaceAll('’', "'").replace(/["\\]/g, ' ').trim();
  const selected = await request(
    'commons.wikimedia.org',
    {
      ...imageInfo,
      generator: 'search',
      gsrnamespace: '6',
      gsrlimit: '10',
      gsrsearch: `haswbstatement:P180=${place.item} filetype:bitmap "${phrase}"`,
    },
    signal,
  );
  let result = await verifyPhotos(selected, place.item, signal);
  if (
    !result &&
    place.lead &&
    !pages(selected).some((page) => commonsFile(page.title) === place.lead)
  ) {
    const lead = await request(
      'commons.wikimedia.org',
      { ...imageInfo, titles: `File:${place.lead}` },
      signal,
    );
    result = await verifyPhotos(lead, place.item, signal);
  }
  if (result && !signal.aborted) {
    void writeDiscoveryCache({
      key: cacheKey(venue),
      expiresAt: Date.now() + 7 * day,
      payload: result,
    });
    return result;
  }
}

export async function findWikimediaVenuePhoto(
  venue: VenuePhotoIdentity,
  signal: AbortSignal,
) {
  const { name } = venue;
  if (
    signal.aborted ||
    !name.trim() ||
    name.length > 120 ||
    /[#|\p{Cc}]/u.test(name)
  )
    return;

  const key = cacheKey(venue);
  let lookup = pending.get(key);
  const remove = () => {
    if (pending.get(key) === lookup) pending.delete(key);
  };
  if (!lookup) {
    const controller = new AbortController();
    lookup = {
      controller,
      subscribers: 0,
      result: searchVenuePhoto(venue, controller.signal).finally(remove),
    };
    pending.set(key, lookup);
  }
  const photo = await subscribeToLookup(lookup, remove, signal);
  return photo && 'thumbnailUrl' in photo ? photo : undefined;
}
