/**
 * Local mandal PIP from tiled polygons (no serverless /api/place?kind=mandal).
 */
import { pointInFeature } from './lib/geo-poly.js';
import { siteFetch } from './lib/request-queue.js';

function mandalAt(lon, lat, mandals) {
  if (!mandals?.features?.length || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  for (const f of mandals.features) {
    if (pointInFeature(lon, lat, f)) return f;
  }
  return null;
}

const TILE_DEG = 0.25;
let indexCache = null;
const tileCache = new Map();

function dataUrl(path) {
  const base = (import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/');
  return `${base}${path.replace(/^\//, '')}`;
}

function tileIdsForPoint(lon, lat, pad = 1) {
  const ix = Math.floor(lon / TILE_DEG);
  const iy = Math.floor(lat / TILE_DEG);
  const out = [];
  for (let dx = -pad; dx <= pad; dx++) {
    for (let dy = -pad; dy <= pad; dy++) out.push(`${ix + dx}_${iy + dy}`);
  }
  return [...new Set(out)];
}

export async function loadMandalsIndex() {
  if (indexCache) return indexCache;
  const url = dataUrl('data/grids/mandals/index.json');
  const res = await siteFetch(url, () => fetch(url));
  if (!res.ok) throw new Error(`Mandal tile index ${res.status}`);
  indexCache = await res.json();
  return indexCache;
}

async function loadMandalTile(id) {
  if (tileCache.has(id)) return tileCache.get(id);
  const url = dataUrl(`data/grids/mandals/${id}.json`);
  const res = await siteFetch(url, () => fetch(url));
  if (res.status === 404) {
    tileCache.set(id, { features: [], bytes: 0, status: 404 });
    return tileCache.get(id);
  }
  if (!res.ok) throw new Error(`Mandal tile ${res.status}`);
  const fc = await res.json();
  const bytes = Number(res.headers.get('content-length')) || JSON.stringify(fc).length;
  const pack = { features: fc.features || [], bytes, status: 200 };
  tileCache.set(id, pack);
  return pack;
}

/** Tiles for pin ± pad; deduped feature list and byte count. */
export async function mandalFeaturesNear(pt, { pad = 1 } = {}) {
  const [lon, lat] = pt;
  await loadMandalsIndex();
  const ids = tileIdsForPoint(lon, lat, pad);
  const features = [];
  let bytesLoaded = 0;
  const tileIds = [];
  for (const id of ids) {
    const t = await loadMandalTile(id);
    bytesLoaded += t.bytes || 0;
    tileIds.push(id);
    for (const f of t.features) {
      if (!features.includes(f)) features.push(f);
    }
  }
  return { features, bytesLoaded, tileIds };
}

export async function mandalFeatureAt(pt, opts = {}) {
  const [lon, lat] = pt;
  const { features, bytesLoaded, tileIds } = await mandalFeaturesNear(pt, opts);
  const fc = { type: 'FeatureCollection', features };
  const f = mandalAt(lon, lat, fc);
  return { feature: f, mandals: fc, bytesLoaded, tileIds };
}

export function resetMandalTilesCacheForTests() {
  indexCache = null;
  tileCache.clear();
}