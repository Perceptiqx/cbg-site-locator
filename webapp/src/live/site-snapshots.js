// Dataset 10: Snapshot last-good live site lookups (flood, groundwater, soil, weather, routes) per saved site.

export const SITE_LIVE_SNAPSHOT_KEYS = ['flood', 'groundwater', 'soil', 'weather', 'routes'];

function compactGroundwater(gw) {
  if (!gw || typeof gw !== 'object') return null;
  return {
    radius_km: gw.radius_km,
    seasonal_swing_m: gw.seasonal_swing_m,
    seasonal_swing_n: gw.seasonal_swing_n,
    category: gw.category || null,
    sources: gw.sources || [],
    errors: gw.errors || [],
    stations: Array.isArray(gw.stations) ? gw.stations.slice(0, 15).map(s => ({
      id: s.id, name: s.name, source: s.source, d: s.d, lat: s.lat, lon: s.lon,
      latest: s.latest, last_year: s.last_year, deepest: s.deepest, shallowest: s.shallowest,
      dry_est: s.dry_est, trend30: s.trend30, age_days: s.age_days, qc: s.qc,
      well_type: s.well_type, well_depth_m: s.well_depth_m, tehsil: s.tehsil,
    })) : [],
  };
}

function compactSoil(soil) {
  if (!soil || typeof soil !== 'object') return null;
  const { phGrid, ...rest } = soil;
  return rest;
}

export function extractSiteLiveSnapshots(live = {}, now = new Date().toISOString()) {
  const out = {};
  if (live.flood && (live.flood.occurrencePct != null || live.flood.hand != null)) {
    out.flood = { fetchedAt: live.flood.asOf || now, status: live.flood.partial ? 'partial' : 'ok', data: live.flood };
  }
  if (live.gw && (Array.isArray(live.gw.stations) || live.gw.category)) {
    out.groundwater = { fetchedAt: live.gw.checkedAt || now, status: live.gw.errors?.length ? 'partial' : 'ok', data: compactGroundwater(live.gw) };
  }
  if (live.soil && (live.soil.phh2o != null || live.soil.texture)) {
    out.soil = { fetchedAt: live.soil.checked_at || now, status: live.soil.stale ? 'stale' : 'ok', data: compactSoil(live.soil) };
  }
  if (live.rain && (Number.isFinite(live.rain.mean) || Number.isFinite(live.rain.mean_annual_mm))) {
    out.weather = { fetchedAt: live.rain.through || now, status: 'ok', data: live.rain };
  }
  if (live.routes && Array.isArray(live.routes.routes)) {
    out.routes = { fetchedAt: live.routes.checked_at || now, status: 'ok', data: live.routes };
  }
  return out;
}

export function hydrateLiveFromSnapshots(live, savedSnapshots) {
  if (!live || !savedSnapshots || typeof savedSnapshots !== 'object') return false;
  let hydrated = false;
  const applyIfEmpty = (liveKey, snapKey) => {
    const entry = savedSnapshots[snapKey];
    if (!live[liveKey] && entry?.data && typeof entry.data === 'object') {
      live[liveKey] = { ...entry.data, fromSnapshot: true, stale: true, snapshotAt: entry.fetchedAt || null };
      hydrated = true;
    }
  };
  applyIfEmpty('flood', 'flood');
  applyIfEmpty('gw', 'groundwater');
  applyIfEmpty('soil', 'soil');
  applyIfEmpty('rain', 'weather');
  applyIfEmpty('routes', 'routes');
  return hydrated;
}
