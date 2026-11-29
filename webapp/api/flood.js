import {fromUrl} from 'geotiff';
import {json,fail,pointFrom,fetchJSON,km} from './_lib/util.js';
import {withRequestBudget,upstream,requestSignal} from './_lib/upstream.js';
import {FLOOD_GATE} from '../src/config/model-config.js';

const STAC='https://planetarycomputer.microsoft.com/api/stac/v1/search',SAS='https://planetarycomputer.microsoft.com/api/sas/v1/token/jrc-gsw';
const GSW_INFO='https://global-surface-water.appspot.com/',DEM_INFO='https://registry.opendata.aws/copernicus-dem/';
const TTL=30*864e5,PARTIAL_TTL=15*6e4,cache=new Map(),inflight=new Map();let token=null;const tiles=new Map();

export const demTileUrl=([lon,lat])=>{const la=Math.floor(lat),lo=Math.floor(lon),id=`Copernicus_DSM_COG_10_${la<0?'S':'N'}${String(Math.abs(la)).padStart(2,'0')}_00_${lo<0?'W':'E'}${String(Math.abs(lo)).padStart(3,'0')}_00_DEM`;return `https://copernicus-dem-30m.s3.amazonaws.com/${id}/${id}.tif`;};
const boxAround=([lon,lat],rKm)=>{const dy=rKm/111.32,dx=rKm/(111.32*Math.cos(lat*Math.PI/180));return [lon-dx,lat-dy,lon+dx,lat+dy];};

// Reads a window of a cloud-optimised GeoTIFF with HTTP range requests. valid() filters provider no-data codes.
export async function readWindow(url,[w,s,e,n],valid,signal){
 const tiff=await fromUrl(url,{},signal),img=await tiff.getImage(),[ox,oy]=img.getOrigin(),[rx,ry]=img.getResolution(),W0=img.getWidth(),H0=img.getHeight();
 const x0=Math.max(0,Math.floor((w-ox)/rx)),x1=Math.min(W0,Math.ceil((e-ox)/rx)),y0=Math.max(0,Math.floor((n-oy)/ry)),y1=Math.min(H0,Math.ceil((s-oy)/ry));
 if(x1<=x0||y1<=y0)throw Error('Point outside raster tile');
 const [raw]=await img.readRasters({window:[x0,y0,x1,y1],signal}),nodata=img.getGDALNoData();
 const data=Array.from(raw,v=>v===nodata||!Number.isFinite(v)||!valid(v)?null:v);
 const clipped=x0===0&&w<ox||y0===0&&n>oy||x1===W0||y1===H0;
 return {w:ox+x0*rx,n:oy+y0*ry,res:rx,resY:-ry,W:x1-x0,H:y1-y0,data,clipped};
}

const at=(g,[lon,lat])=>{const x=Math.floor((lon-g.w)/g.res),y=Math.floor((g.n-lat)/g.resY);return x>=0&&y>=0&&x<g.W&&y<g.H?g.data[y*g.W+x]:null;};
const cells=function*(g){for(let y=0;y<g.H;y++)for(let x=0;x<g.W;x++){const v=g.data[y*g.W+x];if(v!=null)yield [[g.w+(x+.5)*g.res,g.n-(y+.5)*g.resY],v];}};

// Screening metrics from an occurrence grid (0-100 %) and a DEM grid (m). Either grid may be null.
export function floodMetrics(pt,occ,dem,G=FLOOD_GATE){
 const out={occurrencePct:null,maxOccurrence500m:null,hand:null,pinElevM:null,drainDistanceKm:null,drainBasis:null};
 if(occ){out.occurrencePct=at(occ,pt);let m=null;for(const [c,v] of cells(occ))if(km(pt,c)*1000<=G.bufferM&&(m==null||v>m))m=v;out.maxOccurrence500m=m;}
 const pin=dem?at(dem,pt):null;
 if(pin!=null){
  out.pinElevM=+pin.toFixed(1);let water=null,low=null;
  for(const [c,v] of cells(dem)){const d=km(pt,c);if(d>G.drainRadiusKm)continue;if(!low||v<low.v)low={v,d};const o=occ?at(occ,c):null;if(o!=null&&o>=G.drainOccurrencePct&&(!water||v<water.v))water={v,d};}
  const drain=water||low;
  if(drain){out.hand=Math.max(0,+(pin-drain.v).toFixed(1));out.drainDistanceKm=+drain.d.toFixed(2);out.drainBasis=water?`lowest mapped-water cell (occurrence ≥ ${G.drainOccurrencePct}%) within ${G.drainRadiusKm} km`:`lowest DEM cell within ${G.drainRadiusKm} km (no mapped water)`;}
 }
 return out;
}

async function gswUrl(pt,signal){
 const tileKey=Math.floor(pt[0]/10)+','+Math.floor(pt[1]/10);
 if(!tiles.has(tileKey)){
  const q=new URLSearchParams({collections:'jrc-gsw',intersects:JSON.stringify({type:'Point',coordinates:pt}),limit:'1'});
  const f=(await upstream(()=>fetchJSON(STAC+'?'+q,{signal},15000),signal)).features?.[0];
  if(!f?.assets?.occurrence?.href)throw Error('JRC surface-water tile not found');
  tiles.set(tileKey,{href:f.assets.occurrence.href,item:f.id});
 }
 if(!token||Date.now()>token.until){const t=await upstream(()=>fetchJSON(SAS,{signal},15000),signal);if(!t.token)throw Error('Planetary Computer token unavailable');token={value:t.token,until:Date.now()+30*6e4};}
 const g=tiles.get(tileKey);return {url:g.href+'?'+token.value,item:g.item};
}

export async function floodAt(pt,{signal=requestSignal()}={}){
 const radius=Math.max(FLOOD_GATE.drainRadiusKm,FLOOD_GATE.bufferM/1000)+0.1,box=boxAround(pt,radius);
 const [occR,demR]=await Promise.allSettled([
  gswUrl(pt,signal).then(g=>upstream(s=>readWindow(g.url,box,v=>v>=0&&v<=100,s),signal).then(grid=>({grid,item:g.item}))),
  upstream(s=>readWindow(demTileUrl(pt),box,v=>v>-100&&v<9000,s),signal)
 ]);
 const occ=occR.status==='fulfilled'?occR.value.grid:null,dem=demR.status==='fulfilled'?demR.value:null;
 if(!occ&&!dem)throw Error('Surface water: '+occR.reason?.message+'; DEM: '+demR.reason?.message);
 const m=floodMetrics(pt,occ,dem);
 const sources=[
  {id:'jrc_gsw',label:'JRC Global Surface Water occurrence 1984–2021 (30 m), Planetary Computer'+(occ?` tile ${occR.value.item}`:''),url:GSW_INFO,status:occ?'updated':'unavailable',error:occ?undefined:occR.reason?.message,clipped:occ?.clipped||undefined},
  {id:'copernicus_glo30',label:'Copernicus GLO-30 DEM (30 m DSM), AWS open data',url:DEM_INFO,status:dem?'updated':'unavailable',error:dem?undefined:demR.reason?.message,clipped:dem?.clipped||undefined}
 ];
 const ok=m.occurrencePct!=null&&m.hand!=null;
 return {...m,sources,asOf:new Date().toISOString(),ok,partial:!ok||!!(occ?.clipped||dem?.clipped)};
}

export async function GET(request){
 const pt=pointFrom(request.url);if(!pt)return fail('Valid India coordinates required');
 const key=pt.map(x=>x.toFixed(4)).join(','),old=cache.get(key);
 if(old&&Date.now()-old.t<old.ttl)return json(old.value,{cache:old.value.ok?86400:0});
 try{
  if(!inflight.has(key))inflight.set(key,withRequestBudget(async()=>{
   const value=await floodAt(pt);
   if(!value.ok&&old?.value.ok)return {...old.value,stale:true,error:'Latest flood fetch incomplete; showing last complete result'};
   cache.set(key,{t:Date.now(),ttl:value.ok?TTL:PARTIAL_TTL,value});if(cache.size>50)cache.delete(cache.keys().next().value);
   return value;
  },55000).finally(()=>inflight.delete(key)));
  const value=await inflight.get(key);return json(value,{cache:value.ok&&!value.stale?86400:0});
 }catch(e){if(old)return json({...old.value,stale:true,error:e.message});return fail('Flood screening unavailable: '+e.message,502);}
}
export const _test={reset:()=>{cache.clear();tiles.clear();token=null;}};
