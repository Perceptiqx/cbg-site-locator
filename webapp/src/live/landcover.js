/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
// Live land-cover statistics around a point from ESA WorldCover 10 m (2021, v200),
// read straight from Microsoft Planetary Computer's cloud-optimised GeoTIFFs (free, no key).
// One read at ~80-90 m (an internal overview) answers every radius up to `maxR` km.
import { destination, km } from '../lib/geo.js';
import { landCoverCoordParams } from '../lib/cache-coords.js';

export const WC_CLASSES = {
  10: ['Tree cover', '#006400'], 20: ['Shrubland', '#ffbb22'], 30: ['Grassland', '#ffff4c'], 40: ['Cropland', '#f096ff'],
  50: ['Built-up', '#fa0000'], 60: ['Bare / sparse', '#b4b4b4'], 70: ['Snow', '#f0f0f0'], 80: ['Water', '#0064c8'],
  90: ['Herbaceous wetland', '#0096a0'], 95: ['Mangroves', '#00cf75'], 100: ['Moss / lichen', '#fae6a0'],
};
const ACRES_PER_KM2 = 247.105;
const cache = new Map();let rasterChain=Promise.resolve();
const serialRasterClient=url=>({url,request({headers,signal}={}){
  const result=rasterChain.then(async()=>{signal?.throwIfAborted();const r=await fetch(url,{headers,signal});if(r.status!==206)throw new Error(`Raster range HTTP ${r.status}`);const buffer=await r.arrayBuffer();return {status:r.status,ok:r.ok,getHeader:name=>r.headers.get(name),getData:async()=>buffer};});
  rasterChain=result.catch(()=>{});return result;
}});

/**
 * @returns {{radii:number[], byRadius:Object<number,Object<number,number>>, near1500Builtup:number, resM:number, source:string, grid:object}}
 * byRadius[r][classCode] = area in km² within r km. grid = class code per cell over the bbox (for map shading).
 */
export async function worldCoverStats([lon, lat], { radii = [10, 15, 20, 25, 50], targetResDeg = 0.0008, signal } = {}) {
  const {fromCustomClient}=await import('geotiff');
  const key = `${lon.toFixed(3)},${lat.toFixed(3)}|${radii.join(',')}`;
  if (cache.has(key)) return cache.get(key);
  const maxR = Math.max(...radii);
  const w = destination([lon, lat], maxR, 270)[0], e = destination([lon, lat], maxR, 90)[0];
  const s = destination([lon, lat], maxR, 180)[1], n = destination([lon, lat], maxR, 0)[1];
  const its=[];
  for(let y=Math.floor(s/3)*3;y<n;y+=3)for(let x=Math.floor(w/3)*3;x<e;x+=3){
    const tile=`${y>=0?'N':'S'}${String(Math.abs(y)).padStart(2,'0')}${x>=0?'E':'W'}${String(Math.abs(x)).padStart(3,'0')}`;
    its.push({assets:{map:{href:`https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_${tile}_Map.tif`}}});
  }
  if (!its.length) throw new Error('No WorldCover tiles for this area');
  const byRadius = Object.fromEntries(radii.map(r => [r, {}]));
  let near1500Builtup = 0, resM = 0, grid = null;
  const sorted = [...radii].sort((a, b) => a - b);
  for (const it of its) {
    signal?.throwIfAborted();
    const tiff = await fromCustomClient(serialRasterClient(it.assets.map.href), { allowFullFile: false, maxRanges:1 },signal);
    const base = await tiff.getImage(0);
    const [bx0, by0, bx1, by1] = base.getBoundingBox();
    const baseRes = (bx1 - bx0) / base.getWidth();
    const count = await tiff.getImageCount();
    let img = base, res = baseRes;
    for (let i = 1; i < count; i++) {
      const o = await tiff.getImage(i);
      const r = (bx1 - bx0) / o.getWidth();
      if (r <= targetResDeg * 1.6) { img = o; res = r; } else break;
    }
    // pixel window covering our bbox inside this tile
    const x0 = Math.max(0, Math.floor((w - bx0) / res)), x1 = Math.min(img.getWidth(), Math.ceil((e - bx0) / res));
    const y0 = Math.max(0, Math.floor((by1 - n) / res)), y1 = Math.min(img.getHeight(), Math.ceil((by1 - s) / res));
    if (x1 <= x0 || y1 <= y0) continue;
    const [data] = await img.readRasters({ window: [x0, y0, x1, y1], samples: [0], signal });
    const W = x1 - x0;
    resM = res * 111320;
    if (!grid) { const gw = Math.ceil((e - w) / res), gh = Math.ceil((n - s) / res); grid = { w, s, e, n, res, W: gw, H: gh, data: new Uint8Array(gw * gh) }; }
    for (let y = y0; y < y1; y++) {
      if((y-y0)%32===0){signal?.throwIfAborted();await new Promise(resolve=>setTimeout(resolve,0));}
      const plat = by1 - (y + 0.5) * res;
      const pxKm2 = (res * 111.32 * Math.cos(plat * Math.PI / 180)) * (res * 110.57);
      for (let x = x0; x < x1; x++) {
        const v = data[(y - y0) * W + (x - x0)]; if (!v) continue;
        const d = km([lon, lat], [bx0 + (x + 0.5) * res, plat]);
        if (d > maxR) continue;
        const gx = Math.floor((bx0 + (x + 0.5) * res - w) / grid.res), gy = Math.floor((n - plat) / grid.res);
        if (gx >= 0 && gy >= 0 && gx < grid.W && gy < grid.H) grid.data[gy * grid.W + gx] = v;
        if (d <= 1.5 && v === 50) near1500Builtup += pxKm2;
        for (const r of sorted) if (d <= r) { const b = byRadius[r]; b[v] = (b[v] || 0) + pxKm2; }
      }
    }
  }
  const out = { radii: sorted, byRadius, near1500Builtup, resM: Math.round(resM), grid, source: 'ESA WorldCover 10 m v200 (2021), public AWS Open Data' };
  signal?.throwIfAborted();
  if(cache.size>8)cache.delete(cache.keys().next().value);
  cache.set(key, out);
  return out;
}

export async function landStats(pt,{radii=[10,15,20,25,50],signal,force=false}={}) {
  const key='server:'+pt.map(x=>x.toFixed(3)).join(',');
  const saved=!force&&cache.get(key);if(saved&&Date.now()-saved.cachedAt<864e5)return saved;
  let firstError;
  try{
    const q=new URLSearchParams({...landCoverCoordParams(pt),spatial:'1',...(force?{refresh:Date.now()}: {})});
    const r=await fetch(`${import.meta.env.BASE_URL}api/landcover?${q}`,{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(55000)]):AbortSignal.timeout(55000)});
    const d=await r.json();if(!r.ok||!d.byRadius)throw new Error(d.error||`Land statistics HTTP ${r.status}`);
    const out={...d,radii,cachedAt:Date.now()};cache.set(key,out);return out;
  }catch(e){signal?.throwIfAborted();firstError=e;}
  try {const out=await worldCoverStats(pt,{radii,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(30000)]):AbortSignal.timeout(30000)});return {...out,providerFailures:[firstError.message],year:2021,source_url:'https://esa-worldcover.org/en/data-access'};}
  catch(e){signal?.throwIfAborted();throw new Error(`Both providers failed: annual land statistics (${firstError.message}); ESA public raster (${e.message}). Last estimates retained.`);}
}

export const toAcres = km2 => km2 * ACRES_PER_KM2;

export const clearLandCache=()=>cache.clear();
