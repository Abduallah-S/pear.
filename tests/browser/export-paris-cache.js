/* Paste this entire file into Chrome DevTools on the Pear tab that owns the cache. */
void (async () => {
  const store = 'discoveryCache';
  const open = indexedDB.open('PearDB');
  open.onupgradeneeded = () => open.transaction.abort();
  const database = await new Promise((resolve, reject) => {
    open.onsuccess = () => resolve(open.result);
    open.onerror = () =>
      reject(new Error('PearDB is unavailable on this origin.'));
  });
  let rows;
  try {
    const read = database
      .transaction(store, 'readonly')
      .objectStore(store)
      .getAll();
    rows = await new Promise((resolve, reject) => {
      read.onsuccess = () => resolve(read.result);
      read.onerror = () => reject(new Error('Could not read discoveryCache.'));
    });
  } finally {
    database.close();
  }

  const capturedAt = Date.now();
  const endpointFor = (path) => {
    if (path === '/v2/places') return 'places';
    if (path === '/v2/place-details') return 'details';
    if (path === '/v1/geocode/autocomplete') return 'autocomplete';
    if (path === '/v1/geocode/reverse') return 'reverse';
    return 'other';
  };
  const paris = (lng, lat) =>
    Math.abs(lng - 2.3522) <= 0.16 && Math.abs(lat - 48.8566) <= 0.12;
  const sensitive =
    /https?:|www\.|[^\s@]+@[^\s@]+\.[^\s@]+|(?:api.?key|access.?token|password|authorization)\s*[:=]|\bbearer\s+\S+|(?<![\d:])(?:\+\d{1,3}[ .-]?)?(?:\d[ .-]?){9,}\d(?![\d:])/i;
  const safeText = (value) => {
    if (typeof value !== 'string') return value == null ? value : false;
    return sensitive.test(value) ? '[redacted]' : value;
  };
  const safeId = (value) =>
    typeof value === 'string' && /^[a-z\d_-]{1,512}$/i.test(value)
      ? value
      : null;
  const pick = (source, fields) =>
    Object.fromEntries(
      fields.map((field) => [field, safeText(source?.[field])]),
    );
  const point = (values) =>
    Array.isArray(values)
      ? values.slice(0, 2).map((n) => (Number.isFinite(n) ? n : null))
      : null;
  const placeIds = new Set();
  function collection(payload, endpoint) {
    if (!Array.isArray(payload?.features)) return null;
    return {
      type: 'FeatureCollection',
      features: payload.features.map((feature) => {
        const props = feature?.properties;
        if (!props || typeof props !== 'object' || Array.isArray(props))
          return null;
        const raw = pick(props.datasource?.raw, [
          'opening_hours',
          'name',
          'name:en',
          'name:local',
        ]);
        const properties = {
          ...pick(props, ['opening_hours']),
          datasource: { raw },
        };
        if (endpoint === 'details') {
          properties.feature_type =
            props.feature_type === 'details' ? 'details' : null;
          return { properties };
        }
        const id = safeId(props.place_id);
        if (id) placeIds.add(id);
        return {
          type: feature.type === 'Feature' ? 'Feature' : null,
          geometry: {
            type: feature.geometry?.type === 'Point' ? 'Point' : null,
            coordinates: point(feature.geometry?.coordinates),
          },
          properties: {
            ...properties,
            ...pick(props, [
              'name',
              'name:en',
              'name:local',
              'formatted',
              'city',
              'state',
              'country',
              'country_code',
            ]),
            place_id: id,
            categories: Array.isArray(props.categories)
              ? props.categories.filter(
                  (tag) =>
                    typeof tag === 'string' && /^[a-z][a-z_.]*$/.test(tag),
                )
              : null,
            timezone: pick(props.timezone, ['name']),
          },
        };
      }),
    };
  }

  const inventory = {};
  const records = [];
  const details = [];
  const anchors = new Map();
  for (const { key, expiresAt, payload } of rows) {
    if (typeof key !== 'string') continue;
    const separator = key.indexOf('?');
    const endpoint = endpointFor(key.slice(0, separator));
    const params = new URLSearchParams(key.slice(separator + 1));
    const counts = (inventory[endpoint] ??= {
      rows: 0,
      expired: 0,
      exported: 0,
    });
    counts.rows++;
    if (!Number.isFinite(expiresAt)) continue;
    if (expiresAt <= capturedAt) counts.expired++;
    if (endpoint === 'places') {
      const filter = /^circle:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),5000$/.exec(
        params.get('filter') ?? '',
      );
      if (!filter || !paris(Number(filter[1]), Number(filter[2]))) continue;
      if (
        params.size !== 7 ||
        params.get('conditions') !== 'named' ||
        params.get('limit') !== '20' ||
        params.get('lang') !== 'en' ||
        !/^\d{1,4}$/.test(params.get('offset') ?? '') ||
        !/^[a-z][a-z_.,]*$/.test(params.get('categories') ?? '') ||
        params.get('bias') !== `proximity:${filter[1]},${filter[2]}`
      )
        continue;
      records.push({ key, expiresAt, payload: collection(payload, endpoint) });
      counts.exported++;
    } else if (endpoint === 'details') {
      const id = safeId(params.get('id'));
      if (id && params.size === 2 && params.get('lang') === 'en') {
        details.push({ id, key, expiresAt, payload });
      }
    } else if (
      endpoint === 'autocomplete' &&
      /^pa(?:r(?:i(?:s)?)?)?(?:,? france)?$/i.test(params.get('text') ?? '')
    ) {
      const entries = Array.isArray(payload) ? payload : payload?.results;
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (
          entry?.result_type !== 'city' ||
          !/^paris$/i.test(entry.city ?? '') ||
          typeof entry.country_code !== 'string' ||
          entry.country_code.toLowerCase() !== 'fr' ||
          !safeId(entry.place_id) ||
          !Number.isFinite(entry.lon) ||
          !Number.isFinite(entry.lat) ||
          !paris(entry.lon, entry.lat)
        )
          continue;
        anchors.set(entry.place_id, {
          id: entry.place_id,
          label: 'Paris, France',
          countryCode: 'FR',
          ...(entry.timezone?.name === 'Europe/Paris' && {
            timeZone: 'Europe/Paris',
          }),
          lat: entry.lat,
          lng: entry.lon,
        });
      }
    }
  }
  for (const { id, key, expiresAt, payload } of details) {
    if (!placeIds.has(id)) continue;
    records.push({ key, expiresAt, payload: collection(payload, 'details') });
    inventory.details.exported++;
  }
  records.sort((a, b) => (a.key < b.key ? -1 : Number(a.key > b.key)));
  const json = JSON.stringify(
    {
      version: 1,
      capturedAt,
      totalRows: rows.length,
      inventory,
      anchors: [...anchors.values()],
      records,
    },
    null,
    2,
  );
  const url = URL.createObjectURL(
    new Blob([json], { type: 'application/json' }),
  );
  const download = document.createElement('a');
  download.href = url;
  download.download = 'pear-paris-cache.json';
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  console.info(
    `Pear cache: ${rows.length} rows, ${records.length} Paris Places/Details records exported.`,
    inventory,
  );
})();
