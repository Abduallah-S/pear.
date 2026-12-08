export interface VenuePhotoReferences {
  wikidata?: string;
  wikipedia?: string;
  file?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function record(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

export function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function entityId(value: unknown): string | undefined {
  const id = text(value);
  return id && /^Q[1-9]\d{0,15}$/.test(id) ? id : undefined;
}

export function wikipediaReference(value: unknown) {
  const match = text(value)?.match(/^([a-z][a-z0-9-]{1,11}):([^#|]+)$/);
  if (!match || match[2].length > 250) return;
  return { language: match[1], title: match[2].replaceAll('_', ' ').trim() };
}

export function commonsFile(value: unknown, bare = false): string | undefined {
  let file = text(value);
  if (!file || file.length > 1800) return;
  if (/^https:\/\//i.test(file)) {
    try {
      const url = new URL(file);
      if (url.username || url.password || url.port || url.hash) return;
      if (
        url.hostname === 'commons.wikimedia.org' &&
        url.pathname.startsWith('/wiki/')
      ) {
        file = decodeURIComponent(url.pathname.slice('/wiki/'.length));
      } else if (
        url.hostname === 'upload.wikimedia.org' &&
        /^\/wikipedia\/commons\/[\da-f]\/[\da-f]{2}\//.test(url.pathname)
      ) {
        file =
          'File:' + decodeURIComponent(url.pathname.split('/').at(-1) ?? '');
      } else return;
    } catch {
      return;
    }
  }
  if (/^file:/i.test(file)) file = file.slice(5);
  else if (!bare) return;
  file = file.replaceAll('_', ' ').trim();
  return file.length <= 240 &&
    /^[^:/\\|#?<>\p{Cc}\p{Cf}]+\.(?:jpe?g|png|webp)$/iu.test(file)
    ? file
    : undefined;
}

export function readVenuePhotoReferences(
  value: unknown,
): VenuePhotoReferences | undefined {
  const evidence = record(value);
  const wikidata = entityId(evidence?.wikidata);
  const wikipedia = wikipediaReference(evidence?.wikipedia)
    ? text(evidence?.wikipedia)
    : undefined;
  const file = commonsFile(evidence?.file, true);
  if (wikidata || wikipedia || file) return { wikidata, wikipedia, file };
}
