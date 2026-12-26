/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
// Free, key-less environmental lookups: 10-year rainfall (Open-Meteo archive) and soil (ISRIC SoilGrids).
import { cacheCoordParams } from '../lib/cache-coords.js';
import { fetchWithPolicy } from '../live.js';
const cache = new Map();
const memo = (k, f) => { if (!cache.has(k)) cache.set(k, f().catch(e => { cache.delete(k); throw e; })); return cache.get(k); };

export function rainfall([lon, lat],{signal}={}) {
  return (signal?(_k,f)=>f():memo)(`rain:${lon.toFixed(2)},${lat.toFixed(2)}`, async () => {
    const q = new URLSearchParams({ kind: 'rain', ...cacheCoordParams([lon, lat]) });
    const d = await fetchWithPolicy(import.meta.env.BASE_URL + 'api/landcover?' + q, { signal }, { timeout: 50000, retries: 2 });
    if (!Number.isFinite(d.mean)) throw Error(d.error || 'Rainfall lookup failed');
    return d;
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
