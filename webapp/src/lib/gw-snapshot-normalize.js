/**
 * Normalize GW wells snapshot for scoring (age_days vs snapshot asOf, dry_est swing like /api/groundwater).
 */
import { km } from './geo.js';

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null;
};

const DAY = 864e5;

/** Newest YYYY-MM-DD from station latest.t (or raw tail). */
export function newestReadingIso(stations = []) {
  let bestMs = 0;
  let best = '';
  for (const s of stations) {
    const t = s.latest?.t || s.raw?.at(-1)?.t;
    if (!t) continue;
    const ms = Date.parse(t);
    if (!Number.isFinite(ms) || ms > Date.now() + DAY) continue;
    if (ms > bestMs) {
      bestMs = ms;
      best = t.length >= 10 ? t.slice(0, 10) : t;
    }
  }
  return best || null;
}

export function ageDaysFromLatest(latestT, asOfMs) {
  if (!latestT || !Number.isFinite(asOfMs)) return null;
  const tMs = Date.parse(latestT);
  if (!Number.isFinite(tMs)) return null;
  return Math.round((asOfMs - tMs) / DAY);
}

/** Derive age_days from latest.t vs snapshot asOf (never trust stored file values). */
export function stampAgeDaysOnStation(s, asOfMs) {
  if (!s?.latest?.t) return stripStoredAge(s);
  const age = ageDaysFromLatest(s.latest.t, asOfMs);
  if (age == null) return stripStoredAge(s);
  return { ...stripStoredAge(s), age_days: age };
}

export function stripStoredAge(s) {
  if (!s || s.age_days == null) return s;
  const { age_days, ...rest } = s;
  return rest;
}

/**
 * Same dry-season uplift as api/groundwater.js (median deepest−latest swing at fresh wells ≤40 km).
 * @param {object[]} stations — must have d, latest, age_days, deepest, monthly, qc
 */
/**
 * @returns {{ stations: object[], seasonal_swing_m: number|null, seasonal_swing_n: number }}
 */
export function applyDryEstFromSwing(stations, _asOfMs) {
  const swings = stations
    .filter((s) => s.latest && !s.qc && (s.age_days ?? 999) <= 30 && s.d <= 40 && (s.monthly?.length ?? 0) >= 6)
    .map((s) => Math.max(0, (s.deepest?.depth ?? s.latest.depth) - s.latest.depth));
  const seasonal_swing_n = swings.length;
  const seasonal_swing_m = seasonal_swing_n >= 2 ? +median(swings).toFixed(2) : null;
  if (seasonal_swing_m == null) {
    return { stations, seasonal_swing_m: null, seasonal_swing_n };
  }
  const out = stations.map((s) => {
    if (s.dry_est != null) return s;
    if (s.latest && !(s.monthly?.length) && (s.age_days ?? 999) <= 30) {
      return { ...s, dry_est: +(s.latest.depth + seasonal_swing_m).toFixed(2) };
    }
    return s;
  });
  return { stations: out, seasonal_swing_m, seasonal_swing_n };
}

export function normalizeGwWellsPack(pack, { referenceMs = Date.now() } = {}) {
  const asOf = newestReadingIso(pack?.stations) || pack?.asOf;
  const asOfMs = Date.parse(asOf);
  const stations = (pack?.stations || []).map((s) => stampAgeDaysOnStation(stripStoredAge(s), asOfMs));
  const snapshotAgeDays = Number.isFinite(asOfMs)
    ? Math.round((referenceMs - asOfMs) / DAY)
    : null;
  return {
    ...pack,
    asOf: asOf?.slice?.(0, 10) || asOf,
    stations,
    _snapshotAgeDays: snapshotAgeDays,
    _snapshotStale: snapshotAgeDays != null && snapshotAgeDays > 60,
    _normalized: true,
  };
}

/** Pin-local stations for scoring: distance, age, dry_est. */
export function stationsForScoringAtPin(pt, stations, radiusKm, asOfIso) {
  const asOfMs = Date.parse(asOfIso);
  let near = [];
  for (const s of stations) {
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
    const d = km(pt, [s.lon, s.lat]);
    if (d > radiusKm) continue;
    near.push(stampAgeDaysOnStation({ ...s, d: +d.toFixed(2) }, asOfMs));
  }
  near.sort((a, b) => a.d - b.d);
  near = applyDryEstFromSwing(near, asOfMs).stations;
  return near.slice(0, 24);
}

/** Fields harvest should populate vs scorer/UI (documentation + audits). */
export const GW_STATION_SCORER_FIELDS = [
  'latest', 'deepest', 'shallowest', 'monthly', 'trend30', 'dry_est', 'last_year',
  'age_days', 'qc', 'd', 'raw', 'premonsoon_series', 'readings_series', 'history',
];
export const GW_HARVEST_SUMMARISE_FIELDS = [
  'latest', 'deepest', 'shallowest', 'monthly', 'trend30', 'last_year', 'qc', 'readings', 'rejected',
];
export const GW_LOAD_DERIVES = ['age_days', 'asOf', 'dry_est (per-pin swing)', 'd (per-pin)'];