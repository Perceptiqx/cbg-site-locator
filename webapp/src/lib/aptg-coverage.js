/**
 * AP + Telangana service boundary (WGS84). Pins outside this box or at sea skip live analysis.
 */
import { APTG_GRID_BBOX } from '../config/boot-constants.js';
import { pointInFeature } from './geo-poly.js';

export const OUTSIDE_MANDAL_MESSAGE = 'Outside coverage: not within an Andhra Pradesh or Telangana mandal.';

const [MIN_LON, MIN_LAT, MAX_LON, MAX_LAT] = APTG_GRID_BBOX;

export function inAptgCoverage(lon, lat) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
  return lon >= MIN_LON && lon <= MAX_LON && lat >= MIN_LAT && lat <= MAX_LAT;
}

/** Conservative land mask: reject open ocean / far offshore (no mandal coverage expected). */
export function isLikelySea(lon, lat) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return true;
  if (lat < 12.8 || lat > 19.9 || lon < 77.0 || lon > 84.8) return false;
  // Bay of Bengal east of AP/TG coast rough envelope
  if (lon > 84.2 && lat < 18.5) return true;
  return false;
}

export function coverageRejectReason(lon, lat) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return 'Invalid coordinates';
  if (isLikelySea(lon, lat)) return 'Outside coverage: sea';
  if (!inAptgCoverage(lon, lat)) return 'Outside coverage: Andhra Pradesh and Telangana only';
  return null;
}

let _mandalsFc = null;
let _mandalsLoad = null;

/** Static mandal polygon download; hung fetches must not leave the panel on “Confirming location…” forever. */
export const MANDAL_GEOJSON_TIMEOUT_MS = 30_000;

function dataUrl(path) {
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  return `${base.replace(/\/?$/, '/')}${path.replace(/^\//, '')}`;
}

export function mandalFcUsable(fc) {
  return fc?.type === 'FeatureCollection' && Array.isArray(fc.features) && fc.features.length > 0;
}

/** Load ADM3 mandal polygons (browser); cached for pin-in-mandal checks. */
export function loadAptgMandalsGeojson(fetchImpl = fetch) {
  if (_mandalsFc && mandalFcUsable(_mandalsFc)) return Promise.resolve(_mandalsFc);
  if (!_mandalsLoad) {
    _mandalsLoad = fetchImpl(dataUrl('data/mandals_ap_tg.geojson'), {
      signal: AbortSignal.timeout(MANDAL_GEOJSON_TIMEOUT_MS),
    })
      .then((r) => {
        if (!r.ok) throw new Error(`Mandal map HTTP ${r.status}`);
        return r.json();
      })
      .then((fc) => {
        if (!mandalFcUsable(fc)) throw new Error('Mandal map empty or malformed');
        _mandalsFc = fc;
        return fc;
      })
      .catch((e) => { _mandalsLoad = null; _mandalsFc = null; throw e; });
  }
  return _mandalsLoad;
}

export function pinInAptgMandal(lon, lat, mandalsFc = _mandalsFc) {
  if (!mandalsFc?.features?.length || !Number.isFinite(lon) || !Number.isFinite(lat)) return false;
  for (const f of mandalsFc.features) {
    const st = f.properties?.state;
    if (st !== 'Andhra Pradesh' && st !== 'Telangana') continue;
    if (pointInFeature(lon, lat, f)) return true;
  }
  return false;
}

export function mandalCoverageRejectReason(lon, lat, mandalsFc) {
  if (coverageRejectReason(lon, lat)) return null;
  if (!mandalFcUsable(mandalsFc)) return null;
  return pinInAptgMandal(lon, lat, mandalsFc) ? null : OUTSIDE_MANDAL_MESSAGE;
}

/** Test isolation: in-flight mandal fetch must not leak across mountFeasibility cases. */
export function resetAptgMandalsCacheForTests() {
  _mandalsFc = null;
  _mandalsLoad = null;
}