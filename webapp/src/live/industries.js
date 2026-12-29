import {mergeIndustryLeads,selectIndustries,industrySummary,normalizeIndustry} from '../../shared/industry-model.js';
import { cacheCoordParams } from '../lib/cache-coords.js';
export {industrySummary};
const cache=new Map(),flight=new Map();let epoch=0;const forced=new Set();
export function clearIndustryCache(){epoch++;cache.clear();flight.clear();forced.clear();}
export async function industryData(kind,pt,{radius=50,state='',district='',signal,force=false}={}){
 const q=new URLSearchParams({...cacheCoordParams(pt),r:radius,...(kind==='industry-utilities'?{kind:'utilities'}:{}),...(kind==='industries'?{state,district}:{}),...(force?{refresh:Date.now()}: {})}),key=kind+':'+pt+':'+radius+':'+state+':'+district,hit=cache.get(key),current=epoch;
 if(!force&&hit&&Date.now()-hit.t<15*60000)return hit.value;
 // Abortable panel work does not share a promise with another selection's signal.
 const task=async()=>{if(epoch&&!forced.has(key)){q.set('refresh',String(epoch));forced.add(key);}const r=await fetch(import.meta.env.BASE_URL+'api/industries?'+q,{signal,cache:force?'no-store':'default'});const j=await r.json();if(!r.ok||j.error)throw Error(j.error||'Industry lookup failed');if(current===epoch&&j.sources?.every(s=>['updated','cached'].includes(s.status)))cache.set(key,{t:Date.now(),value:j});return j;};
 if(signal||force)return task();if(!flight.has(key))flight.set(key,task().finally(()=>flight.delete(key)));return flight.get(key);
}
export function mergeUtilities(osm,gov){
 const base=osm||{substations:[],lines:[],industries:[],villages:[],residential:[],water:[],parts:{}};
 const unique=(a,b)=>[...new Map([...a,...b].map(x=>[x.id||x.name+':'+x.d,x])).values()];
 return {...base,governmentSources:gov?.sources||[],substations:unique(base.substations||[],gov?.substations||[]),lines:unique(base.lines||[],gov?.lines||[]),water:unique(base.water||[],gov?.water||[])};
}
export function currentIndustryRows(live,pt,r){return selectIndustries(mergeIndustryLeads(live.industries?.records||[],live.osm?.industries||[]),pt,r);}

let snapshot=null;
export async function industrySnapshot({signal}={}){
 if(snapshot)return snapshot;
 const r=await fetch(import.meta.env.BASE_URL+'data/industry_snapshot.json',{signal});if(!r.ok)throw Error('Industry snapshot unavailable');
 const d=await r.json();if(d.version!==1||!Array.isArray(d.records))throw Error('Industry snapshot schema invalid');
 const records=d.records.map(x=>normalizeIndustry(x,{id:x.sourceId||x.properties?.sourceId||'disclosures',url:x.sourceUrl||x.properties?.sourceUrl||x.properties?.source||'https://www.godrejagrovet.com/'})).filter(Boolean);
 snapshot={origin:'snapshot',checkedAt:d.generatedAt,records,sources:(d.sources||[]).map(s=>({...s,status:['updated','limited'].includes(s.status)?'snapshot / '+s.status:s.status})),notes:['Deployed public snapshot; live source checks run in the background.']};return snapshot;
}
