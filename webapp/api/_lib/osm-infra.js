/**
 * Model 8.5.2 — weekly Geofabrik AP/TG OSM infra snapshots.
 * /api/osm serves power / water / roads from these files; Overpass is fallback only.
 * Snapshots ship as .geojson.gz (plain .geojson also accepted).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { km, kmToSegment } from './util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAP = path.resolve(__dirname, '../../public/data/snapshots');

export const OSM_INFRA_FILES = {
  AP: 'osm_infra_ap.geojson.gz',
  TG: 'osm_infra_tg.geojson.gz',
};

/** Approximate state membership for snapshot routing (border pins may hit both). */
export const STATE_BBOX = {
  TG: [77.15, 15.75, 81.85, 19.95],
  AP: [76.55, 12.55, 84.85, 19.25],
};

const cache = new Map();

function inBox([lon, lat], [w, s, e, n]) {
  return lon >= w && lon <= e && lat >= s && lat <= n;
}

export function statesForPoint(pt) {
  const out = [];
  if (inBox(pt, STATE_BBOX.TG)) out.push('TG');
  if (inBox(pt, STATE_BBOX.AP)) out.push('AP');
  return out.length ? out : ['AP', 'TG'];
}

function resolveSnapPath(file) {
  const primary = path.join(SNAP, file);
  if (fs.existsSync(primary)) return primary;
  // Accept uncompressed sibling when developers write plain GeoJSON.
  const plain = primary.replace(/\.gz$/, '');
  if (plain !== primary && fs.existsSync(plain)) return plain;
  const gz = primary.endsWith('.gz') ? primary : `${primary}.gz`;
  if (fs.existsSync(gz)) return gz;
  return null;
}

function readSnap(file) {
  if (cache.has(file)) return cache.get(file);
  const p = resolveSnapPath(file);
  if (!p) {
    cache.set(file, null);
    return null;
  }
  try {
    const buf = fs.readFileSync(p);
    const text = p.endsWith('.gz') ? zlib.gunzipSync(buf).toString('utf8') : buf.toString('utf8');
    const j = JSON.parse(text);
    const features = Array.isArray(j.features) ? j.features : [];
    const byLayer = { power: [], water: [], roads: [], waterway: [] };
    for (const f of features) {
      const layer = f.properties?.layer || f.properties?.kind_group;
      if (layer === 'power') byLayer.power.push(f);
      else if (layer === 'water' || layer === 'waterway') byLayer.water.push(f);
      else if (layer === 'roads' || layer === 'highway') byLayer.roads.push(f);
    }
    const meta = {
      asOf: j.asOf || j.properties?.asOf || j.snapshotDate || null,
      source: j.source || j.properties?.source || 'OSM infra snapshot',
      sourceUrl: j.sourceUrl || j.properties?.sourceUrl || '',
      count: features.length,
      byLayer,
      features,
    };
    cache.set(file, meta);
    return meta;
  } catch {
    cache.set(file, null);
    return null;
  }
}

/** True when a dated snapshot file exists and has at least one feature for the layer. */
export function snapshotHasLayer(states, layer) {
  for (const st of states) {
    const snap = readSnap(OSM_INFRA_FILES[st]);
    if (snap?.byLayer?.[layer]?.length) return true;
  }
  return false;
}

export function snapshotMeta(states) {
  const rows = states.map(st => ({ state: st, ...(readSnap(OSM_INFRA_FILES[st]) || { count: 0 }) }));
  return rows;
}

const centreOf = (geom) => {
  if (!geom) return null;
  if (geom.type === 'Point') return geom.coordinates;
  if (geom.type === 'LineString' && geom.coordinates?.length) {
    const i = Math.floor(geom.coordinates.length / 2);
    return geom.coordinates[i];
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

/**
 * Query snapshot features near a pin for one part (power|water|roads).
 * Excludes power=plant from substations (kept only if explicitly requested).
 */
export function querySnapshot(pt, part, { radiusKm, states = statesForPoint(pt) } = {}) {
  const radii = {
    power: { station: radiusKm?.station ?? 30, line: radiusKm?.line ?? 12 },
    water: radiusKm?.water ?? 12,
    roads: radiusKm?.roads ?? 8,
  };
  const substations = [], lines = [], water = [], roads = [];
  let asOf = null, source = null, sourceUrl = null, used = false;

  for (const st of states) {
    const snap = readSnap(OSM_INFRA_FILES[st]);
    if (!snap?.byLayer?.[part]?.length) continue;
    used = true;
    asOf = asOf || snap.asOf;
    source = source || snap.source;
    sourceUrl = sourceUrl || snap.sourceUrl;
    for (const f of snap.byLayer[part]) {
      const p = f.properties || {}, geom = f.geometry;
      if (part === 'power') {
        const kind = p.kind || p.power;
        if (kind === 'plant') continue; // Model 8.5.2: never nearest-substation from plants
        if (kind === 'substation') {
          const c = centreOf(geom); if (!c) continue;
          const d = km(pt, c); if (d > radii.power.station) continue;
          const voltage_kv = p.voltage_kv ?? kv(p.voltage);
          const voltages_kv = Array.isArray(p.voltages_kv) ? p.voltages_kv
            : String(p.voltage || '').split(/[;,]/).map(Number).filter(v => v > 0).map(v => v >= 1000 ? v / 1000 : v);
          substations.push({
            id: p.osm_id || p.id || `snap:${st}:${substations.length}`,
            kind: 'substation', name: p.name || p.operator || 'Substation',
            voltage_kv, voltages_kv, operator: p.operator || '', sub_type: p.substation || '',
            at: c, d: +d.toFixed(2), source: 'snapshot', state: st,
          });
        } else if (/^(line|minor_line|cable)$/.test(kind || '')) {
          const coords = geomCoords(geom);
          const n = nearestOnCoords(pt, coords); if (!n.at || n.d > radii.power.line) continue;
          const voltage_kv = p.voltage_kv ?? kv(p.voltage);
          const voltages_kv = Array.isArray(p.voltages_kv) ? p.voltages_kv
            : String(p.voltage || '').split(/[;,]/).map(Number).filter(v => v > 0).map(v => v >= 1000 ? v / 1000 : v);
          lines.push({
            id: p.osm_id || p.id || `snap:${st}:L${lines.length}`,
            kind, voltage_kv, voltages_kv, voltage_inferred: false,
            name: p.name || p.ref || '', operator: p.operator || '',
            geometry: coords, at: n.at, d: +n.d.toFixed(2), source: 'snapshot', state: st,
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
          source: 'snapshot', state: st,
        });
      } else if (part === 'roads') {
        const hw = p.highway || p.class || p.kind;
        if (!/^(motorway|trunk|primary|secondary|tertiary)$/.test(hw || '')) continue;
        const coords = geomCoords(geom);
        const n = nearestOnCoords(pt, coords); if (!n.at || n.d > radii.roads + 2.5) continue;
        roads.push({
          id: p.osm_id || p.id || `snap:${st}:R${roads.length}`,
          class: hw, name: p.name || '', ref: p.ref || '',
          at: n.at, d: +n.d.toFixed(2), source: 'snapshot', state: st,
        });
      }
    }
  }

  if (!used) return null;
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
    source: source || 'OSM infra snapshot',
    sourceUrl,
    asOf,
    mirror: 'snapshot',
    ms: 0,
    fromSnapshot: true,
    substations: dedupe(substations).sort(byD),
    lines: dedupe(lines).sort(byD),
    water: water.sort(byD),
    roads: dedupe(roads).sort(byD),
  };
}

/** Reservoir / basin polygons for flood drain filtering. */
export function impoundmentFeatures(pt, { radiusKm = 5, states = statesForPoint(pt) } = {}) {
  const out = [];
  for (const st of states) {
    const snap = readSnap(OSM_INFRA_FILES[st]);
    if (!snap?.byLayer?.water) continue;
    for (const f of snap.byLayer.water) {
      const p = f.properties || {};
      const impounded = !!(p.impounded || /^(reservoir|basin|pond|tank)$/i.test(p.water || '')
        || /^(reservoir|basin)$/i.test(p.waterway || p.kind || ''));
      if (!impounded) continue;
      const c = centreOf(f.geometry); if (!c) continue;
      if (km(pt, c) > radiusKm) continue;
      out.push({ ...f, at: c, d: km(pt, c) });
    }
  }
  return out;
}

/** Flowing waterways (river/canal/stream) for outflow checks. */
export function flowingWaterways(pt, { radiusKm = 5, states = statesForPoint(pt) } = {}) {
  const out = [];
  for (const st of states) {
    const snap = readSnap(OSM_INFRA_FILES[st]);
    if (!snap?.byLayer?.water) continue;
    for (const f of snap.byLayer.water) {
      const p = f.properties || {};
      const kind = p.waterway || p.kind;
      if (!/^(river|canal|stream)$/i.test(kind || '')) continue;
      const coords = geomCoords(f.geometry);
      const n = nearestOnCoords(pt, coords);
      if (!n.at || n.d > radiusKm) continue;
      out.push({ at: n.at, d: n.d, kind, name: p.name || kind });
    }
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
  reset() { cache.clear(); },
  readSnap,
  kv,
};
