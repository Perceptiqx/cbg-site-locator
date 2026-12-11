/**
 * Google Open Buildings helpers for Model 9.0.2 setback.
 * Loads precomputed AP+TG pin-neighbourhood tiles when present.
 */
import { BUILDINGS_MIN_CONFIDENCE } from './config/model-config.js';
import { km } from './lib/geo.js';

const DEG = 0.25;

export function buildingsTileId(lon, lat, tileDeg = DEG) {
  const x = Math.floor((lon + 180) / tileDeg);
  const y = Math.floor((lat + 90) / tileDeg);
  return `${x}_${y}`;
}

/** Nearest Open Buildings footprints (confidence ≥ threshold) to a WGS84 point. */
export function nearestOpenBuildings(pt, buildings = [], { minConfidence = BUILDINGS_MIN_CONFIDENCE ?? 0.75, maxKm = 2, limit = 40 } = {}) {
  if (!pt || !buildings?.length) return [];
  const out = [];
  for (const b of buildings) {
    const conf = b.confidence ?? b.conf;
    if (conf != null && Number.isFinite(conf) && conf < minConfidence) continue;
    const c = b.at || b.c || (Number.isFinite(b.lon) && Number.isFinite(b.lat) ? [b.lon, b.lat] : null);
    if (!c) continue;
    const d = Number.isFinite(b.d) ? b.d : km(pt, c);
    if (!Number.isFinite(d) || d > maxKm + 0.2) continue;
    const area = b.areaM2 ?? b.area_in_meters ?? b.footprintAreaM2 ?? 0;
    const halfFoot = area > 0 ? Math.sqrt(area) / 2 / 1000 : 0;
    // Aggregated 250 m cells: subtract half cell edge so distance is edge-to-edge, not centre-to-centre.
    const cellM = b.cellM || (b.count != null ? 250 : 0);
    const halfCell = cellM > 0 ? (cellM / 2) / 1000 : 0;
    const edge = Math.max(0, d - Math.max(halfFoot, halfCell));
    if (edge > maxKm) continue;
    out.push({
      lon: c[0], lat: c[1], at: c,
      d: +edge.toFixed(3),
      areaM2: area,
      confidence: conf ?? null,
      count: b.count ?? null,
      source: 'Google Open Buildings',
      step: b.step || 'snapshot',
    });
  }
  return out.sort((a, b) => a.d - b.d).slice(0, limit);
}
