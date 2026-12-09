// Habitation setback: Overture building cluster → building footprint → OSM residential → place node.
import { HABITATION_SETBACK } from './config/model-config.js';
import { km } from './lib/geo.js';
import { habitationFromOverture } from '../shared/overture-habitation.js';

/** Approximate distance from pin to a building cell/footprint centre, less half sqrt(area) as edge proxy. */
function buildingEdgeKm(pt, b) {
  const c = b.at || b.c || (Number.isFinite(b.lon) && Number.isFinite(b.lat) ? [b.lon, b.lat] : null);
  if (!c) return null;
  const centreKm = km(pt, c);
  const area = b.areaM2 ?? b.footprintAreaM2 ?? 0;
  const halfEdgeKm = area > 0 ? Math.sqrt(area) / 2 / 1000 : 0;
  return Math.max(0, centreKm - halfEdgeKm);
}

/**
 * Pick nearest habitation distance with basis label.
 * @returns {{ km: number|null, basis: 'building'|'residential'|'place'|null, name?: string, kind?: string }}
 */
export function habitationDistance(pt, live = {}) {
  if (!pt) return { km: null, basis: null };

  // Model 8.6: Overture building-cluster villages (≥10 footprints in 150 m).
  const clusters = live.settlements || live.overture?.settlements || live.osm?.settlements || [];
  const fromOverture = habitationFromOverture(pt, clusters);
  if (fromOverture && Number.isFinite(fromOverture.km)) return fromOverture;

  const buildings = live.buildings?.nearest || live.buildings?.cells || live.osm?.buildings || [];
  let bestB = null, bestBd = Infinity;
  for (const b of buildings) {
    const d = buildingEdgeKm(pt, b);
    if (d != null && d < bestBd) { bestBd = d; bestB = b; }
  }
  if (bestB && Number.isFinite(bestBd)) {
    return { km: +bestBd.toFixed(3), basis: 'building', name: bestB.name || 'Building footprint', kind: 'building', step: bestB.step || 'snapshot' };
  }
  const res = live.osm?.residential?.[0];
  if (res && Number.isFinite(res.d)) {
    return { km: +res.d.toFixed(3), basis: 'residential', name: res.name || 'Residential area', kind: res.kind || 'residential', step: res.step || 'live' };
  }
  const place = live.osm?.villages?.[0] || live.osm?.places?.[0];
  if (place && Number.isFinite(place.d)) {
    return { km: +place.d.toFixed(3), basis: 'place', name: place.name || 'Settlement', kind: place.kind || place.place || 'place', step: place.step || 'live' };
  }
  // places.ok false / missing → unknown (widens range; never lowers score)
  if (live.osm?.parts?.places?.ok === false || live.err?.osm) return { km: null, basis: null, step: 'missing' };
  return { km: null, basis: null, step: 'missing' };
}

/**
 * Gate for habitation setback.
 * Below regulatoryKm → critical fail; below judgement km only → review; unknown → pending.
 */
export function setbackGate(H, cfg = HABITATION_SETBACK, field) {
  const judgement = cfg.km ?? 1.5;
  const regulatory = cfg.regulatoryKm;
  const d = H?.km, basis = H?.basis;
  const basisNote = basis === 'building' ? 'building footprint edge' : basis === 'residential' ? 'OSM residential polygon edge' : basis === 'place' ? 'OSM place node' : 'unknown basis';

  if (field === 'pass' || field === 'fail') {
    return { ok: field === 'pass', kind: 'setback', status: field, severity: field === 'fail' ? 'critical' : null, text: `Habitation setback: field check ${field} (${d == null ? 'distance pending' : `${d.toFixed(2)} km on ${basisNote}`}; judgement ${judgement} km).` };
  }
  if (d == null) {
    return { ok: null, kind: 'setback', status: 'pending', severity: null, text: 'Habitation / setback verification pending.' };
  }
  if (regulatory != null && d < regulatory) {
    return { ok: false, kind: 'setback', status: 'fail', severity: 'critical', text: `Mapped habitation ${d.toFixed(2)} km (${basisNote}) below regulatory setback ${regulatory} km.` };
  }
  if (d < judgement) {
    return { ok: null, kind: 'setback', status: 'review', severity: 'material', text: `Mapped habitation ${d.toFixed(2)} km (${basisNote}) below judgement setback ${judgement} km${regulatory == null ? ' (no regulatory km entered)' : ''}. Material — confirm boundaries.` };
  }
  return { ok: true, kind: 'setback', status: 'pass', severity: null, text: `Mapped habitation ${d.toFixed(2)} km (${basisNote}); judgement setback ${judgement} km. Verify boundaries.` };
}
