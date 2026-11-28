import {json,fail,fetchT,km} from './_lib/util.js';
const cache=new Map(),pending=new Map();
export async function POST(request){
 const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return fail('Same-origin route lookup required',403);
 let body;try{body=await request.json();}catch{return fail('JSON required');}
 const valid=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=66&&p[0]<=99&&p[1]>=5&&p[1]<=38;
 if(!valid(body?.origin)||!Array.isArray(body.destinations)||!body.destinations.length||body.destinations.length>24||!body.destinations.every(d=>typeof d.id==='string'&&d.id.length<60&&valid(d.at)&&km(body.origin,d.at)<=150))return fail('Valid origin and up to 24 nearby destinations required');
 const key=JSON.stringify(body),old=cache.get(key);if(old&&Date.now()-old.t<7*864e5)return json(old.value);
 if(!pending.has(key))pending.set(key,(async()=>{
  const points=[body.origin,...body.destinations.map(d=>d.at)],coords=points.map(p=>p.map(v=>v.toFixed(5)).join(',')).join(';');
  const q=new URLSearchParams({sources:'0',destinations:body.destinations.map((_,i)=>i+1).join(';'),annotations:'distance,duration'});
  const response=await fetchT('https://router.project-osrm.org/table/v1/driving/'+coords+'?'+q,{},10000);
  const data=await response.json();
  if(!response.ok||data.code!=='Ok'||!Array.isArray(data.distances?.[0]))throw new Error(data.message||'Routing service could not locate the catchment roads');
  const routes=body.destinations.map((d,i)=>{const start=data.sources?.[0]?.distance,end=data.destinations?.[i]?.distance;const matched=Number.isFinite(start)&&Number.isFinite(end)&&start<=1500&&end<=1500;return {id:d.id,at:d.at,roadKm:matched&&Number.isFinite(data.distances[0][i])?(data.distances[0][i]+start+end)/1000:null,hours:matched&&Number.isFinite(data.durations?.[0]?.[i])?data.durations[0][i]/3600:null,lastMileKm:matched?(start+end)/1000:null,access:matched?'Road routing + unverified last-mile access':'Representative point too far from a mapped road; use distance allowance'};});
  const value={routes,source:'OSRM / OpenStreetMap driving routes (representative zone access; not truck access survey)',source_url:'https://project-osrm.org/docs/v26.5.0/http',checked_at:new Date().toISOString()};cache.set(key,{value,t:Date.now()});if(cache.size>80)cache.delete(cache.keys().next().value);return value;
 })().finally(()=>pending.delete(key)));
 try{return json(await pending.get(key));}catch(e){return fail('Road routing unavailable: '+e.message,502);}
}
