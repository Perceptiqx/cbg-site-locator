import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {json,fail,pointFrom,km,kmToSegment,CACHE_1D,CACHE_PARTIAL} from './util.js';
import {withRequestBudget} from './upstream.js';
import {wfs,APIIC} from './industry-connectors.js';
import {field,text,validPoint} from '../../shared/industry-model.js';
import {inferVoltages,GATI_SHAKTI_PLACEHOLDER} from '../../shared/voltage-inference.js';
const cache=new Map(),flight=new Map();
export function voltages(v){return [...new Set((String(v).match(/\d+(?:\.\d+)?/g)||[]).map(Number).filter(x=>x>0).map(x=>x>=1000?x/1000:x).filter(x=>x<=765))];}
export function utilityFeatures(features,layer,pt,r){
 const out=[];for(const f of features){const p=f.properties||{},g=f.geometry;
  const type=layer.includes('SUBSTATION')?'substation':layer==='GAS_PIPELINE'?'gas':layer==='WATER_SUPPLY'?'water':'line';
  const name=text(field(p,'SUB_STATIO','LINE_NAME','NAME','POWER_TYPE'))||layer;
  const voltage=voltages(field(p,'VOLTAGE','KV_TYPE')),base={id:'apiic:'+layer+':'+f.id,name,kind:type,operator:'APIIC public GIS / '+layer,source:'APIIC public GIS',state:'Andhra Pradesh',sourceUrl:APIIC,sourceDate:text(field(p,'UPDATED_DATETIME','MODIFIED_DATE'))||null,voltage_kv:voltage.length?Math.max(...voltage):null,voltages_kv:voltage,voltage:voltage.map(v=>v*1000).join(';'),voltage_inferred:false};
  if(g?.type==='Point'&&validPoint(g.coordinates)){const d=km(pt,g.coordinates);if(d<=r)out.push({...base,at:g.coordinates,c:g.coordinates,d});}
  else for(const [i,line] of (g?.type==='LineString'?[g.coordinates]:g?.type==='MultiLineString'?g.coordinates:[]).entries()){
   if(!line.length||!line.every(validPoint))continue;let nearest={d:Infinity};
   for(let n=1;n<line.length;n++){const v=kmToSegment(pt,line[n-1],line[n]);if(v.d<nearest.d)nearest=v;}
   if(nearest.d<=r)out.push({...base,id:base.id+':'+i,at:nearest.at,c:nearest.at,d:nearest.d,geometry:line});
  }
 }return out;
}
function apiicSnapshotFallback(){
 try{
  const j=JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)),'../../public/data/snapshots/apiic_utilities.json'),'utf8'));
  return {
    snapshotDate:j.snapshotDate||null,
    substations:j.substations||[],
    lines:j.lines||[],
    gas:j.gas||[],
    water:j.water||[],
    notes:j.notes||[],
  };
 }catch{return null;}
}
export async function fetchUtilities(pt,r,{refresh=false}={}){
 const layers=['PWR_CPDCL_SUBSTATION','PWR_SPDCL_SUBSTATION','PWR_EPDCL_SUBSTATION','PWR_SPDCL_LINE','PWR_TRANSCO_LINE','PWR_TRANSCO_SUBSTATION','GAS_PIPELINE','WATER_SUPPLY'],records=[],sources=[];
 let liveFailed=0;
 let cursor=0;await Promise.all([0,1].map(async()=>{while(cursor<layers.length){const layer=layers[cursor++],key=JSON.stringify([pt,r,layer]),old=cache.get(key);
  if(!refresh&&old&&Date.now()-old.t<6*3600000){records.push(...old.rows);sources.push({...old.source,status:old.source.status==='limited'?'limited':'cached',cached:true});continue;}
  try{const j=await wfs(layer,pt,r,{limit:600,pages:1}),rows=utilityFeatures(j.records,layer,pt,r),source={id:layer,status:j.limited?'limited':'updated',records:rows.length,url:APIIC,checkedAt:new Date().toISOString(),sourceDate:null,mode:'live'};
   records.push(...rows);sources.push(source);cache.set(key,{t:Date.now(),rows,source});if(cache.size>80)cache.delete(cache.keys().next().value);
  }catch(e){liveFailed++;if(old&&Date.now()-old.t<7*86400000){records.push(...old.rows);sources.push({...old.source,status:'stale',error:e.message});}else sources.push({id:layer,status:'unavailable',records:0,error:e.message,url:APIIC});}
 }}));
 if(!records.length&&liveFailed){
  const snap=apiicSnapshotFallback();
  if(snap){
   const stamp=snap.snapshotDate||'dated';
   const pack=(rows,kind)=>rows.map(x=>({...x,kind:x.kind||kind,source:'APIIC snapshot',sourceUrl:APIIC,d:x.d??null,step:'snapshot'}));
   const sub=pack(snap.substations,'substation'),lin=pack(snap.lines,'line'),gas=pack(snap.gas,'gas'),water=pack(snap.water,'water');
   const inferred=inferVoltages(sub,lin);
   return {checkedAt:new Date().toISOString(),radiusKm:r,source:'APIIC public GIS snapshot',step:'snapshot',sources:[{id:'apiic_snapshot',status:'snapshot',snapshotDate:stamp,records:sub.length+lin.length+gas.length+water.length,url:APIIC,message:`snapshot (${stamp})`}],substations:inferred.substations,lines:inferred.lines,gas,water,gati_shakti:GATI_SHAKTI_PLACEHOLDER,notes:[`APIIC live WFS failed; using snapshot (${stamp}). OSM substations/lines are the cross-check.`,'Untagged voltages are estimate + DISCOM check.',...(snap.notes||[])]};
  }
 }
 const sub=records.filter(x=>x.kind==='substation'),lin=records.filter(x=>x.kind==='line');
 const inferred=inferVoltages(sub,lin);
 return {checkedAt:new Date().toISOString(),radiusKm:r,source:'APIIC public GIS',step:'live',sources,substations:inferred.substations,lines:inferred.lines,gas:records.filter(x=>x.kind==='gas'),water:records.filter(x=>x.kind==='water'),gati_shakti:GATI_SHAKTI_PLACEHOLDER,notes:['No feeder spare capacity, connection permission, pipeline acceptance or water allocation is inferred.','AP public GIS may cover only parts of a cross-border radius. Source survey dates may be unknown.','OSM substations and lines remain the Overpass cross-check.','Untagged voltages → estimate from nearest tagged neighbour; DISCOM feasibility letter required.']};
}
export const GET=request=>withRequestBudget(async()=>{const u=new URL(request.url),pt=pointFrom(request.url),r=Number(u.searchParams.get('r')||25);if(!pt||!Number.isFinite(r)||r<1||r>50)return fail('Valid coordinates and radius 1–50 km required');
 const key=JSON.stringify([pt,r,u.searchParams.has('refresh')]);if(!flight.has(key))flight.set(key,fetchUtilities(pt,r,{refresh:u.searchParams.has('refresh')}).finally(()=>flight.delete(key)));try{const value=await flight.get(key),live=value.step==='live';
  // The bundled copy stands in only while the live GIS is down, so it is held briefly.
  return json(value,u.searchParams.has('refresh')?{}:{cache:live?CACHE_1D:CACHE_PARTIAL,swr:live?CACHE_1D:0,partialCache:CACHE_PARTIAL});}catch{return fail('Government utility lookup unavailable',502);}},40000,request.signal);
