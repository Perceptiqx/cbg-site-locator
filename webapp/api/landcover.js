import {readRaster} from './_lib/raster.js';
// Same-origin, dated annual statistics. No browser SAS token or cross-origin TIFF needed.
import {json,fail,fetchJSON,pointFrom,circleRing,coordCacheKey,CACHE_7D} from './_lib/util.js';
import {withRequestBudget} from './_lib/upstream.js';
import {GET as floodGET} from './_lib/flood.js';
import {GET as rainGET} from './_lib/rain.js';
const SVC='https://ic.imagery1.arcgis.com/arcgis/rest/services/Sentinel2_10m_LandCover/ImageServer';
export const CLASSES={1:'Water',2:'Trees',4:'Flooded vegetation',5:'Crops',7:'Built area',8:'Bare ground',9:'Snow/ice',10:'Clouds',11:'Rangeland'};
// Rangeland includes shrub/grass together; do not count it twice.
const CROSSWALK={1:80,2:10,4:90,5:40,7:50,8:60,9:70,11:30};
const RADII=[1.5,10,15,20,25,50],cache=new Map(),inflight=new Map();let yearCache;
export function histogramAreas(hist,pt,px,r){
 const h=hist?.histograms?.[0],counts=h?.counts;if(!Array.isArray(counts)||!counts.every(x=>Number.isFinite(x)&&x>=0))throw new Error(hist?.error?.message||'No valid class histogram');
 const width=(h.max-h.min)/counts.length;
 if(!(width>0)||width>1.01)throw new Error('Unexpected land-cover histogram bins');
 const km2PerPx=(px*Math.cos(pt[1]*Math.PI/180))**2/1e6,areas={};let known=0,all=0;
 counts.forEach((count,i)=>{const code=Math.round(h.min+(i+.5)*width);all+=count;if(CROSSWALK[code]){areas[CROSSWALK[code]]=(areas[CROSSWALK[code]]||0)+count*km2PerPx;known+=count;}});
 const mapped=Object.values(areas).reduce((s,v)=>s+v,0),expected=Math.PI*r*r;
 if(!all||mapped<expected*.55||mapped>expected*1.35||known/all<.8)throw new Error('Incomplete or inconsistent land-cover coverage');
 return areas;
}
async function year(){
 if(yearCache&&Date.now()-yearCache.t<864e5)return yearCache.year;
 const q=new URLSearchParams({where:'1=1',outFields:'Year',orderByFields:'Year DESC',resultRecordCount:'1',returnGeometry:'false',f:'json'});
 const j=await fetchJSON(SVC+'/query?'+q,{},7000),value=+j.features?.[0]?.attributes?.Year;
 if(!Number.isInteger(value)||value<2017||value>new Date().getFullYear())throw new Error('Annual imagery vintage not available');
 yearCache={year:value,t:Date.now()};return value;
}
async function build(pt){
 const vintage=await year(),byRadius={},failures=[];
 const d=50/(111.32*Math.cos(pt[1]*Math.PI/180));
 const rq=new URLSearchParams({bbox:[pt[0]-d,pt[1]-d,pt[0]+d,pt[1]+d].join(','),bboxSR:'4326',imageSR:'4326',size:'512,512',format:'tiff',pixelType:'U8',interpolation:'RSP_NearestNeighbor',mosaicRule:JSON.stringify({where:`Year = ${vintage}`}),renderingRule:JSON.stringify({rasterFunction:'None'}),f:'image'});
 let grid=null;try{grid=await readRaster(SVC+'/exportImage?'+rq,{crosswalk:CROSSWALK});}catch(e){failures.push('Spatial pixels: '+e.message);}let near1500Builtup=null;
 const t0=Date.now(),failed=[];
 const radiusAreas=async r=>{
  const px=r<=1.5?30:r<=25?120:200;
  const body=new URLSearchParams({geometry:JSON.stringify({rings:[circleRing(pt,r)],spatialReference:{wkid:4326}}),geometryType:'esriGeometryPolygon',pixelSize:JSON.stringify({x:px,y:px,spatialReference:{wkid:3857}}),mosaicRule:JSON.stringify({where:`Year = ${vintage}`}),f:'json'});
  const d=await fetchJSON(SVC+'/computeHistograms',{method:'POST',body},9000),areas=histogramAreas(d,pt,px,r);
  if(r===1.5)near1500Builtup=areas[50]||0;else byRadius[r]=areas;
 };
 for(const r of RADII){try{await radiusAreas(r);}catch(e){failed.push([r,e.message]);}}
 // One retry per failed radius, one at a time (never more than the usual two upstream operations), only while the request budget has room.
 for(const [r,msg] of failed){
  if(Date.now()-t0>30000){failures.push(`${r} km: ${msg}`);continue;}
  try{await radiusAreas(r);}catch(e){failures.push(`${r} km: ${e.message}`);}
 }
 if(!Object.keys(byRadius).length)throw new Error(failures.join('; '));
 return {schema:2,source:'Esri / Impact Observatory / Microsoft Sentinel-2 annual land cover',source_url:SVC,year:vintage,checked_at:new Date().toISOString(),byRadius,near1500Builtup,resM:200,grid,providerFailures:failures,class_note:'Rangeland includes grass and shrub; wetlands, trees, buildings and water excluded from candidate agriculture.',radii:Object.keys(byRadius).map(Number)};
}
export async function GET(request){
 const kind=new URL(request.url).searchParams.get('kind');
 if(kind==='flood')return floodGET(request);
 if(kind==='rain')return rainGET(request);
 const pt=pointFrom(request.url);if(!pt)return fail('Valid India lat/lon required');
 const key=coordCacheKey(pt),force=new URL(request.url).searchParams.has('refresh'),old=cache.get(key);
 if(!force&&old&&Date.now()-old.t<864e5){const partial=!!(old.value.providerFailures||[]).length;return json({...old.value,partial},{cache:partial?0:CACHE_7D,swr:CACHE_7D});}
 try{
  if(!inflight.has(key))inflight.set(key,withRequestBudget(()=>build(pt),47000).then(value=>{cache.set(key,{value,t:Date.now()});if(cache.size>16)cache.delete(cache.keys().next().value);return value;}).finally(()=>inflight.delete(key)));
  const value=await inflight.get(key);
  const partial=!!(value.providerFailures||[]).length;
  return json({...value,partial},{cache:partial?0:CACHE_7D,swr:CACHE_7D});
 }catch(e){if(old)return json({...old.value,stale:true,partial:true,providerFailures:[e.message]});return fail(`Annual land statistics failed: ${e.message}`,502);}
}
