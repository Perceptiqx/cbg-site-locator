/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
import {GET as utilityGET} from './_lib/industry-utilities.js';
import {json,fail,pointFrom,coordCacheKey,CACHE_7D,CACHE_PARTIAL} from './_lib/util.js';
import {withRequestBudget} from './_lib/upstream.js';
import {connector} from './_lib/industry-connectors.js';
import {checkDataGov} from './_lib/datagov.js';
import {authenticated} from './_lib/research-auth.js';
import {loadOvertureNear,mergeIndustryLeads} from './_lib/overture.js';
import {SOURCE_IDS,normalizeIndustry,selectIndustries,industrySummary} from '../shared/industry-model.js';
import SNAPSHOT from '../public/data/industry_snapshot.json' with {type:'json'};
const cache=new Map(),inflight=new Map(),TTL=6*3600000;
function normalizeSnapshot(snapshot){return (snapshot.records||[]).map(r=>normalizeIndustry(r,{id:r.sourceId||r.properties?.sourceId||'disclosures',url:r.sourceUrl||r.properties?.sourceUrl||r.properties?.source||'https://www.godrejagrovet.com/'})).filter(Boolean);}
// The bundled snapshot cannot change while an instance is alive: normalise it once, not on every request.
let bundledRecords=null;
export function snapshotRecords(snapshot=SNAPSHOT){
 if(snapshot!==SNAPSHOT)return normalizeSnapshot(snapshot);
 bundledRecords??=normalizeSnapshot(SNAPSHOT);
 return [...bundledRecords];
}
export async function fetchIndustries(ctx,{refresh=false,parts=SOURCE_IDS}={}){
 const records=snapshotRecords(),sources=[];
 const jobs=parts.map(id=>async()=>{
  const key=JSON.stringify([id,ctx.pt,ctx.radius,ctx.state,ctx.district]),old=cache.get(key);
  if(!refresh&&old&&Date.now()-old.t<TTL){records.push(...old.value.records);sources.push({...old.value.source,status:old.value.source.status==='limited'?'limited':'cached',cached:true});return;}
  try{const result=await connector(id,ctx),status=result.status||(result.limited?'limited':'updated');
   const source={id,status,url:result.url,records:result.records.length,matched:result.matched??null,checkedAt:new Date().toISOString(),sourceDate:null,message:result.message||((id==='apiic'||id==='tgrac')?'Allotment/plot records do not establish current operation.':'')};
   records.push(...result.records);sources.push(source);
   if(['updated','limited'].includes(status)){cache.set(key,{t:Date.now(),value:{records:result.records,source}});if(cache.size>32)cache.delete(cache.keys().next().value);}
  }catch(e){if(old&&Date.now()-old.t<7*86400000){records.push(...old.value.records);sources.push({...old.value.source,status:'stale',error:String(e.message).slice(0,300)});}else sources.push({id,status:'unavailable',records:0,checkedAt:new Date().toISOString(),error:String(e.message).slice(0,300)});}
 });
 let cursor=0;await Promise.all([0,1].map(async()=>{while(cursor<jobs.length)await jobs[cursor++]();}));
 const selected=selectIndustries(records,ctx.pt,ctx.radius),mapped=selected.filter(x=>x.point),addressOnly=selected.filter(x=>!x.point&&ctx.district&&x.district.toLowerCase()===ctx.district.toLowerCase());
 // Model 8.6: Overture places + gov connectors, deduped at 250 m (gov wins).
 let overture=null,merged=[];
 try{
  overture=await loadOvertureNear(ctx.pt,{radiusKm:ctx.radius,habitation:false});
  merged=mergeIndustryLeads(mapped,overture.industryLeads||[],[],250);
  sources.push({id:'overture',status:overture.step==='missing'?'unavailable':'snapshot',records:(overture.industryLeads||[]).length,checkedAt:new Date().toISOString(),message:'Overture places industrial categories; 250 m dedupe vs APIIC/TGRAC/OCMMS/Udyam'});
 }catch(e){
  sources.push({id:'overture',status:'unavailable',records:0,error:String(e.message).slice(0,200)});
  merged=mapped;
 }
 const sourceOrder=id=>{const i=SOURCE_IDS.indexOf(id);return i<0?SOURCE_IDS.length+1:i;};
 return {version:1,checkedAt:new Date().toISOString(),snapshotAt:SNAPSHOT.generatedAt,point:ctx.pt,radiusKm:ctx.radius,records:[...mapped.slice(0,1200),...addressOnly.slice(0,300)],mergedLeads:merged.slice(0,400),overture:{step:overture?.step||'missing',places:overture?.places?.length||0,industryLeads:(overture?.industryLeads||[]).length},summary:industrySummary([...mapped,...addressOnly]),truncated:mapped.length>1200||addressOnly.length>300,sources:sources.sort((a,b)=>sourceOrder(a.id)-sourceOrder(b.id)),notes:['Address-only records are district discovery leads, not factories proven inside the radius.','Business classification is an inference; available residue and buyer acceptance remain unconfirmed.','Overture industrial places merge with government leads at 250 m (government preferred).']};
}
// Admin-only integration check. Results are summaries (status, fields, dates); never records or the key.
let datagovCheck=null,datagovFlight=null;
export async function datagovGET(request,{now=Date.now(),check=checkDataGov}={}){
 if(!authenticated(request))return fail('Unlock with the research passcode to run the data.gov.in integration check.',401);
 const force=new URL(request.url).searchParams.has('refresh');
 if(!force&&datagovCheck&&now-datagovCheck.t<600000)return json({...datagovCheck.value,cached:true},{cache:0});
 if(!datagovFlight)datagovFlight=check().then(value=>{datagovCheck={t:Date.now(),value};return value;}).finally(()=>{datagovFlight=null;});
 try{return json(await datagovFlight,{cache:0});}catch{return fail('data.gov.in integration check failed to run.',502);}
}
export const GET=request=>{const kind=new URL(request.url).searchParams.get('kind');return kind==='utilities'?utilityGET(request):kind==='datagov'?datagovGET(request):industriesGET(request);};
const industriesGET=request=>withRequestBudget(async()=>{
 const u=new URL(request.url),pt=pointFrom(request.url),radius=Number(u.searchParams.get('r')||25);
 if(!pt||!Number.isFinite(radius)||radius<1||radius>50)return fail('Valid India coordinates and radius 1–50 km required');
 const state=(u.searchParams.get('state')||'').trim(),district=(u.searchParams.get('district')||'').trim();
 if(state.length>80||district.length>100||/[<>]/.test(state+district))return fail('Invalid district/state');
 const parts=u.searchParams.has('parts')?u.searchParams.get('parts').split(','):SOURCE_IDS;
 if(!parts.length||parts.some(p=>!SOURCE_IDS.includes(p)))return fail('Unknown industry connector');
 const ctx={pt,radius,state,district},key=JSON.stringify([coordCacheKey(pt),radius,state,district,parts,!!u.searchParams.get('refresh')]);
 try{if(!inflight.has(key))inflight.set(key,fetchIndustries(ctx,{parts,refresh:u.searchParams.has('refresh')}).finally(()=>inflight.delete(key)));
  const result=await inflight.get(key);
  const partial=!!(result.sources||[]).some(s=>['unavailable','partial','stale','limited'].includes(s.status));
  return json({...result,partial},{cache:partial?0:CACHE_7D,swr:CACHE_7D,partialCache:u.searchParams.has('refresh')?0:CACHE_PARTIAL});
 }catch(e){return fail('Industry pipeline unavailable; previous snapshot retained.',502);}
},42000,request.signal);
