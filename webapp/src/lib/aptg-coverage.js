/**
 * AP + Telangana service boundary (WGS84). Pins outside this box or at sea skip live analysis.
 */
import { APTG_GRID_BBOX } from '../config/boot-constants.js';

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

/** After reverse-geocode: AP/TG states only (bbox alone admits neighbouring Karnataka/Maharashtra edge pins). */
export function isAptgState(state) {
  return /andhra\s+pradesh|telangana/i.test(String(state || '').trim());
}