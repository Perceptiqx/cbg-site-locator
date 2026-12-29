/**
 * api-replay fixture URLs were recorded with lat/lon rounded to 0.01° (cacheCoordParams).
 * Exact-pin work (bc-ad2d70ad) will move to 5 decimals on several APIs — adjust decimals here only.
 */
import { round01 } from '../../src/lib/cache-coords.js';

const LATLON_DECIMALS = 2;

/** @param {[number, number]} pt [lon, lat] */
export function replayQueryCoords(pt) {
  const [lon, lat] = pt;
  const f = (n) => round01(n).toFixed(LATLON_DECIMALS);
  return { lat: f(lat), lon: f(lon) };
}

/** `lat=..&lon=..` fragment for substring lookups in replay maps. */
export function replayLatLonFragment(pt) {
  const { lat, lon } = replayQueryCoords(pt);
  return `lat=${lat}&lon=${lon}`;
}

function partsSetFromKey(key) {
  const m = String(key).match(/[?&]parts=([^&]+)/);
  return m ? new Set(m[1].split(',').map((p) => p.trim()).filter(Boolean)) : null;
}

function latLonMatchKey(key, pt) {
  const { lat, lon } = replayQueryCoords(pt);
  return String(key).includes(`lat=${lat}`) && String(key).includes(`lon=${lon}`);
}

/** Find replay entry key for /api/osm (parts order in recordings may differ from live requests). */
export function findReplayOsmKey(keys, pt, { livestock = false } = {}) {
  const want = livestock ? new Set(['livestock']) : null;
  const candidates = keys.filter((k) => k.startsWith('GET /api/osm?') && latLonMatchKey(k, pt));
  if (livestock) {
    return candidates.find((k) => {
      const ps = partsSetFromKey(k);
      return ps && ps.size === 1 && ps.has('livestock');
    });
  }
  return candidates.find((k) => {
    const ps = partsSetFromKey(k);
    return ps && !ps.has('livestock') && ps.size > 1;
  }) || candidates.find((k) => !String(k).includes('parts=livestock'));
}