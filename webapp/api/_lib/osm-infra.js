/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
/**
 * Model 8.6 — OSM infra via 0.25° tiled snapshots (async).
 * /api/osm serves power / water / roads from tiles; Overpass is fallback only.
 * Monolithic osm_infra_{ap,tg}.geojson.gz removed once tiles live.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { km, kmToSegment } from './util.js';
import {
  TILES_ROOT, loadTileIndex, loadTilesNear, tilesForPoint, ensureTilesIndex,
} from './tiles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAP = path.resolve(__dirname, '../../public/data/snapshots');

/** Approximate state membership for routing / industry (border pins may hit both). */
export const STATE_BBOX = {
  TG: [77.15, 15.75, 81.85, 19.95],
  AP: [76.55, 12.55, 84.85, 19.25],
};

function inBox([lon, lat], [w, s, e, n]) {
  return lon >= w && lon <= e && lat >= s && lat <= n;
}

export function statesForPoint(pt) {
  const out = [];
  if (inBox(pt, STATE_BBOX.TG)) out.push('TG');
  if (inBox(pt, STATE_BBOX.AP)) out.push('AP');
  return out.length ? out : ['AP', 'TG'];
}

/** Sync presence check — index.json must exist and list the layer. */
export function snapshotHasLayer(states, layer) {
  void states;
  try {
    const idxPath = path.join(TILES_ROOT, 'index.json');
    if (!fs.existsSync(idxPath)) return false;
    const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    return (idx?.layers?.[layer]?.tileCount || idx?.layers?.[layer]?.tiles?.length || 0) > 0;
  } catch {
    return false;
  }
}

export function snapshotMeta(states) {
  void states;
  try {
    const idx = JSON.parse(fs.readFileSync(path.join(TILES_ROOT, 'index.json'), 'utf8'));
    return Object.entries(idx.layers || {}).map(([layer, row]) => ({
      layer,
      count: row.count || 0,
      tileCount: row.tileCount || row.tiles?.length || 0,
      asOf: idx.asOf,
      source: idx.source,
      sourceUrl: idx.sourceUrl,
      step: 'snapshot',
    }));
  } catch {
    return [];
  }
}

const centreOf = (geom) => {
  if (!geom) return null;
  if (geom.type === 'Point') return geom.coordinates;
  if (geom.type === 'LineString' && geom.coordinates?.length) {
    return geom.coordinates[Math.floor(geom.coordinates.length / 2)];
  }
  if (geom.type === 'Polygon' && geom.coordinates?.[0]?.length) {
    const ring = geom.coordinates[0];
    let x = 0, y = 0, n = 0;
    for (const c of ring) { x += c[0]; y += c[1]; n += 1; }
    return n ? [x / n, y / n] : null;
  }
  if (geom.type === 'MultiLineString') {
    const line = geom.coordinates?.[0];
    return line?.length ? line[Math.floor(line.length / 2)] : null;
  }
  return null;
};

const kv = (v) => {
  const n = String(v || '').split(/[;,]/).map(s => parseFloat(s)).filter(isFinite);
  return n.length ? Math.max(...n) / (Math.max(...n) >= 1000 ? 1000 : 1) : null;
};

function nearestOnCoords(pt, coords) {
  let best = { d: Infinity, at: null };
  for (let i = 1; i < coords.length; i++) {
    if (!coords[i - 1] || !coords[i]) continue;
    const s = kmToSegment(pt, coords[i - 1], coords[i]);
    if (s.d < best.d) best = s;
  }
  for (const p of coords) {
    if (!p) continue;
    const d = km(pt, p);
    if (d < best.d) best = { d, at: p };
  }
  return best;
}

function geomCoords(geom) {
  if (!geom) return [];
  if (geom.type === 'LineString') return geom.coordinates || [];
  if (geom.type === 'MultiLineString') return (geom.coordinates || []).flat();
  if (geom.type === 'Polygon') return geom.coordinates?.[0] || [];
  if (geom.type === 'Point') return [geom.coordinates];
  return [];
}

function packFromFeatures(pt, part, features, meta) {
  const radii = {
    power: { station: 30, line: 12 },
    water: 12,
    roads: 8,
  };
  const substations = [], lines = [], water = [], roads = [];

  for (const f of features) {
    const p = f.properties || {}, geom = f.geometry;
    if (part === 'power') {
      const kind = p.kind || p.power;
      if (kind === 'plant') continue;
      if (kind === 'substation') {
        const c = centreOf(geom); if (!c) continue;
        const d = km(pt, c); if (d > radii.power.station) continue;
        const voltage_kv = p.voltage_kv ?? kv(p.voltage);
        const voltages_kv = Array.isArray(p.voltages_kv) ? p.voltages_kv
          : String(p.voltage || '').split(/[;,]/).map(Number).filter(v => v > 0).map(v => v >= 1000 ? v / 1000 : v);
        substations.push({
          id: p.osm_id || p.id || `tile:ss:${substations.length}`,
          kind: 'substation', name: p.name || p.operator || 'Substation',
          voltage_kv, voltages_kv, operator: p.operator || '', sub_type: p.substation || '',
          at: c, d: +d.toFixed(2), source: 'snapshot', step: 'snapshot',
        });
      } else if (/^(line|minor_line|cable)$/.test(kind || '')) {
        const coords = geomCoords(geom);
        const n = nearestOnCoords(pt, coords); if (!n.at || n.d > radii.power.line) continue;
        const voltage_kv = p.voltage_kv ?? kv(p.voltage);
        const voltages_kv = Array.isArray(p.voltages_kv) ? p.voltages_kv
          : String(p.voltage || '').split(/[;,]/).map(Number).filter(v => v > 0).map(v => v >= 1000 ? v / 1000 : v);
        lines.push({
          id: p.osm_id || p.id || `tile:L${lines.length}`,
          kind, voltage_kv, voltages_kv, voltage_inferred: false,
          name: p.name || p.ref || '', operator: p.operator || '',
          geometry: coords, at: n.at, d: +n.d.toFixed(2), source: 'snapshot', step: 'snapshot',
        });
      }
    } else if (part === 'water') {
      const coords = geomCoords(geom);
      const n = nearestOnCoords(pt, coords);
      const c = n.at || centreOf(geom); if (!c) continue;
      const d = n.at ? n.d : km(pt, c); if (d > radii.water) continue;
      const kind = p.waterway || p.water || p.kind || 'water';
      water.push({
        name: p.name || kind || 'Water body',
        kind,
        water: p.water || null,
        natural: p.natural || null,
        impounded: !!(p.impounded || /^(reservoir|basin|pond|tank)$/i.test(p.water || '') || /^(reservoir|basin)$/i.test(kind)),
        at: c, d: +d.toFixed(2),
        geometry: coords.length > 1 ? coords : undefined,
        source: 'snapshot', step: 'snapshot',
      });
    } else if (part === 'roads') {
      const hw = p.highway || p.class || p.kind;
      const surface = String(p.surface || '').toLowerCase();
      const pavedDistrict = /^(unclassified|residential|road)$/.test(hw || '')
        && /^(paved|asphalt|concrete|cement|chipseal|paving_stones)$/.test(surface);
      if (!/^(motorway|trunk|primary|secondary|tertiary)$/.test(hw || '') && !pavedDistrict) continue;
      const coords = geomCoords(geom);
      const n = nearestOnCoords(pt, coords); if (!n.at || n.d > radii.roads + 2.5) continue;
      roads.push({
        id: p.osm_id || p.id || `tile:R${roads.length}`,
        class: hw, name: p.name || '', ref: p.ref || '', surface: p.surface || null,
        at: n.at, d: +n.d.toFixed(2), source: 'snapshot', step: 'snapshot',
      });
    }
  }

  const byD = (a, b) => a.d - b.d;
  const dedupe = (list) => {
    const seen = new Set();
    return list.filter(x => {
      const id = x.id || `${x.at?.[0]},${x.at?.[1]}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  };

  return {
    ok: true,
    source: meta.source || 'OSM infra tiled snapshot',
    sourceUrl: meta.sourceUrl,
    asOf: meta.asOf,
    mirror: 'snapshot',
    ms: meta.ms || 0,
    fromSnapshot: true,
    step: 'snapshot',
    tiles: meta.keys || [],
    substations: dedupe(substations).sort(byD),
    lines: dedupe(lines).sort(byD),
    water: water.sort(byD),
    roads: dedupe(roads).sort(byD),
  };
}

/**
 * Async query of tiled snapshot features near a pin for one part (power|water|roads).
 */
export async function querySnapshot(pt, part, { radiusKm, states = statesForPoint(pt) } = {}) {
  void states;
  const radii = {
    power: Math.max(radiusKm?.station ?? 30, radiusKm?.line ?? 12),
    water: radiusKm?.water ?? 12,
    roads: (radiusKm?.roads ?? 8) + 2.5,
  };
  const r = radii[part] ?? 12;
  const pack = await loadTilesNear(part, pt[0], pt[1], r);
  if (!pack.features.length) return null;
  return packFromFeatures(pt, part, pack.features, pack);
}

/** Reservoir / basin polygons for flood drain filtering (async tiles). */
export async function impoundmentFeatures(pt, { radiusKm = 5 } = {}) {
  const pack = await loadTilesNear('water', pt[0], pt[1], radiusKm);
  const out = [];
  for (const f of pack.features) {
    const p = f.properties || {};
    const impounded = !!(p.impounded || /^(reservoir|basin|pond|tank)$/i.test(p.water || '')
      || /^(reservoir|basin)$/i.test(p.waterway || p.kind || ''));
    if (!impounded) continue;
    const c = centreOf(f.geometry); if (!c) continue;
    if (km(pt, c) > radiusKm) continue;
    out.push({ ...f, at: c, d: km(pt, c), step: 'snapshot' });
  }
  return out;
}

/** Flowing waterways (river/canal/stream) for outflow checks. */
export async function flowingWaterways(pt, { radiusKm = 5 } = {}) {
  const pack = await loadTilesNear('water', pt[0], pt[1], radiusKm);
  const out = [];
  for (const f of pack.features) {
    const p = f.properties || {};
    const kind = p.waterway || p.kind;
    if (!/^(river|canal|stream)$/i.test(kind || '')) continue;
    const coords = geomCoords(f.geometry);
    const n = nearestOnCoords(pt, coords);
    if (!n.at || n.d > radiusKm) continue;
    out.push({ at: n.at, d: n.d, kind, name: p.name || kind, step: 'snapshot' });
  }
  return out.sort((a, b) => a.d - b.d);
}

export function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInImpoundment(cell, impoundments) {
  for (const f of impoundments) {
    const geom = f.geometry;
    if (!geom) continue;
    if (geom.type === 'Polygon' && geom.coordinates?.[0] && pointInRing(cell, geom.coordinates[0])) return true;
    if (geom.type === 'Point' && f.at && km(cell, f.at) < 0.15) return true;
    if (f.at && km(cell, f.at) < 0.2 && f.properties?.water) return true;
  }
  return false;
}

export const _test = {
  async reset() {
    const { _test: tilesTest } = await import('./tiles.js');
    tilesTest.reset();
  },
  kv,
  tilesForPoint,
  ensureTilesIndex,
  SNAP,
};
