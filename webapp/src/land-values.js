import SNAPSHOT from '../public/data/snapshots/land_values.json' with { type: 'json' };
import { PROJECT_COST } from './config/model-config.js';

const fin = Number.isFinite;
const norm = value => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const median = values => {
  const rows = values.filter(fin).sort((a, b) => a - b);
  if (!rows.length) return null;
  const i = (rows.length - 1) / 2;
  return rows.length % 2 ? rows[i] : (rows[Math.floor(i)] + rows[Math.ceil(i)]) / 2;
};
const point = pin => Array.isArray(pin) ? pin
  : fin(pin?.lon) && fin(pin?.lat) ? [pin.lon, pin.lat]
    : null;
const distanceKm = (a, b) => {
  const p = point(a);
  if (!p || !fin(b?.lon) || !fin(b?.lat)) return Infinity;
  const rad = n => n * Math.PI / 180;
  const dLat = rad(b.lat - p[1]), dLon = rad(b.lon - p[0]);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(p[1])) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(x));
};

/** Road-distance multiplier declared in the snapshot; closer all-weather-road access carries a premium. */
export function roadDistanceFactor(roadKm, snapshot = SNAPSHOT) {
  if (!fin(roadKm)) return 1;
  const bands = snapshot?.roadDistanceFactors || [];
  const hit = bands.find(row => roadKm <= row.maxKm);
  return hit?.factor ?? bands.at(-1)?.factor ?? 1;
}

/**
 * Explainable plant-land planning value. IGRS rows win when the Mac harvest exists;
 * interim rows are explicitly `step: estimate`. District matching uses the median of
 * its mandals; coordinates are only a last local fallback.
 */
export function landValueAssessment(pin, { mandal, district, roadKm, snapshot = SNAPSHOT } = {}) {
  const records = (snapshot?.records || []).filter(row => fin(row.medianLakhPerAcre) && row.medianLakhPerAcre > 0);
  const m = norm(mandal), d = norm(district);
  let candidates = m ? records.filter(row => norm(row.mandal) === m && (!d || norm(row.district) === d)) : [];
  let match = 'mandal';
  if (!candidates.length && d) {
    candidates = records.filter(row => norm(row.district) === d);
    match = 'district median';
  }
  if (!candidates.length && point(pin)) {
    const nearest = records.map(row => ({ row, km: distanceKm(pin, row) })).sort((a, b) => a.km - b.km)[0];
    if (nearest && nearest.km <= (snapshot?.nearestMandalMaxKm ?? 60)) {
      candidates = [nearest.row];
      match = `nearest mandal (${nearest.km.toFixed(1)} km)`;
    }
  }
  const base = median(candidates.map(row => row.medianLakhPerAcre));
  if (!fin(base)) {
    return {
      value: PROJECT_COST.landLakhPerAcre,
      base: PROJECT_COST.landLakhPerAcre,
      factor: 1,
      step: 'estimate',
      match: 'project-cost fallback',
      source: 'feedstock_library project_cost_priors (no land-value median matched)',
      recordCount: 0,
    };
  }
  const factor = roadDistanceFactor(roadKm, snapshot);
  return {
    value: +(base * factor).toFixed(2),
    base: +base.toFixed(2),
    factor,
    step: candidates.every(row => row.step === 'live') ? 'live' : 'estimate',
    match,
    source: [...new Set(candidates.map(row => row.source).filter(Boolean))].join('; ') || snapshot.source,
    recordCount: candidates.length,
    asOf: snapshot.asOf || null,
  };
}

export function landLakhPerAcre(pin, options = {}) {
  return landValueAssessment(pin, options).value;
}

export { SNAPSHOT as LAND_VALUES_SNAPSHOT };
