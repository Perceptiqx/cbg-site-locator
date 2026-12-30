/* eslint-disable no-unused-vars -- S1.1 Item 0: pre-existing unused binding; tracked outside crash fix. no-undef remains enforced. */
import {json,fail,fetchJSON} from './_lib/util.js';
const cache=new Map(),inflight=new Map();
const valid=p=>Array.isArray(p)&&p.length>=2&&p.slice(0,2).every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
export function photonPlaces(j){return (j.features||[]).filter(f=>valid(f.geometry?.coordinates)).map(f=>{const p=f.properties||{};return {type:'place',pt:f.geometry.coordinates.slice(0,2),label:p.name||p.city||p.street||'Place',sub:[p.housenumber,p.street,p.city,p.county,p.state,p.country].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i&&v!==p.name).join(', '),source:'OpenStreetMap / Photon'};});}
export async function GET(request){
 const q=(new URL(request.url).searchParams.get('q')||'').trim();
 if(q.length<2||q.length>160)return fail('Enter 2–160 characters');
 const key=q.toLocaleLowerCase(),old=cache.get(key);if(old&&Date.now()-old.t<216e5)return json(old.value,{cache:21600});
 try{if(!inflight.has(key))inflight.set(key,(async()=>{
 let results=[],warnings=[],provider='Photon';
 const endpoint=globalThis.process?.env?.PHOTON_SEARCH_URL||'https://photon.komoot.io/api/';
 const u=new URL(endpoint);if(u.protocol!=='https:')throw Error('Search endpoint must use HTTPS');
 u.searchParams.set('q',q);u.searchParams.set('limit','8');u.searchParams.set('lang','en');u.searchParams.set('lat','17');u.searchParams.set('lon','80');
 try{results=photonPlaces(await fetchJSON(u.toString(),{},7000));}catch(e){warnings.push('Address search unavailable: '+e.message);}
 if(!results.length){provider='Open-Meteo / GeoNames';try{
 const j=await fetchJSON('https://geocoding-api.open-meteo.com/v1/search?'+new URLSearchParams({name:q,count:8,language:'en',format:'json'}),{},5000);
 results=(j.results||[]).filter(p=>valid([p.longitude,p.latitude])).map(p=>({type:'place',pt:[p.longitude,p.latitude],label:p.name,sub:[p.admin2,p.admin1,p.country].filter(Boolean).join(', '),source:provider}));
 }catch(e){warnings.push('Town search unavailable: '+e.message);}}
 const seen=new Set();results=results.filter(p=>{const k=p.label.toLowerCase()+':'+p.pt.map(v=>v.toFixed(4));if(seen.has(k))return false;seen.add(k);return true;});
 if(!results.length&&warnings.length===2)throw Error(warnings.join('; '));
 const value={results,provider,warnings,attribution:'OpenStreetMap contributors / GeoNames'};
 if(results.length){cache.set(key,{t:Date.now(),value});if(cache.size>200)cache.delete(cache.keys().next().value);}return value;
 })().finally(()=>inflight.delete(key)));
 return json(await inflight.get(key),{cache:3600});
 }catch(e){return fail('Place search temporarily unavailable. Try again or enter latitude, longitude.',502);}
}
