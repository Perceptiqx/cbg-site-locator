/**
 * Model 8.6 §4 — India-WRIS / OSM water tiles: flood tanks, canal command, FOM context.
 * Prefer WRIS when present; OSM water tiles are the fallback (never silent).
 */
import { km } from './util.js';
import { loadTilesNear } from './tiles.js';

const TANK = /^(reservoir|basin|pond|tank|lake)$/i;
const CANAL = /^(canal|irrigation)$/i;
const FLOW = /^(river|canal|stream)$/i;

function props(f) {
  return f?.properties || f || {};
}

function centre(f) {
  const g = f.geometry;
  if (!g) return f.at || (Number.isFinite(f.lon) ? [f.lon, f.lat] : null);
  if (g.type === 'Point') return g.coordinates;
  if (g.type === 'LineString' && g.coordinates?.length) return g.coordinates[Math.floor(g.coordinates.length / 2)];
  if (g.type === 'Polygon' && g.coordinates?.[0]?.length) {
    const ring = g.coordinates[0];
    let x = 0, y = 0;
    for (const c of ring) { x += c[0]; y += c[1]; }
    return [x / ring.length, y / ring.length];
  }
  return null;
}

function kindOf(f) {
  const p = props(f);
  return p.waterway || p.water || p.kind || p.natural || '';
}

/**
 * Classify nearby water features for flood / irrigation / FOM.
 */
export function classifyWater(pt, features = [], { radiusKm = 12 } = {}) {
  const floodTanks = [], canals = [], flowing = [], bodies = [];
  for (const f of features) {
    const at = centre(f); if (!at) continue;
    const d = km(pt, at); if (d > radiusKm) continue;
    const kind = kindOf(f);
    const p = props(f);
    const row = {
      name: p.name || kind || 'water',
      kind,
      at, d: +d.toFixed(2),
      impounded: !!(p.impounded || TANK.test(p.water || '') || TANK.test(kind)),
      source: p.source || (String(p.id || '').startsWith('wris:') ? 'India-WRIS' : 'OSM water tile'),
      step: p.step || 'snapshot',
    };
    if (row.impounded || TANK.test(kind)) floodTanks.push(row);
    if (CANAL.test(kind) || /wris/i.test(row.source)) canals.push(row);
    if (FLOW.test(kind)) flowing.push(row);
    bodies.push(row);
  }
  const byD = (a, b) => a.d - b.d;
  floodTanks.sort(byD); canals.sort(byD); flowing.sort(byD); bodies.sort(byD);

  // Canal command: ≥1 canal within 5 km → irrigation context for Napier / FOM.
  const canalCommand = {
    inCommand: canals.some(c => c.d <= 5),
    nearestCanalKm: canals[0]?.d ?? null,
    canalCount5km: canals.filter(c => c.d <= 5).length,
    step: canals.length ? 'snapshot' : 'missing',
    source: canals[0]?.source || 'OSM/WRIS water tiles',
  };

  // FOM context: cropland irrigation proxy — canals within 10 km support digestate offtake density.
  const fomContext = {
    canalKm: canals[0]?.d ?? null,
    waterBodyKm: bodies[0]?.d ?? null,
    irrigationLikely: canalCommand.inCommand || (bodies[0] && bodies[0].d <= 3),
    step: bodies.length ? 'snapshot' : 'missing',
    source: 'Water tiles (WRIS preferred, OSM fallback)',
    note: 'Canal/tank proximity is a planning prior for FOM demand; not a sales contract.',
  };

  return {
    floodTanks,
    canals,
    flowing,
    bodies,
    canalCommand,
    fomContext,
    step: features.length ? 'snapshot' : 'missing',
  };
}

/** Load water tiles near a pin and classify. */
export async function waterContextAt(pt, { radiusKm = 12 } = {}) {
  const pack = await loadTilesNear('water', pt[0], pt[1], radiusKm);
  const classified = classifyWater(pt, pack.features, { radiusKm });
  return {
    ...classified,
    asOf: pack.asOf,
    source: pack.source || 'OSM/WRIS water tiles',
    sourceUrl: pack.sourceUrl || 'https://indiawris.gov.in/',
    tiles: pack.keys,
    ms: pack.ms,
    featureCount: pack.features.length,
    // Prefer WRIS-tagged features when present; OSM is fallback.
    preferred: pack.features.some(f => /wris|India-WRIS/i.test(JSON.stringify(f.properties || {})))
      ? 'India-WRIS' : (pack.features.length ? 'OSM' : 'missing'),
  };
}
