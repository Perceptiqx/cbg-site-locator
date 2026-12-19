/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
// Free, key-less environmental lookups: 10-year rainfall (Open-Meteo archive) and soil (ISRIC SoilGrids).
import { cacheCoordParams } from '../lib/cache-coords.js';
const cache = new Map();
const memo = (k, f) => { if (!cache.has(k)) cache.set(k, f().catch(e => { cache.delete(k); throw e; })); return cache.get(k); };

export function rainfall([lon, lat],{signal}={}) {
  return (signal?(_k,f)=>f():memo)(`rain:${lon.toFixed(2)},${lat.toFixed(2)}`, async () => {
    const end = new Date().getFullYear() - 1, start = end - 9;
    const u = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${start}-01-01&end_date=${end}-12-31&daily=precipitation_sum,et0_fao_evapotranspiration&timezone=Asia%2FKolkata`;
    const j = await fetch(u,{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(25000)]):AbortSignal.timeout(25000)}).then(r => { if (!r.ok) throw new Error('Open-Meteo HTTP ' + r.status); return r.json(); });
    const byYear = {}, et = {}, mon = Array(12).fill(0), etMon = Array(12).fill(0);
    j.daily.time.forEach((d, i) => {
      const y = d.slice(0, 4), m = +d.slice(5, 7) - 1, p = j.daily.precipitation_sum[i] || 0;
      byYear[y] = (byYear[y] || 0) + p; et[y] = (et[y] || 0) + (j.daily.et0_fao_evapotranspiration[i] || 0); mon[m] += p; etMon[m] += j.daily.et0_fao_evapotranspiration[i] || 0;
    });
    const ys = Object.values(byYear), mean = ys.reduce((a, b) => a + b, 0) / ys.length;
    return { mean, min: Math.min(...ys), max: Math.max(...ys), et0: Object.values(et).reduce((a, b) => a + b, 0) / ys.length,
      monthly: mon.map(v => v / ys.length), monthlyEt0: etMon.map(v => v / ys.length), years: `${start}-${end}`, cv: Math.sqrt(ys.reduce((a, b) => a + (b - mean) ** 2, 0) / ys.length) / mean };
  });
}

export function soil([lon,lat],{signal}={}){return (signal?(_k,f)=>f():memo)('soil:'+lon+','+lat,async()=>{const r=await fetch(import.meta.env.BASE_URL+'api/soil?'+new URLSearchParams(cacheCoordParams([lon,lat])),{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000)});const d=await r.json();if(!r.ok)throw Error(d.error||'Soil raster failed');return d;});}

export function flood([lon,lat],{signal}={}){return (signal?(_k,f)=>f():memo)('flood:'+lon+','+lat,async()=>{const r=await fetch(import.meta.env.BASE_URL+'api/landcover?'+new URLSearchParams({kind:'flood',...cacheCoordParams([lon,lat])}),{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000)});const d=await r.json();if(!r.ok)throw Error(d.error||'Flood screening failed');return d;});}

function texture(sand, clay) {
  if (sand == null || clay == null) return 'unknown';
  if (clay >= 40) return 'Clay (black/vertisol-type: good water holding, heavy)';
  if (clay >= 27) return sand > 45 ? 'Sandy clay loam' : 'Clay loam';
  if (sand >= 70) return 'Sandy / loamy sand (needs more irrigation)';
  return 'Loam / sandy loam (good for Napier)';
}

export const clearEnvCache=()=>cache.clear();
