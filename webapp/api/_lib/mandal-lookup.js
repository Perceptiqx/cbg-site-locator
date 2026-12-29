// Point-in-mandal lookup on the original CGWB/geoBoundaries polygons.
// Served from /api/place?kind=mandal so Hobby stays at 12 serverless routes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { json, fail, pointFrom, CACHE_7D } from './util.js';
import PACK from '../../public/data/gw_category_ap_tg.json' with { type: 'json' };

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MANDAL_CANDIDATES = [
  path.join(HERE, '../../public/data/mandals_ap_tg.geojson'),
  path.join(HERE, '../../../data/mandals_ap_tg.geojson'),
];
const MANDALS = JSON.parse(fs.readFileSync(MANDAL_CANDIDATES.find(p => fs.existsSync(p)), 'utf8'));

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi + 0.0) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInFeature(lon, lat, feature) {
  const geom = feature?.geometry;
  if (!geom) return false;
  const polys = geom.type === 'Polygon' ? [geom.coordinates]
    : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  for (const poly of polys) {
    if (!pointInFeatureRing(lon, lat, poly)) continue;
    return true;
  }
  return false;
}
function pointInFeatureRing(lon, lat, poly) {
  if (!poly?.[0] || !pointInRing(lon, lat, poly[0])) return false;
  for (let h = 1; h < poly.length; h++) if (pointInRing(lon, lat, poly[h])) return false;
  return true;
}

export function mandalAt(lon, lat, mandals = MANDALS) {
  if (!mandals?.features?.length || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  for (const f of mandals.features) {
    if (pointInFeature(lon, lat, f)) return f;
  }
  return null;
}

export function categoryForMandal(feature, pack = PACK) {
  if (!feature || !pack?.units) return null;
  const name = feature.properties.name;
  const state = feature.properties.state;
  const row = pack.units.find(u => u.mandal === name && u.state === state)
    || pack.units.find(u => u.mandal === name);
  if (!row) return null;
  const listed = row.listed !== false && row.match !== 'default';
  const category = row.category;
  const displayCategory = !listed && /^safe$/i.test(category) ? 'Safe (not listed - verify)' : category;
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
    stage_pct: row.stage_pct ?? null,
  };
}

export async function mandalGET(request) {
  const pt = pointFrom(request.url);
  if (!pt) return fail('lat and lon are required');
  const feature = mandalAt(pt[0], pt[1]);
  if (!feature) return json({ mandal: null, category: null, partial: false }, { cache: CACHE_7D, swr: CACHE_7D });
  const category = categoryForMandal(feature);
  return json({
    mandal: feature.properties.name,
    state: feature.properties.state,
    category,
    partial: false,
  }, { cache: CACHE_7D, swr: CACHE_7D });
}

export const _test = { mandalAt, categoryForMandal, pointInFeature };
