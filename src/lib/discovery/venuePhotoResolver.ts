import {
  commonsPhotoLicense,
  readScopedPhotoLicense,
} from './commonsPhotoLicense';
import {
  PHOTO_CACHE_PREFIX,
  readDiscoveryCache,
  writeDiscoveryCache,
  type DiscoveryCacheEntry,
} from '../storage/dexieStorage';
import { geoapifyDiscovery } from './geoapify';
import {
  commonsFile,
  entityId,
  record,
  text,
  wikipediaReference,
  type VenuePhotoReferences,
} from './venuePhotoEvidence';
import {
  readCommonsPhoto,
  readCommonsStatements,
  readCommonsDepiction,
  readVerifiedVenuePhoto,
  verifyPhotoDepiction,
  verifyPhotoVenue,
  type VenuePhotoIdentity,
  type VerifiedVenuePhoto,
} from './venuePhotoVerification';

type MissReason = 'identity' | 'no-file' | 'depiction' | 'license';
type PhotoResult =
  | { kind: 'photo'; photo: VerifiedVenuePhoto }
  | { kind: 'missing'; reason: MissReason }
  | { kind: 'no-reference' | 'temporary' | 'aborted' };

interface Pending<T> {
  controller: AbortController;
  result: Promise<T>;
  subscribers: number;
}

const day = 86_400_000;
const agent = 'Pear Travel Planner/1.0 (https://github.com/elginator/pear)';
const cacheLimit = 256;
const searchLimit = 3;
type SearchCandidate = { wikidata: string; wikipedia: string };

function searchCandidates(payload: unknown, language: string) {
  if (!Array.isArray(payload) || payload.length > searchLimit) return;
  const candidates = new Map<string, SearchCandidate>();
  for (const item of payload as unknown[]) {
    const page = record(item);
    const props = record(page?.pageprops);
    const id = entityId(props?.wikibase_item);
    const title = text(page?.title);
    if (!id || !title || !props || Object.hasOwn(props, 'disambiguation'))
      continue;
    const reference = `${language}:${title}`;
    if (!wikipediaReference(reference)) continue;
    const previous = candidates.get(id);
    if (previous && previous.wikipedia !== reference) return;
    candidates.set(id, { wikidata: id, wikipedia: reference });
  }
  return [...candidates.values()];
}

function subscribe<T>(
  pending: Map<string, Pending<T>>,
  key: string,
  signal: AbortSignal,
  canceled: T,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (signal.aborted) return Promise.resolve(canceled);
  let current = pending.get(key);
  if (!current) {
    const controller = new AbortController();
    const entry = {
      controller,
      subscribers: 0,
      result: run(controller.signal)
        .catch(() => canceled)
        .finally(() => {
          if (pending.get(key) === entry) pending.delete(key);
        }),
    };
    pending.set(key, entry);
    current = entry;
  }
  const entry = current;
  entry.subscribers++;
  return new Promise((resolve) => {
    signal.addEventListener('abort', cancel, { once: true });
    void entry.result.then((result) => {
      if (signal.aborted) return;
      signal.removeEventListener('abort', cancel);
      entry.subscribers--;
      resolve(result);
    });

    function cancel() {
      entry.subscribers--;
      if (entry.subscribers === 0 && pending.get(key) === entry) {
        pending.delete(key);
        entry.controller.abort();
      }
      resolve(canceled);
    }
  });
}

function sleep(ms: number, signal: AbortSignal) {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });

    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
  });
}

function retryTime(value: string | null) {
  const now = Date.now();
  if (value && /^\d+$/.test(value)) {
    const timestamp = now + Number(value) * 1000;
    if (Number.isFinite(timestamp)) return timestamp;
  }
  const date = value ? Date.parse(value) : NaN;
  return Number.isFinite(date) ? Math.max(now, date) : now + 60_000;
}

function readCachedResult(payload: unknown): PhotoResult | undefined {
  const row = record(payload);
  if (row?.kind === 'photo') {
    const photo = readVerifiedVenuePhoto(row.photo);
    if (photo) return { kind: 'photo', photo };
  }
  if (row?.kind !== 'missing') return;
  const reason = row.reason;
  if (
    reason === 'identity' ||
    reason === 'no-file' ||
    reason === 'depiction' ||
    reason === 'license'
  )
    return { kind: 'missing', reason };
}

export function createVenuePhotoResolver({
  fetcher = fetch,
  readHints = geoapifyDiscovery.readCachedVenuePhotoHints,
  readCache = readDiscoveryCache,
  writeCache = writeDiscoveryCache,
  isOnline = () =>
    typeof navigator === 'undefined' || navigator.onLine !== false,
  spacingMs = 1000,
  enrichment,
  wikipediaSearch,
}: {
  fetcher?: typeof fetch;
  readHints?: typeof geoapifyDiscovery.readCachedVenuePhotoHints;
  readCache?: typeof readDiscoveryCache;
  writeCache?: typeof writeDiscoveryCache;
  isOnline?: () => boolean;
  spacingMs?: number;
  enrichment?: {
    lookupDetails: typeof geoapifyDiscovery.lookupVenuePhotoHints;
    observe?: (stage: string) => void;
  };
  wikipediaSearch?: {
    city: string;
    language: 'en' | 'fr';
    observe?: (stage: string) => void;
  };
} = {}) {
  const memory = new Map<string, DiscoveryCacheEntry>();
  const venues = new Map<string, Pending<PhotoResult>>();
  const requests = new Map<
    string,
    Pending<Record<string, unknown> | undefined>
  >();
  const files = new Map<
    string,
    { expiresAt: number; payload: Record<string, unknown> }
  >();
  let nextStart = 0;
  let retryAt = 0;
  let queue: Promise<void> = Promise.resolve();

  function request(
    site: 'commons' | 'www.wikidata' | `wikipedia:${string}`,
    params: Record<string, string>,
    signal: AbortSignal,
  ) {
    const host =
      site === 'commons'
        ? 'commons.wikimedia.org'
        : site === 'www.wikidata'
          ? 'www.wikidata.org'
          : `${site.slice('wikipedia:'.length)}.wikipedia.org`;
    const url = new URL(`https://${host}/w/api.php`);
    url.search = new URLSearchParams({
      origin: '*',
      format: 'json',
      formatversion: '2',
      maxlag: '5',
      ...params,
    }).toString();
    return subscribe(requests, url.href, signal, undefined, (requestSignal) => {
      const result = queue.then(async () => {
        if (requestSignal.aborted || !isOnline()) return;
        const cached = files.get(url.href);
        if (cached && cached.expiresAt > Date.now()) return cached.payload;
        if (retryAt > Date.now()) return;
        await sleep(nextStart - Date.now(), requestSignal);
        if (requestSignal.aborted || !isOnline()) return;
        nextStart = Date.now() + spacingMs;
        const timeout = new AbortController();
        const timer = setTimeout(() => timeout.abort(), 8000);
        const cancel = () => timeout.abort();
        requestSignal.addEventListener('abort', cancel, { once: true });
        try {
          const response = await fetcher(url, {
            headers: { 'Api-User-Agent': agent },
            credentials: 'omit',
            redirect: 'error',
            signal: timeout.signal,
          });
          const payload = record(await response.json().catch(() => undefined));
          const code = record(payload?.error)?.code;
          if (
            response.status === 429 ||
            code === 'maxlag' ||
            code === 'ratelimited' ||
            code === 'cirrussearch-too-busy-error' ||
            (response.status === 503 && response.headers.has('Retry-After'))
          ) {
            retryAt = Math.max(
              retryAt,
              retryTime(response.headers.get('Retry-After')),
            );
            return;
          }
          if (
            !response.ok ||
            code ||
            timeout.signal.aborted ||
            requestSignal.aborted ||
            !payload
          )
            return;
          const rows =
            params.action === 'wbgetentities'
              ? Object.values(record(payload.entities) ?? {})
              : record(payload.query)?.pages;
          const search = params.generator === 'search';
          const entityBatch =
            site === 'www.wikidata' && Boolean(params.ids?.includes('|'));
          if (search && !rows && !Object.hasOwn(payload, 'query'))
            return { query: { pages: [] } };
          if (
            !Array.isArray(rows) ||
            (search || entityBatch
              ? rows.length > searchLimit
              : rows.length !== 1)
          )
            return;
          for (const item of rows as unknown[]) {
            const row = record(item);
            if (!row) return;
            if (Object.hasOwn(row, 'missing')) continue;
            if (site === 'www.wikidata' && !record(row.claims)) return;
            if (
              params.action === 'query' &&
              site === 'commons' &&
              !Array.isArray(
                params.prop === 'revisions' ? row.revisions : row.imageinfo,
              )
            )
              return;
            if (
              site === 'commons' &&
              params.action === 'wbgetentities' &&
              !record(row.statements ?? row.claims)
            )
              return;
          }
          if (site === 'commons') {
            files.delete(url.href);
            files.set(url.href, { expiresAt: Date.now() + 300_000, payload });
            const oldest = files.keys().next().value;
            if (files.size > 64 && oldest !== undefined) files.delete(oldest);
          }
          return payload;
        } catch {
          return;
        } finally {
          clearTimeout(timer);
          requestSignal.removeEventListener('abort', cancel);
        }
      });
      queue = result.then(() => undefined);
      return result;
    });
  }

  function fetchEntity(references: VenuePhotoReferences, signal: AbortSignal) {
    const wikipedia = wikipediaReference(references.wikipedia);
    return request(
      'www.wikidata',
      {
        action: 'wbgetentities',
        props: 'claims|labels|aliases|sitelinks',
        ...(references.wikidata
          ? { ids: references.wikidata }
          : wikipedia && {
              sites: `${wikipedia.language.replaceAll('-', '_')}wiki`,
              titles: wikipedia.title,
            }),
      },
      signal,
    );
  }

  // Derek's venue-and-city search from e04a69e runs through the D3A request queue.
  // Search results provide entity references only. The venue verifier selects them.
  async function discoverIdentity(
    venue: VenuePhotoIdentity,
    signal: AbortSignal,
  ) {
    if (!wikipediaSearch) return { kind: 'no-reference' } as const;
    const { city, language, observe } = wikipediaSearch;
    const query = `${venue.name.trim()} ${city.trim()}`;
    if (!venue.name.trim() || !city.trim() || query.length > 240)
      return { kind: 'no-reference' } as const;
    const key = `${PHOTO_CACHE_PREFIX}search:${language}:${query}`;
    const cached = await readCache(key);
    if (signal.aborted) return { kind: 'aborted' } as const;
    let candidates =
      cached && cached.expiresAt > Date.now()
        ? searchCandidates(cached.payload, language)
        : undefined;
    if (!candidates) {
      observe?.('wikipedia-search');
      const payload = await request(
        `wikipedia:${language}`,
        {
          action: 'query',
          generator: 'search',
          gsrsearch: query,
          gsrnamespace: '0',
          gsrlimit: String(searchLimit),
          prop: 'pageprops',
          ppprop: 'wikibase_item|disambiguation',
        },
        signal,
      );
      const pages = record(payload?.query)?.pages;
      candidates = searchCandidates(pages, language);
      if (!candidates || signal.aborted) return { kind: 'temporary' } as const;
      void writeCache({
        key,
        expiresAt: Date.now() + (candidates.length ? 7 : 1) * day,
        payload: pages,
      });
    } else {
      observe?.('wikipedia-search-cache-hit');
    }
    observe?.(`candidates:${candidates.length}`);
    if (!candidates.length) return { kind: 'no-reference' } as const;
    const payload = await request(
      'www.wikidata',
      {
        action: 'wbgetentities',
        props: 'claims|labels|aliases|sitelinks',
        ids: candidates.map(({ wikidata }) => wikidata).join('|'),
      },
      signal,
    );
    const entities = record(payload?.entities);
    if (!entities) return { kind: 'temporary' } as const;
    const verified = candidates.flatMap((references) => {
      const item = record(entities[references.wikidata]);
      if (!item) return [];
      const identity = verifyPhotoVenue(
        { entities: { [references.wikidata]: item } },
        venue,
        references,
        () => observe?.('geography-mismatch'),
      );
      return identity ? [{ identity, references }] : [];
    });
    if (verified.length !== 1) {
      observe?.(verified.length ? 'ambiguous-venue' : 'identity-rejected');
      return { kind: 'missing', reason: 'identity' } as const;
    }
    observe?.('identity-and-geography-verified');
    return { kind: 'candidate', ...verified[0] } as const;
  }

  // Derek's tagged-article pageimages lookup (e04a69e) supplies a filename.
  // An article image still needs independent Commons depiction and licensing.
  async function taggedArticleFile(
    reference: string | undefined,
    entity: string,
    signal: AbortSignal,
  ) {
    const article = wikipediaReference(reference);
    if (!article) return;
    const key = `${PHOTO_CACHE_PREFIX}article:${entity}:${article.language}:${article.title}`;
    const cached = await readCache(key);
    if (signal.aborted) return;
    const cachedFile = cached && commonsFile(cached.payload, true);
    if (cachedFile) return cachedFile;
    (wikipediaSearch?.observe ?? enrichment?.observe)?.('tagged-article');
    const payload = await request(
      `wikipedia:${article.language}`,
      {
        action: 'query',
        prop: 'pageimages|pageprops',
        piprop: 'name',
        pilicense: 'free',
        ppprop: 'wikibase_item|disambiguation',
        titles: article.title,
      },
      signal,
    );
    if (!payload) return null;
    const pages = record(payload.query)?.pages;
    const page = Array.isArray(pages) ? record(pages[0]) : undefined;
    const props = record(page?.pageprops);
    const file =
      page?.title === article.title &&
      props?.wikibase_item === entity &&
      !Object.hasOwn(props, 'disambiguation')
        ? commonsFile(page.pageimage, true)
        : undefined;
    if (file && !signal.aborted)
      void writeCache({ key, expiresAt: Date.now() + 7 * day, payload: file });
    return file;
  }

  async function verify(
    venue: VenuePhotoIdentity,
    providerId: string,
    signal: AbortSignal,
  ): Promise<PhotoResult> {
    let hints = providerId ? await readHints(providerId, signal) : undefined;
    if (signal.aborted) return { kind: 'aborted' };
    if (!hints && enrichment) {
      enrichment.observe?.(
        providerId ? 'details-by-id' : 'details-by-coordinate',
      );
      const details = await enrichment.lookupDetails(venue, signal);
      if (signal.aborted) return { kind: 'aborted' };
      if (details.kind !== 'details') {
        enrichment.observe?.(details.kind);
        return { kind: 'temporary' };
      }
      hints = details.hints;
    } else if (hints) {
      enrichment?.observe?.('cached-hints');
    }
    let references = hints?.references;
    let identity: ReturnType<typeof verifyPhotoVenue>;
    if (!references) {
      const discovered = await discoverIdentity(venue, signal);
      if (discovered.kind !== 'candidate') return discovered;
      ({ identity, references } = discovered);
    }
    if (references.wikidata || references.wikipedia)
      enrichment?.observe?.('entity-reference');
    if (references.file) enrichment?.observe?.('image-reference');
    const hasEntity = Boolean(references.wikidata || references.wikipedia);
    if (hasEntity && !identity) {
      const entity = await fetchEntity(references, signal);
      if (!entity) return { kind: 'temporary' };
      identity = verifyPhotoVenue(entity, venue, references, () =>
        enrichment?.observe?.('geography-mismatch'),
      );
      if (!identity) return { kind: 'missing', reason: 'identity' };
      enrichment?.observe?.('identity-and-geography-verified');
    }
    let expectedFile = identity?.file ?? references.file;
    if (
      !expectedFile &&
      identity &&
      (enrichment || wikipediaSearch) &&
      references.wikipedia
    ) {
      const articleFile = await taggedArticleFile(
        references.wikipedia,
        identity.id,
        signal,
      );
      if (articleFile === null) return { kind: 'temporary' };
      expectedFile = articleFile;
    }
    if (!expectedFile) return { kind: 'missing', reason: 'no-file' };
    const file = await request(
      'commons',
      {
        action: 'query',
        titles: `File:${expectedFile}`,
        prop: 'imageinfo|categories',
        iilimit: '1',
        iiprop: 'url|mime|mediatype|metadata|extmetadata',
        iiurlwidth: '320',
        cllimit: 'max',
      },
      signal,
    );
    if (!file) return { kind: 'temporary' };
    const candidate = readCommonsPhoto(file, expectedFile);
    if (!candidate) return { kind: 'missing', reason: 'depiction' };
    if (candidate.kind === 'license-rejected')
      return { kind: 'missing', reason: 'license' };
    const depicted = await request(
      'commons',
      {
        action: 'wbgetentities',
        ids: `M${candidate.pageId}`,
      },
      signal,
    );
    if (!depicted) return { kind: 'temporary' };
    const depiction = readCommonsDepiction(depicted, candidate.pageId);
    if (depiction.kind === 'invalid') return { kind: 'temporary' };

    if (!identity && depiction.kind === 'depicts') {
      const direct = { wikidata: depiction.id, file: expectedFile };
      const entity = await fetchEntity(direct, signal);
      if (!entity) return { kind: 'temporary' };
      identity = verifyPhotoVenue(entity, venue, direct, () =>
        enrichment?.observe?.('geography-mismatch'),
      );
      if (!identity) return { kind: 'missing', reason: 'identity' };
      enrichment?.observe?.('identity-and-geography-verified');
    }
    if (!identity || !verifyPhotoDepiction(depiction, identity, candidate))
      return { kind: 'missing', reason: 'depiction' };
    (wikipediaSearch?.observe ?? enrichment?.observe)?.(
      'file-association-verified',
    );
    const license = commonsPhotoLicense(
      candidate.licenseSummary,
      readCommonsStatements(depicted, candidate.pageId),
      candidate.fileCategories,
    );
    if (!license) return { kind: 'missing', reason: 'license' };
    if ('scopedTag' in license) {
      const source = await request(
        'commons',
        {
          action: 'query',
          pageids: String(candidate.pageId),
          prop: 'revisions',
          rvprop: 'content',
          rvslots: 'main',
        },
        signal,
      );
      if (!source) return { kind: 'temporary' };
      const scoped = readScopedPhotoLicense(
        source,
        candidate.pageId,
        license.scopedTag,
      );
      if (!scoped) return { kind: 'missing', reason: 'license' };
      return { kind: 'photo', photo: { ...candidate.photo, ...scoped } };
    }
    return { kind: 'photo', photo: { ...candidate.photo, ...license } };
  }

  return {
    resolve(
      venue: VenuePhotoIdentity,
      signal: AbortSignal,
    ): Promise<PhotoResult> {
      const providerId = venue.id.startsWith('geoapify:')
        ? venue.id.slice(9)
        : '';
      if (venue.id === 'geoapify:')
        return Promise.resolve<PhotoResult>({ kind: 'no-reference' });
      const key = `${PHOTO_CACHE_PREFIX}v2:${JSON.stringify([
        venue.id,
        venue.name,
        venue.address,
        venue.lat,
        venue.lng,
        venue.category,
      ])}`;
      return subscribe<PhotoResult>(
        venues,
        key,
        signal,
        { kind: 'aborted' },
        async (workSignal) => {
          const existing = memory.get(key);
          const entry =
            existing && existing.expiresAt > Date.now()
              ? existing
              : await readCache(key);
          if (workSignal.aborted) return { kind: 'aborted' };
          const cached =
            entry &&
            entry.expiresAt > Date.now() &&
            readCachedResult(entry.payload);
          if (
            cached &&
            (cached.kind === 'photo' || (!enrichment && !wikipediaSearch))
          )
            return cached;
          if (!providerId && !enrichment && !wikipediaSearch)
            return { kind: 'no-reference' };
          if (!isOnline()) return { kind: 'temporary' };
          const result = await verify(venue, providerId, workSignal);
          if (workSignal.aborted) return { kind: 'aborted' };
          if (
            result.kind === 'photo' ||
            (result.kind === 'missing' && !wikipediaSearch)
          ) {
            const entry = {
              key,
              expiresAt: Date.now() + (result.kind === 'photo' ? 7 : 1) * day,
              payload: result,
            };
            memory.delete(key);
            memory.set(key, entry);
            const oldest = memory.keys().next().value;
            if (memory.size > cacheLimit && oldest !== undefined)
              memory.delete(oldest);
            void writeCache(entry);
          }
          return result;
        },
      );
    },
  };
}

export const venuePhotoResolver = createVenuePhotoResolver();
