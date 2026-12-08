import { entityId, record, text } from './venuePhotoEvidence';

export interface PhotoLicense {
  license: string;
  licenseUrl: string;
}

const publicDomainUrl = 'https://creativecommons.org/publicdomain/mark/1.0/';
const ccItems: Record<string, string> = {
  Q6938433: 'cc0',
  Q19125117: 'cc-by-2.0',
  Q18810333: 'cc-by-2.5',
  Q14947546: 'cc-by-3.0',
  Q20007257: 'cc-by-4.0',
  Q19068220: 'cc-by-sa-2.0',
  Q24331618: 'cc-by-sa-2.5',
  Q14946043: 'cc-by-sa-3.0',
  Q18199165: 'cc-by-sa-4.0',
};

export function licenseFromUrl(
  value: unknown,
  allowPublicDomain = false,
): PhotoLicense | undefined {
  const url = text(value);
  if (!url) return;
  if (allowPublicDomain && url === publicDomainUrl)
    return { license: 'Public domain', licenseUrl: url };
  if (/^https:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/?$/.test(url))
    return { license: 'CC0 1.0', licenseUrl: url };
  const match = url.match(
    /^https:\/\/creativecommons\.org\/licenses\/(by|by-sa)\/(2\.0|2\.5|3\.0|4\.0)\/?$/,
  );
  if (match)
    return {
      license: `CC ${match[1].toUpperCase()} ${match[2]}`,
      licenseUrl: url,
    };
}

function licenseFromTag(tag: string | undefined) {
  if (tag === 'cc0')
    return licenseFromUrl('https://creativecommons.org/publicdomain/zero/1.0/');
  const match = tag?.match(/^cc-(by|by-sa)-(2\.0|2\.5|3\.0|4\.0)$/);
  return (
    match &&
    licenseFromUrl(
      `https://creativecommons.org/licenses/${match[1]}/${match[2]}/`,
    )
  );
}

function item(snak: unknown) {
  return entityId(record(record(record(snak)?.datavalue)?.value)?.id);
}

function copyrightClaims(
  statements: Record<string, unknown> | undefined,
  property: string,
) {
  const rows = statements?.[property];
  if (rows === undefined) return [];
  if (!Array.isArray(rows))
    return [{ id: undefined, scoped: false, limited: true }];
  return (rows as unknown[]).flatMap((row) => {
    const claim = record(row);
    if (claim?.rank === 'deprecated') return [];
    const qualifiers = record(claim?.qualifiers);
    const part = qualifiers?.P518;
    const parts = Array.isArray(part) ? (part as unknown[]).map(item) : [];
    if (parts.length === 1 && parts[0] === 'Q112134971') return []; // analog work
    const scoped = parts.length === 1 && parts[0] === 'Q51954352'; // Commons file
    return [
      {
        id: item(claim?.mainsnak),
        scoped,
        limited:
          (part !== undefined && !scoped) ||
          Object.keys(qualifiers ?? {}).some((key) => key !== 'P518'),
      },
    ];
  });
}

export function commonsPhotoLicense(
  summary: PhotoLicense | 'public-domain',
  statements: Record<string, unknown> | undefined,
  categories: string[],
): PhotoLicense | { scopedTag: string } | undefined {
  const licenses = copyrightClaims(statements, 'P275');
  const statuses = copyrightClaims(statements, 'P6216');
  const copyrightId = 'Q50423863';
  const publicDomainIds = ['Q19652', 'Q88088423'];
  const dedication = 'Q98592850';
  const isPublicDomain = (id: string | undefined) =>
    id !== undefined && publicDomainIds.includes(id);
  if ([...licenses, ...statuses].some((claim) => !claim.id || claim.limited))
    return;
  const tags = new Set(licenses.map(({ id }) => id && ccItems[id]));

  if (summary !== 'public-domain') {
    if (
      licenses.length &&
      ![...tags].some((tag) => licenseFromTag(tag)?.license === summary.license)
    )
      return;
    if (statuses.some(({ id }) => isPublicDomain(id))) return;
    return summary;
  }

  if (
    statuses.length &&
    statuses.every(({ id }) => isPublicDomain(id)) &&
    licenses.every(({ id }) => id === dedication) &&
    (statuses.some(({ scoped }) => scoped) ||
      licenses.some(({ id }) => id === dedication))
  )
    return { license: 'Public domain', licenseUrl: publicDomainUrl };

  const [tag] = tags;
  const documentedLicense = licenseFromTag(tag);
  if (
    tags.size === 1 &&
    tag &&
    documentedLicense &&
    statuses.some(({ id }) => id === copyrightId) &&
    statuses.every(
      ({ id, scoped }) => id === copyrightId || (!scoped && isPublicDomain(id)),
    ) &&
    categories.some((category) => category.toLowerCase() === tag)
  ) {
    if (
      licenses.every(({ scoped }) => scoped) &&
      statuses.every(({ id, scoped }) => id === copyrightId && scoped)
    )
      return documentedLicense;
    return { scopedTag: tag };
  }
}

// Licensed-PD parameter 1 is the object and parameter 2 is the photograph.
// Accept the two exact template arguments and corroborate the CC tag with MediaInfo.
export function readScopedPhotoLicense(
  payload: unknown,
  pageId: number,
  tag: string,
) {
  const pages = record(record(payload)?.query)?.pages;
  const page =
    Array.isArray(pages) && pages.length === 1 ? record(pages[0]) : undefined;
  const revisions = page?.revisions;
  const revision =
    Array.isArray(revisions) && revisions.length === 1
      ? record(revisions[0])
      : undefined;
  const source = text(record(record(revision?.slots)?.main)?.content);
  if (page?.pageid !== pageId || !source) return;
  const activeSource = source.replace(/<!--[\s\S]*?-->/g, '');
  const templates = activeSource.match(/\{\{\s*Licensed[ _-]PD\b/gi);
  if (templates?.length !== 1) return;
  const heading = activeSource.match(
    /^==[ \t]*(?:Licensing|\{\{int:license-header\}\})[ \t]*==[ \t]*$/im,
  );
  if (heading?.index === undefined) return;
  const [section] = activeSource
    .slice(heading.index + heading[0].length)
    .split(/^(?:==|\[\[Category:)/im, 1);
  const scope = section
    .trim()
    .match(
      /^\{\{\s*Licensed[ _-]PD\s*\|\s*1\s*=\s*\{\{\s*PD-[^{}\n]+\}\}\s*\|\s*2\s*=\s*\{\{\s*self\s*\|\s*(cc-(?:by|by-sa)-[\d.]+)\s*\}\}\s*\}\}$/i,
    );
  if (scope?.[1].toLowerCase() === tag) return licenseFromTag(tag);
}
