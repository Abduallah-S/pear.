import { calculateDistanceMiles } from '../../engine/haversine';
import type { Venue } from '../../types/trip';
import { licenseFromUrl } from './commonsPhotoLicense';
import { isCoordinate } from './nearbyArea';
import {
  commonsFile,
  entityId,
  record,
  text,
  wikipediaReference,
} from './venuePhotoEvidence';
import type { VenuePhotoReferences } from './venuePhotoEvidence';

export type VenuePhotoIdentity = Pick<
  Venue,
  'id' | 'name' | 'address' | 'lat' | 'lng' | 'category'
>;

export interface VerifiedVenuePhoto {
  file: string;
  sourceUrl: string;
  thumbnailUrl: string;
  author: string;
  attribution?: string;
  license: string;
  licenseUrl: string;
}

const venueTypes: Record<Venue['category'], readonly string[]> = {
  Architecture: [
    'Q41176', // building
    'Q12518', // tower
    'Q11303', // skyscraper
    'Q12280', // bridge
    'Q44539', // temple
    'Q16970', // church building
    'Q2977', // cathedral
    'Q16560', // palace
    'Q23413', // castle
    'Q4989906', // monument
    'Q811979', // architectural structure
    'Q1440300', // observation tower
    'Q1440476', // lattice tower
    'Q2319498', // architectural landmark
  ],
  History: ['Q33506', 'Q4989906', 'Q23413', 'Q16560', 'Q839954', 'Q2087181'], // museum, monument, castle, palace, archaeological site, historic house museum
  Art: ['Q33506', 'Q207694', 'Q1007870', 'Q18918145'], // museum, art museum, gallery, art gallery
  Nature: [
    'Q22698',
    'Q1107656',
    'Q34627',
    'Q167346',
    'Q9259',
    'Q23397',
    'Q8502',
  ], // park, garden, botanical garden, national park, site of a zoo, lake, mountain
  Food: ['Q11707', 'Q30022', 'Q188025', 'Q15243209'], // restaurant, café, coffeehouse, restaurant building
  Nightlife: ['Q187456', 'Q5307737', 'Q622425', 'Q153562'], // bar, nightclub, pub, jazz club
};

function comparable(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

function plainText(value: unknown) {
  const source = text(value);
  if (!source) return;
  return (
    source
      .replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, '')
      .replace(/<[^>]*>/g, ' ')
      .replace(
        /&(#(?:x[\da-f]+|\d+)|amp|quot|apos|nbsp|lt|gt);/gi,
        (entity: string, token: string) => {
          const named = {
            amp: '&',
            quot: '"',
            apos: "'",
            nbsp: ' ',
            lt: '<',
            gt: '>',
          };
          if (Object.hasOwn(named, token))
            return named[token as keyof typeof named];
          if (token[0] !== '#') return entity;
          const code = /^#x/i.test(token)
            ? Number.parseInt(token.slice(2), 16)
            : Number(token.slice(1));
          return code > 31 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : ' ';
        },
      )
      .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim() || undefined
  );
}

function oneEntity(payload: unknown) {
  const entities = record(record(payload)?.entities);
  const rows = entities && Object.values(entities);
  return rows?.length === 1 ? record(rows[0]) : undefined;
}

function values(claims: Record<string, unknown>, property: string) {
  const statements = claims[property];
  if (!Array.isArray(statements)) return [];
  const active = (statements as unknown[])
    .map(record)
    .filter((entry) => entry && entry.rank !== 'deprecated');
  const preferred = active.filter((entry) => entry?.rank === 'preferred');
  return (preferred.length ? preferred : active).map(
    (entry) => record(record(entry?.mainsnak)?.datavalue)?.value,
  );
}

function localizedValues(valuesByLanguage: unknown) {
  return Object.values(record(valuesByLanguage) ?? {}).flatMap((entry) =>
    Array.isArray(entry)
      ? entry.map((alias: unknown) => text(record(alias)?.value))
      : [text(record(entry)?.value)],
  );
}

function hasNearbyCoordinates(
  claims: Record<string, unknown>,
  venue: VenuePhotoIdentity,
) {
  const points = values(claims, 'P625');
  return (
    points.length > 0 &&
    points.every((point) => {
      const coordinates = record(point);
      const { latitude, longitude, globe } = coordinates ?? {};
      return (
        typeof latitude === 'number' &&
        typeof longitude === 'number' &&
        (globe === 'http://www.wikidata.org/entity/Q2' ||
          globe === 'https://www.wikidata.org/entity/Q2') &&
        isCoordinate(latitude, longitude) &&
        calculateDistanceMiles(venue, { lat: latitude, lng: longitude }) *
          1609.344 <=
          100
      );
    })
  );
}

export function verifyPhotoVenue(
  payload: unknown,
  venue: VenuePhotoIdentity,
  references: VenuePhotoReferences,
  onGeographyMismatch?: () => void,
) {
  const entity = oneEntity(payload);
  const id = entityId(entity?.id);
  const claims = record(entity?.claims);
  if (!id || !claims || (references.wikidata && id !== references.wikidata))
    return;
  const wikipedia = wikipediaReference(references.wikipedia);
  if (wikipedia) {
    const title = text(
      record(
        record(entity?.sitelinks)?.[
          `${wikipedia.language.replaceAll('-', '_')}wiki`
        ],
      )?.title,
    );
    if (title?.replaceAll('_', ' ') !== wikipedia.title) return;
  }

  const name = comparable(venue.name);
  const names = [
    ...localizedValues(entity?.labels),
    ...localizedValues(entity?.aliases),
  ];
  if (!name || !names.some((alias) => alias && comparable(alias) === name))
    return;

  const types = values(claims, 'P31').map((value) =>
    entityId(record(value)?.id),
  );
  if (
    types.some(
      (type) =>
        type === 'Q5' ||
        type === 'Q431289' ||
        type === 'Q783794' ||
        type === 'Q507619',
    ) ||
    !types.some((type) => type && venueTypes[venue.category].includes(type))
  )
    return;
  if (!hasNearbyCoordinates(claims, venue)) {
    onGeographyMismatch?.();
    return;
  }

  const reportedNumber = venue.address?.match(/^\s*(\d+)\s/u)?.[1];
  if (
    reportedNumber &&
    values(claims, 'P6375').some((value) => {
      const number = text(record(value)?.text)?.match(/^\s*(\d+)\s/u)?.[1];
      return number && number !== reportedNumber;
    })
  )
    return;

  const images = values(claims, 'P18');
  const p18 = images.length === 1 ? commonsFile(images[0], true) : undefined;
  return { id, file: references.file ?? p18, p18, name };
}

function exactHttpsUrl(value: unknown, host: string) {
  try {
    const url = new URL(text(value) ?? '');
    if (
      url.protocol === 'https:' &&
      url.hostname === host &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    )
      return url;
  } catch {
    // An invalid link cannot be credited or rendered.
  }
}

function commonsThumbnail(value: unknown, file: string) {
  try {
    const url = new URL(text(value) ?? '');
    const path = url.pathname.match(
      /^\/wikipedia\/commons\/thumb\/[a-f0-9]\/[a-f0-9]{2}\/([^/]+)\/([1-9]\d{0,2})px-[^/]+$/,
    );
    if (
      !path ||
      Number(path[2]) > 360 ||
      url.protocol !== 'https:' ||
      (url.hostname !== 'upload.wikimedia.org' &&
        url.hostname !== 'thumb.wikimedia.org') ||
      url.port ||
      url.username ||
      url.password ||
      url.hash ||
      commonsFile(decodeURIComponent(path[1]), true) !== file
    )
      return;
    url.search = '';
    return url.href;
  } catch {
    // A malformed thumbnail URL cannot be rendered.
  }
}

// Add canonical Commons file titles here to remove known incorrect files, including from cache.
const excludedFiles = new Set<string>();

function readVenuePhotoDetails(payload: unknown) {
  const row = record(payload);
  const file = commonsFile(row?.file, true);
  const source = exactHttpsUrl(row?.sourceUrl, 'commons.wikimedia.org');
  const thumbnail = file && commonsThumbnail(row?.thumbnailUrl, file);
  const author = text(row?.author);
  const attribution = text(row?.attribution);
  if (
    !file ||
    excludedFiles.has(file) ||
    !source ||
    commonsFile(source.href) !== file ||
    !thumbnail ||
    !author ||
    author.length > 500 ||
    (attribution && attribution.length > 1000)
  )
    return;
  return {
    file,
    sourceUrl: source.href,
    thumbnailUrl: thumbnail,
    author,
    attribution,
  };
}

export function readVerifiedVenuePhoto(
  payload: unknown,
): VerifiedVenuePhoto | undefined {
  const photo = readVenuePhotoDetails(payload);
  const license = licenseFromUrl(record(payload)?.licenseUrl, true);
  if (photo && license) return { ...photo, ...license };
}

export function readCommonsPhoto(payload: unknown, expectedFile: string) {
  const query = record(record(payload)?.query);
  const pages = query?.pages;
  if (!Array.isArray(pages) || pages.length !== 1) return;
  const page = record(pages[0]);
  const file = commonsFile(page?.title);
  const pageId = page?.pageid;
  const images = page?.imageinfo;
  const info = Array.isArray(images) ? record(images[0]) : undefined;
  if (
    file !== expectedFile ||
    typeof pageId !== 'number' ||
    !Number.isSafeInteger(pageId) ||
    pageId <= 0 ||
    !info ||
    info.mediatype !== 'BITMAP' ||
    (info.mime !== 'image/jpeg' &&
      info.mime !== 'image/png' &&
      info.mime !== 'image/webp') ||
    typeof info.thumbwidth !== 'number' ||
    info.thumbwidth < 1 ||
    info.thumbwidth > 320 ||
    record(record(payload)?.continue)?.clcontinue
  )
    return;

  const metadata = record(info.extmetadata);
  const field = (key: string) => plainText(record(metadata?.[key])?.value);
  const exif = Array.isArray(info.metadata)
    ? Object.fromEntries(
        (info.metadata as unknown[])
          .map(record)
          .flatMap((entry) =>
            typeof entry?.name === 'string'
              ? [[entry.name, text(entry.value)]]
              : [],
          ),
      )
    : {};

  const description = field('ImageDescription');
  const restriction = field('Restrictions');
  const shortLicense = field('LicenseShortName')?.toLowerCase();
  const licenseTag = field('License')?.toLowerCase();
  const license = licenseFromUrl(field('LicenseUrl'));
  const pdSummary =
    shortLicense === 'public domain' &&
    licenseTag === 'pd' &&
    !license &&
    (!field('LicenseUrl') ||
      /^https:\/\/creativecommons\.org\/publicdomain\/mark\/1\.0\/?$/.test(
        field('LicenseUrl') ?? '',
      ));
  if (
    (restriction && !/^none$/i.test(restriction)) ||
    (licenseTag === 'pd' && !pdSummary) ||
    (!pdSummary &&
      (!license || shortLicense !== license.license.toLowerCase())) ||
    field('NonFree')?.toLowerCase() === 'true'
  )
    return { kind: 'license-rejected' } as const;
  const categories = Array.isArray(page?.categories)
    ? (page.categories as unknown[]).map(
        (category) => text(record(category)?.title) ?? '',
      )
    : [];
  const fileCategories = [
    ...(field('Categories')?.split('|') ?? []),
    ...categories.map((category) => category.replace(/^Category:/i, '')),
  ];
  const categoryText = fileCategories.join(' ');
  const provenance = [
    field('Credit'),
    field('ObjectName'),
    field('Artist'),
    exif.Software,
  ].join(' ');
  const fileEvidence = [file, description, categoryText, provenance].join(' ');
  if (
    /\b(?:ai[-_ ](?:generated|upscaled|art|images?|derivatives?)|generative ai|artificial intelligence generated|synthetic (?:images?|photos?)|midjourney|dall[ -]?e|stable diffusion|pd-algorithm|logos?|portraits?|headshots?|illustrations?|drawings?|renderings?|maps?|flags?)\b/i.test(
      fileEvidence,
    )
  )
    return;
  const identifiedAsPhoto =
    /\b(?:photographs?|photograph[yi]c|photography|photos?|photographer)\b/i.test(
      fileEvidence,
    );
  const captureLat = field('GPSLatitude');
  const captureLng = field('GPSLongitude');
  const datedCameraLocation =
    pdSummary &&
    field('Credit')?.toLowerCase() === 'own work' &&
    /^\d{4}-\d{2}-\d{2}(?:$| )/.test(field('DateTimeOriginal') ?? '') &&
    captureLat &&
    captureLng &&
    isCoordinate(Number(captureLat), Number(captureLng));
  if (
    !datedCameraLocation &&
    !(
      exif.Make &&
      exif.Model &&
      (exif.DateTimeOriginal || exif.DateTimeDigitized)
    ) &&
    !(identifiedAsPhoto && (field('Credit') || field('Source')))
  )
    return;

  const photo = readVenuePhotoDetails({
    file,
    sourceUrl: info.descriptionurl,
    thumbnailUrl: info.thumburl,
    author: field('Artist'),
    attribution: field('Attribution'),
  });
  const licenseSummary = pdSummary ? 'public-domain' : license;
  return photo && licenseSummary
    ? ({
        kind: 'candidate',
        pageId,
        photo,
        licenseSummary,
        description,
        fileCategories,
      } as const)
    : ({ kind: 'license-rejected' } as const);
}

export function readCommonsStatements(payload: unknown, pageId: number) {
  const media = oneEntity(payload);
  if (media?.id === `M${pageId}`)
    return record(media.statements ?? media.claims);
}

export function readCommonsDepiction(payload: unknown, pageId: number) {
  const media = oneEntity(payload);
  if (!media || media.id !== `M${pageId}`) return { kind: 'invalid' } as const;
  const statements = record(media.statements ?? media.claims);
  const depicted = statements?.P180;
  if (depicted !== undefined) {
    if (!Array.isArray(depicted) || depicted.length === 0)
      return { kind: 'invalid' } as const;
    const active = (depicted as unknown[]).filter(
      (item) => record(item)?.rank !== 'deprecated',
    );
    if (active.length > 0) {
      const ids = new Set(
        active.map((item) => {
          const snak = record(record(item)?.mainsnak);
          return entityId(record(record(snak?.datavalue)?.value)?.id);
        }),
      );
      const id = ids.values().next().value;
      return id && ids.size === 1
        ? ({ kind: 'depicts', id } as const)
        : ({ kind: 'conflict' } as const);
    }
  }
  if (statements || Object.hasOwn(media, 'missing'))
    return {
      kind: 'unreported',
      captions: localizedValues(media.labels),
    } as const;
  return { kind: 'invalid' } as const;
}

export function verifyPhotoDepiction(
  depiction: ReturnType<typeof readCommonsDepiction>,
  venue: NonNullable<ReturnType<typeof verifyPhotoVenue>>,
  candidate: Extract<
    ReturnType<typeof readCommonsPhoto>,
    { kind: 'candidate' }
  >,
) {
  if (depiction.kind === 'depicts') return depiction.id === venue.id;
  // Commons file pages can predate structured data. Require P18 and independent file text.
  if (depiction.kind !== 'unreported' || venue.p18 !== candidate.photo.file)
    return false;
  if (venue.name.length < 5) return false;
  if (
    candidate.fileCategories.some(
      (category) => comparable(category) === venue.name,
    )
  )
    return true;
  return [candidate.description, ...depiction.captions].some((value) => {
    if (!value) return false;
    const subject = comparable(value).replace(
      /^(?:photograph|photo|exterior|interior) of /,
      '',
    );
    return (
      subject === venue.name || subject.startsWith(`${venue.name} seen from `)
    );
  });
}
