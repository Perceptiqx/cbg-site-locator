/**
 * Model 8.6 — Habitation from Overture 100 m building-count grid.
 * Do not store footprints. Setback = distance to nearest cell with ≥10 buildings
 * (100 m cells; density scale ≤150 m from prior screening rule).
 */

function haversineKm([lon1, lat1], [lon2, lat2]) {
  const R = 6371;
  const to = d => d * Math.PI / 180;
  const dLat = to(lat2 - lat1), dLon = to(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(to(lat1)) * Math.cos(to(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export const HABITATION_CELL_M = 100;
export const HABITATION_MIN_COUNT = 10;
export const HABITATION_DENSITY_M = 150; // screening density scale (not a footprint radius)

/** ~100 m cell edge in degrees at mid-latitudes (AP+TG). */
export const HABITATION_CELL_DEG = HABITATION_CELL_M / 111320;

/** Aggregate building centroids into 100 m cells {lon, lat, buildingCount}. */
export function gridHabitation(buildings = [], { cellDeg = HABITATION_CELL_DEG } = {}) {
  const buckets = new Map();
  for (const b of buildings) {
    const lon = b.lon ?? b.coords?.[0] ?? b.geometry?.coordinates?.[0];
    const lat = b.lat ?? b.coords?.[1] ?? b.geometry?.coordinates?.[1];
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const ix = Math.floor(lon / cellDeg);
    const iy = Math.floor(lat / cellDeg);
    const key = `${ix}:${iy}`;
    const row = buckets.get(key) || { ix, iy, n: 0 };
    row.n += 1;
    buckets.set(key, row);
  }
  const cells = [];
  for (const row of buckets.values()) {
    cells.push({
      lon: +((row.ix + 0.5) * cellDeg).toFixed(6),
      lat: +((row.iy + 0.5) * cellDeg).toFixed(6),
      buildingCount: row.n,
      cellM: HABITATION_CELL_M,
      step: 'snapshot',
      source: 'Overture buildings 100 m grid',
    });
  }
  return cells;
}

/**
 * @deprecated Prefer gridHabitation + habitationFromGrid. Kept for tests that
 * still exercise adjacent-cell cluster merge of dense footprints.
 */
export function clusterHabitation(buildings = [], { minCount = HABITATION_MIN_COUNT, radiusM = HABITATION_DENSITY_M } = {}) {
  const cells = gridHabitation(buildings, { cellDeg: radiusM / 111320 });
  return cells
    .filter(c => c.buildingCount >= minCount)
    .map(c => ({
      id: `habitation:${c.lon.toFixed(5)},${c.lat.toFixed(5)}`,
      name: `Building cluster (${c.buildingCount})`,
      kind: 'village',
      place: 'village',
      basis: 'building_cluster',
      buildingCount: c.buildingCount,
      lon: c.lon,
      lat: c.lat,
      geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
      point: { type: 'Point', coordinates: [c.lon, c.lat] },
      step: 'snapshot',
      source: 'Overture buildings ≥10 within 150 m',
    }));
}

function cellCoords(v) {
  if (Number.isFinite(v.lon) && Number.isFinite(v.lat)) return [v.lon, v.lat];
  if (v.point?.coordinates) return v.point.coordinates;
  if (v.geometry?.type === 'Point') return v.geometry.coordinates;
  if (v.properties && Number.isFinite(v.properties.lon)) return [v.properties.lon, v.properties.lat];
  if (v.geometry?.coordinates && typeof v.geometry.coordinates[0] === 'number') return v.geometry.coordinates;
  return null;
}

function cellCount(v) {
  return v.buildingCount ?? v.properties?.buildingCount ?? v.count ?? 0;
}

/**
 * Setback distance: nearest 100 m cell with buildingCount ≥ minCount
 * (default 10; density scale documented as ≤150 m).
 */
export function habitationFromGrid(pt, cells = [], { minCount = HABITATION_MIN_COUNT } = {}) {
  let best = null;
  for (const v of cells) {
    const count = cellCount(v);
    if (count < minCount) continue;
    const c = cellCoords(v);
    if (!c) continue;
    const d = haversineKm(pt, c);
    if (!best || d < best.km) {
      best = {
        km: +d.toFixed(3),
        basis: 'habitation_grid',
        name: v.name || v.properties?.name || `Habitation cell (${count} buildings)`,
        kind: 'habitation',
        buildingCount: count,
        cellM: v.cellM || v.properties?.cellM || HABITATION_CELL_M,
        step: v.step || v.properties?.step || 'snapshot',
        source: v.source || v.properties?.source || 'Overture 100 m habitation grid',
      };
    }
  }
  return best;
}

/** @deprecated Alias — settlements tiles now feed habitationFromGrid. */
export function habitationFromOverture(pt, settlements = []) {
  const fromGrid = habitationFromGrid(pt, settlements);
  if (fromGrid) return fromGrid;
  // Legacy building_cluster settlement points (Madhira seed).
  let best = null;
  for (const v of settlements) {
    const c = cellCoords(v);
    if (!c) continue;
    const count = cellCount(v);
    if (count > 0 && count < HABITATION_MIN_COUNT && v.basis !== 'building_cluster' && v.properties?.basis !== 'building_cluster') continue;
    if (v.basis !== 'building_cluster' && v.properties?.basis !== 'building_cluster' && count < HABITATION_MIN_COUNT) continue;
    const d = haversineKm(pt, c);
    if (!best || d < best.km) {
      best = {
        km: +d.toFixed(3),
        basis: 'building_cluster',
        name: v.name || v.properties?.name || 'Village cluster',
        kind: 'village',
        buildingCount: count || undefined,
        step: v.step || v.properties?.step || 'snapshot',
        source: v.source || v.properties?.source || 'Overture building cluster',
      };
    }
  }
  return best;
}

/** Dedupe industry leads within radiusM (default 250 m). Prefer government sources. */
export function dedupeIndustryLeads(leads = [], radiusM = 250) {
  const rank = (x) => {
    const s = String(x.source || x.sourceId || '').toLowerCase();
    if (/apiic|tgrac|ocmms|udyam/.test(s)) return 0;
    if (/overture/.test(s)) return 1;
    return 2;
  };
  const sorted = [...leads].sort((a, b) => rank(a) - rank(b) || (a.d ?? 0) - (b.d ?? 0));
  const kept = [];
  for (const lead of sorted) {
    const at = lead.at || lead.coords || (Number.isFinite(lead.lon) ? [lead.lon, lead.lat] : null);
    if (!at) { kept.push(lead); continue; }
    const dup = kept.find(k => {
      const kat = k.at || k.coords || (Number.isFinite(k.lon) ? [k.lon, k.lat] : null);
      return kat && haversineKm(at, kat) * 1000 <= radiusM;
    });
    if (!dup) kept.push({ ...lead, at, step: lead.step || 'live' });
  }
  return kept;
}

/** Road access from Overture class + surface. */
export function overtureRoadAccess(roads = [], classes = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary']) {
  const allowed = new Set(classes);
  const hits = roads.filter(r => {
    const cls = r.class || r.highway || r.properties?.class;
    const surface = r.surface || r.properties?.surface || '';
    const pavedOk = !surface || /paved|asphalt|concrete|chipseal/i.test(surface) || allowed.has(cls);
    return Number.isFinite(r.d) && allowed.has(cls) && pavedOk;
  });
  if (!hits.length) return { km: null, step: 'missing', source: 'Overture roads' };
  const best = hits.reduce((a, b) => (a.d < b.d ? a : b));
  return {
    km: best.d,
    class: best.class || best.highway,
    surface: best.surface || 'paved',
    step: best.step || 'snapshot',
    source: best.source || 'Overture transportation',
  };
}
