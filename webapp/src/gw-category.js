/**
 * Model 9.0 static CGWB GWRA-2025 category lookup (point-in-polygon on mandals).
 */
import { pointInFeature } from './lib/geo-poly.js';
import { mandalFeatureAt } from './mandal-tiles.js';

let _pack = null;
let _mandals = null;

export async function loadGwCategoryPack(fetchImpl = fetch) {
  if (_pack) return { pack: _pack, mandals: _mandals };
  const pack = await fetchImpl('data/gw_category_ap_tg.json').then(r => r.json());
  _pack = pack;
  return { pack, mandals: _mandals };
}

/** Resolve CGWB category from static pack + tiled mandal polygons (no timed server PIP). */
export async function resolvePinCategory(pt, fetchImpl = fetch) {
  await loadGwCategoryPack(fetchImpl);
  const [lon, lat] = pt;
  const { feature, mandals, bytesLoaded } = await mandalFeatureAt(pt);
  const cat = gwCategoryAt(lon, lat, { live: null, mandals });
  if (cat?.category) return { ...cat, _mandalTilesBytes: bytesLoaded, _mandal: feature?.properties?.name || null };
  if (feature) {
    return {
      year: +(_pack?.asOf) || 2025,
      unit: feature.properties.name,
      state: feature.properties.state,
      category: 'safe',
      displayCategory: 'Safe (default - mandal not listed)',
      listed: false,
      from_static: true,
      match: 'default',
      source: _pack?.source,
      source_url: _pack?.source_url,
      _mandalTilesBytes: bytesLoaded,
    };
  }
  return null;
}

export function setGwCategoryData(pack, mandals) {
  _pack = pack;
  _mandals = mandals;
}

export function resetGwCategoryForTests() {
  _pack = null;
  _mandals = null;
}

/** Find assessment unit containing [lon, lat]. */
export function mandalAt(lon, lat, mandals = _mandals) {
  if (!mandals?.features?.length || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  for (const f of mandals.features) {
    if (pointInFeature(lon, lat, f)) return f;
  }
  return null;
}

/**
 * Resolve CGWB category for a pin from the static INGRES/GWRA pack.
 * Falls back to live API category when static miss.
 */
export function gwCategoryAt(lon, lat, { pack = _pack, mandals = _mandals, live = null } = {}) {
  const f = mandalAt(lon, lat, mandals);
  if (f && pack?.units) {
    const name = f.properties.name;
    const state = f.properties.state;
    const row = pack.units.find(u => u.mandal === name && u.state === state)
      || pack.units.find(u => u.mandal === name);
    if (row) {
      const listed = row.listed !== false && row.match !== 'default';
      const category = row.category;
      const displayCategory = !listed && /^safe$/i.test(category)
        ? 'Safe (not listed - verify)'
        : category;
      return {
        year: +(pack.asOf) || 2025,
        unit: row.mandal,
        district: row.district,
        state: row.state,
        category,
        displayCategory,
        listed,
        source: pack.source,
        source_url: pack.source_url,
        from_static: true,
        match: row.match,
      };
    }
  }
  if (live?.category) return { ...live, from_static: false };
  return live || null;
}
