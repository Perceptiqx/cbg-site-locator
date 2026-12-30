// Observed NRSC/APSAC flood extents: hit test and nearest distance for floodGate.
import { FLOOD_GATE } from './config/model-config.js';
import { km } from './lib/geo.js';

/** Ray-cast point-in-polygon (ring = [[lon,lat],...]). */
export function pointInRing(pt, ring) {
  const [x, y] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-15) + xi)) inside = !inside;
  }
  return inside;
}

function ringsOf(geom) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [geom.coordinates[0]];
  if (geom.type === 'MultiPolygon') return geom.coordinates.map(p => p[0]);
  return [];
}

/** Distance km from point to nearest vertex of a ring (screening proxy for edge distance). */
function nearestRingKm(pt, ring) {
  let best = Infinity;
  for (const c of ring) best = Math.min(best, km(pt, c));
  return best;
}

/**
 * @param {[number, number]} pt [lon, lat]
 * @param {GeoJSON.FeatureCollection|null} fc observed floods
 * @param {object} [G] flood_gate
 * @returns {{ hit: boolean, events: string[], nearestM: number|null, features: object[] }}
 */
export function observedFloodAt(pt, fc, G = FLOOD_GATE) {
  const bufferM = G.observedBufferM ?? G.bufferM ?? 500;
  const events = [], features = [];
  let nearestM = null, hit = false;
  for (const f of fc?.features || []) {
    const rings = ringsOf(f.geometry);
    let inside = false, dKm = Infinity;
    for (const ring of rings) {
      if (pointInRing(pt, ring)) inside = true;
      dKm = Math.min(dKm, nearestRingKm(pt, ring));
    }
    if (!Number.isFinite(dKm)) continue;
    const dM = dKm * 1000;
    if (inside || dM <= bufferM) {
      const id = f.properties?.id || f.properties?.event || 'event';
      const precision = f.properties?.precision || null;
      const sourceMapId = f.properties?.sourceMapId || f.properties?.mapId || null;
      const official = precision === 'official' && !!sourceMapId;
      events.push(id);
      features.push({ id, event: f.properties?.event, date: f.properties?.date, sourceUrl: f.properties?.sourceUrl, precision, sourceMapId, official, status: f.properties?.status || null, inside, nearestM: +dM.toFixed(0) });
      if (inside) hit = true;
      if (nearestM == null || dM < nearestM) nearestM = +dM.toFixed(0);
    }
  }
  const officialHit = features.some(f => f.inside && f.official);
  return { hit, officialHit, events, nearestM, features };
}

/** Merge observedFlood onto a live flood metrics object. */
export function attachObservedFlood(metrics, pt, fc) {
  if (!metrics || !pt || !fc) return metrics;
  const observedFlood = observedFloodAt(pt, fc);
  return { ...metrics, observedFlood };
}
