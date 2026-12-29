// 10-year Open-Meteo rainfall, served same-origin so the browser never waits on the archive host.
import { json, fail, pointFrom, coordCacheKey, CACHE_7D, fetchJSON } from './util.js';
import { withRequestBudget } from './upstream.js';

const cache = new Map();

export function summariseRain(j, start, end) {
  if (!j?.daily?.time?.length) throw new Error('Open-Meteo returned no daily rainfall');
  const byYear = {}, et = {}, mon = Array(12).fill(0), etMon = Array(12).fill(0);
  j.daily.time.forEach((d, i) => {
    const y = d.slice(0, 4), m = +d.slice(5, 7) - 1;
    const p = j.daily.precipitation_sum[i] || 0;
    byYear[y] = (byYear[y] || 0) + p;
    et[y] = (et[y] || 0) + (j.daily.et0_fao_evapotranspiration[i] || 0);
    mon[m] += p;
    etMon[m] += j.daily.et0_fao_evapotranspiration[i] || 0;
  });
  const ys = Object.values(byYear);
  const mean = ys.reduce((a, b) => a + b, 0) / ys.length;
  return {
    mean,
    min: Math.min(...ys),
    max: Math.max(...ys),
    et0: Object.values(et).reduce((a, b) => a + b, 0) / ys.length,
    monthly: mon.map(v => v / ys.length),
    monthlyEt0: etMon.map(v => v / ys.length),
    years: `${start}-${end}`,
    cv: Math.sqrt(ys.reduce((a, b) => a + (b - mean) ** 2, 0) / ys.length) / mean,
    source: 'Open-Meteo archive (ERA5)',
    source_url: 'https://open-meteo.com/en/docs/historical-weather-api',
  };
}

async function fetchRain(pt) {
  const end = new Date().getFullYear() - 1, start = end - 9;
  const u = `https://archive-api.open-meteo.com/v1/archive?latitude=${pt[1]}&longitude=${pt[0]}&start_date=${start}-01-01&end_date=${end}-12-31&daily=precipitation_sum,et0_fao_evapotranspiration&timezone=Asia%2FKolkata`;
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const j = await fetchJSON(u, {}, 18000);
      return summariseRain(j, start, end);
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

export async function GET(request) {
  const pt = pointFrom(request.url);
  if (!pt) return fail('Valid India lat/lon required');
  const key = coordCacheKey(pt);
  const old = cache.get(key);
  if (old && Date.now() - old.t < 864e5) return json(old.value, { cache: CACHE_7D, swr: CACHE_7D });
  try {
    const value = await withRequestBudget(() => fetchRain(pt), 40000);
    cache.set(key, { t: Date.now(), value });
    if (cache.size > 24) cache.delete(cache.keys().next().value);
    return json(value, { cache: CACHE_7D, swr: CACHE_7D });
  } catch (e) {
    if (old) return json({ ...old.value, stale: true, partial: true, error: e.message }, { cache: 0 });
    // 200 + partial: the browser must not log a failed cross-origin archive request.
    // Estimation already falls back to the generic rainfall prior when mean is missing.
    return json({
      partial: true,
      error: `Rainfall unavailable: ${e.message}`,
      mean: null,
      et0: null,
      monthly: null,
      monthlyEt0: null,
    }, { cache: 0 });
  }
}

export const _test = {
  summariseRain,
  reset() { cache.clear(); },
};
