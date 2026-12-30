// Extensible GOBARdhan public feature adapters.
// Add a type here when the portal publishes a new public map feature (KVK today;
// plants / IP-SV stay in refresh-data.js because they share the locator payload).

export const KVKS_URL = 'https://gobardhan.gov.in/api/v1/public/kvks';

const fc = features => ({ type: 'FeatureCollection', features });
const num = v => (v == null || v === '' ? null : Number.isFinite(+v) ? +v : null);
const validLL = (lat, lng) => num(lat) != null && num(lng) != null && +lat >= 5 && +lat <= 38 && +lng >= 66 && +lng <= 99;
const pt = (c, p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: p });

/** Registry of GOBARdhan feature types that become map layers. */
export const GOBARDHAN_FEATURE_TYPES = {
  kvk: {
    id: 'kvk',
    layerId: 'kvks',
    portalPath: '/public/kvks',
    url: KVKS_URL,
    label: 'Krishi Vigyan Kendras (KVKs)',
    kind: 'Krishi Vigyan Kendra',
    group: 'GOBARdhan features',
    color: '#00695c',
    glyph: 'K',
    role: 'kvk',
    file: 'kvks.geojson',
    visible: true,
    facets: [
      { field: 'state', label: 'State' },
      { field: 'host_abbr', label: 'Host' },
      { field: 'linked_label', label: 'CBG plant links' },
    ],
    range: { field: 'mapped_plants', label: 'Minimum linked CBG plants', max: 40, step: 1 },
    search: ['name', 'district', 'state', 'host', 'address'],
    fields: [
      ['Host', 'host'],
      ['Host code', 'host_abbr'],
      ['District', 'district'],
      ['State', 'state'],
      ['Pincode', 'pincode'],
      ['Address', 'address'],
      ['Linked CBG plants', 'mapped_plants'],
      ['Primary linked plant', 'primary_plant'],
      ['Primary plant ID', 'primary_plant_id'],
      ['Distance to primary plant', 'primary_plant_km'],
      ['Location source', 'precision'],
    ],
  },
};

export function gobardhanFeatureTypeIds() {
  return Object.keys(GOBARDHAN_FEATURE_TYPES);
}

export function gobardhanLayerIds() {
  return Object.values(GOBARDHAN_FEATURE_TYPES).map(t => t.layerId);
}

/** Classify a portal record into a known feature type id, or null. */
export function classifyGobardhanFeature(record = {}) {
  if (!record || typeof record !== 'object') return null;
  if (record.kvkName != null || (record.id && record.hostOrganizationName != null && record.mappedPlantCount != null)) return 'kvk';
  if (record.plantId != null || record.capacityTpd != null) return 'plant';
  if (record.clusterId != null || record.tapOffAvailable != null) return 'cluster';
  return null;
}

function primaryPlant(plants = []) {
  if (!Array.isArray(plants) || !plants.length) return null;
  return plants.find(p => p?.isPrimary) || plants[0];
}

/** Normalize one public KVK record into GeoJSON feature properties. */
export function normalizeKvk(record, { sourceDate = null, sourceUrl = KVKS_URL } = {}) {
  const lat = num(record.latitude ?? record.lat);
  const lng = num(record.longitude ?? record.lng);
  if (!validLL(lat, lng)) return null;
  const plants = Array.isArray(record.mappedPlants) ? record.mappedPlants : [];
  const primary = primaryPlant(plants);
  const mapped = num(record.mappedPlantCount) ?? plants.length;
  const plantIds = plants.map(p => p?.sampurnPlantId || p?.plantId).filter(Boolean);
  return pt([+lng, +lat], {
    id: String(record.id || `kvk-${lng.toFixed(5)}-${lat.toFixed(5)}`),
    name: String(record.kvkName || record.name || 'Krishi Vigyan Kendra'),
    address: record.address || '',
    district: record.district || '',
    state: record.state || '',
    pincode: record.pincode || '',
    host: record.hostOrganizationName || '',
    host_abbr: record.hostInstitutionAbbreviation || '',
    mapped_plants: mapped,
    linked_label: mapped > 0 ? 'Linked to CBG plant(s)' : 'No CBG plant link yet',
    primary_plant: primary?.plantName ? String(primary.plantName).replace(/^P-[A-Z0-9]+-/, '') : '',
    primary_plant_id: primary?.sampurnPlantId || '',
    primary_plant_km: primary?.distanceKm != null ? +(+primary.distanceKm).toFixed(2) : null,
    mapped_plant_ids: plantIds.join(';'),
    precision: 'GOBARdhan public KVK locator',
    location_precision: 'GOBARdhan public KVK locator',
    source: sourceUrl,
    source_date: sourceDate,
    category: 'Krishi Vigyan Kendra',
  });
}

export function validateKvks(raw) {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : null;
  if (!list) throw new Error('KVK schema changed: expected a public list. Existing data retained.');
  if (!list.length) throw new Error('KVK endpoint returned an empty list; existing data retained.');
  const valid = list.filter(r => validLL(r.latitude ?? r.lat, r.longitude ?? r.lng));
  if (valid.length < list.length * 0.8) throw new Error('Too many invalid KVK coordinates; existing data retained.');
  return valid;
}

export function kvkLayers(raw, { sourceDate = null } = {}) {
  const rows = validateKvks(raw);
  const generatedAt = sourceDate || raw?.generatedAt || new Date().toISOString();
  const features = rows.map(r => normalizeKvk(r, { sourceDate: generatedAt })).filter(Boolean);
  if (!features.length) throw new Error('No valid KVK coordinates after validation.');
  return { kvks: fc(features), generatedAt, records: features.length };
}

/** LAYERS-compatible entries for every registered GOBARdhan feature type. */
export function gobardhanLayerConfigs() {
  return Object.values(GOBARDHAN_FEATURE_TYPES).map(t => {
    const km = v => (v == null || v === '' ? '' : `${(+v).toFixed(1)} km`);
    return {
      id: t.layerId,
      label: t.label,
      group: t.group,
      file: t.file,
      geom: 'point',
      render: 'icon',
      color: t.color,
      visible: t.visible !== false,
      icon: () => ({ shape: 'hex', color: t.color, glyph: t.glyph || '·' }),
      labelField: 'name',
      labelMinzoom: 9,
      role: t.role,
      kind: t.kind,
      facets: t.facets,
      range: t.range,
      fields: (t.fields || []).map(([label, key]) => (key === 'primary_plant_km' ? [label, key, km] : [label, key])),
      search: t.search,
      gobardhanFeature: t.id,
    };
  });
}
