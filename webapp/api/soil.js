import {json,fail,pointFrom,coordCacheKey,CACHE_7D} from './_lib/util.js';
import {withRequestBudget} from './_lib/upstream.js';
import {readRaster} from './_lib/raster.js';

const cache=new Map(),inflight=new Map();

/** Model 8.5.2: SoilGrids 0 / no-data → null (never pH 0). */
export function normaliseSoilPh(v){
 if(v==null||!Number.isFinite(v)||v<=0||v>14)return null;
 return v;
}

export async function GET(request){
 const pt=pointFrom(request.url);if(!pt)return fail('Valid India coordinates required');
 const key=coordCacheKey(pt),old=cache.get(key);
 if(old&&Date.now()-old.t<864e5)return json(old.value,{cache:CACHE_7D,swr:CACHE_7D});
 try{
 if(!inflight.has(key))inflight.set(key,withRequestBudget(async()=>{
 const d=50/(111.32*Math.cos(pt[1]*Math.PI/180));
 const q=new URLSearchParams({map:'/map/phh2o.map',SERVICE:'WCS',VERSION:'2.0.1',REQUEST:'GetCoverage',COVERAGEID:'phh2o_0-5cm_mean',FORMAT:'GEOTIFF_INT16',SUBSETTINGCRS:'http://www.opengis.net/def/crs/EPSG/0/4326',OUTPUTCRS:'http://www.opengis.net/def/crs/EPSG/0/4326'});
 q.append('SUBSET','X('+(pt[0]-d)+','+(pt[0]+d)+')');q.append('SUBSET','Y('+(pt[1]-d)+','+(pt[1]+d)+')');
 const grid=await readRaster('https://maps.isric.org/mapserv?'+q,{scale:10});
 grid.data=grid.data.map(v=>normaliseSoilPh(v));
 if(!grid.data.some(v=>v!=null))throw Error('No valid pH values');
 const x=Math.floor((pt[0]-grid.w)/grid.res),y=Math.floor((grid.n-pt[1])/grid.resY);
 const pin=normaliseSoilPh(grid.data[y*grid.W+x]);
 const value={phh2o:pin,phGrid:grid,texture:'Texture not fetched',clay:null,sand:null,soilFactor:pin==null?1.0:undefined,step:pin==null?'estimate':'live',source:'ISRIC SoilGrids 250 m modelled pH, 0–5 cm, WCS',source_url:'https://docs.isric.org/globaldata/soilgrids/',checked_at:new Date().toISOString()};
 cache.set(key,{t:Date.now(),value});if(cache.size>12)cache.delete(cache.keys().next().value);return value;
 },22000).finally(()=>inflight.delete(key)));
 return json(await inflight.get(key),{cache:CACHE_7D,swr:CACHE_7D});
 }catch(e){if(old)return json({...old.value,stale:true,partial:true,error:e.message});return fail('Soil raster unavailable: '+e.message,502);}
}

export const _test={normaliseSoilPh,reset:()=>{cache.clear();}};
