/**
 * Dated India-WRIS / CGWB well readings snapshot for scoring (not live API).
 */
import { km } from './geo.js';
import {
  normalizeGwWellsPack,
  stationsForScoringAtPin,
} from './gw-snapshot-normalize.js';

const SNAPSHOT_URL = () => {
  const base = (import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/');
  return `${base}data/snapshots/gw_wells_ap_tg.json`;
};

let pack = null;
let loadPromise = null;

export function setGwWellsSnapshot(data) {
  pack = data?._normalized ? data : normalizeGwWellsPack(data || { stations: [] });
  loadPromise = null;
}

export async function loadGwWellsSnapshot(fetchImpl = fetch) {
  if (pack?.stations?.length) return pack;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const r = await fetchImpl(SNAPSHOT_URL());
      if (!r.ok) throw new Error(`gw wells snapshot HTTP ${r.status}`);
      pack = normalizeGwWellsPack(await r.json());
    } catch (e) {
      pack = pack || { asOf: null, stations: [], error: e?.message || String(e) };
    }
    return pack;
  })();
  return loadPromise;
}

/** Scoring uses government wells within 25 km only (live API may query wider for the Water panel). */
export const GW_SCORE_RADIUS_KM = 25;

/** Nearest snapshot stations within radiusKm of pin (for scoring groundwaterEstimate). */
export function wellsNearPin(pt, stations = [], radiusKm = GW_SCORE_RADIUS_KM, limit = 24) {
  if (!pt || !stations?.length) return [];
  const out = [];
  for (const s of stations) {
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) continue;
    const d = km(pt, [s.lon, s.lat]);
    if (d > radiusKm) continue;
    out.push({ ...s, d });
  }
  return out.sort((a, b) => a.d - b.d).slice(0, limit);
}

export function gwFromSnapshot(pt, snapshot) {
  const pack = snapshot?._normalized ? snapshot : normalizeGwWellsPack(snapshot || { stations: [] });
  const stations = stationsForScoringAtPin(
    pt,
    pack.stations || [],
    GW_SCORE_RADIUS_KM,
    pack.asOf,
  );
  return {
    stations,
    radius_km: GW_SCORE_RADIUS_KM,
    sources: [{ name: 'GW wells snapshot', url: SNAPSHOT_URL() }],
    category: null,
    fromSnapshot: true,
    snapshotAsOf: pack.asOf || null,
    snapshotStale: pack._snapshotStale === true,
    snapshotAgeDays: pack._snapshotAgeDays ?? null,
  };
}