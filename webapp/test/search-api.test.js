import test from 'node:test';
import assert from 'node:assert/strict';
import {GET,photonPlaces} from '../api/search.js';
test('place API accepts towns outside old AP/TG bbox and returns geographic results',async()=>{
 const old=globalThis.fetch;let url;
 globalThis.fetch=async u=>{url=String(u);return Response.json({features:[{geometry:{coordinates:[77.2,28.6]},properties:{name:'New Delhi',country:'India'}}]});};
 try{const r=await GET(new Request('https://local/api/search?q=Delhi-unit'));const d=await r.json();assert.equal(r.status,200);assert.equal(d.results[0].label,'New Delhi');assert.ok(!url.includes('bbox='));}finally{globalThis.fetch=old;}
});
test('town lookup falls back when address provider fails, with honest provider attribution',async()=>{
 const old=globalThis.fetch;globalThis.fetch=async u=>String(u).includes('photon')?new Response('Unavailable',{status:503}):Response.json({results:[{name:'Madhira',latitude:16.91,longitude:80.4,admin1:'Telangana',country:'India'}]});
 try{const r=await GET(new Request('https://local/api/search?q=Madhira-fallback-unit'));const d=await r.json();assert.equal(r.status,200);assert.equal(d.results[0].source,'Open-Meteo / GeoNames');assert.ok(d.warnings.length);}finally{globalThis.fetch=old;}
});
test('failed geocoding is explicit and does not return map pins as place matches',async()=>{
 const old=globalThis.fetch;globalThis.fetch=async()=>new Response('Unavailable',{status:503});
 try{const r=await GET(new Request('https://local/api/search?q=failed-search-unit'));assert.equal(r.status,502);assert.ok((await r.json()).error);}finally{globalThis.fetch=old;}
});
test('provider coordinates are validated before becoming map destinations',()=>{
 const p=photonPlaces({features:[{geometry:{coordinates:[500,0]}},{geometry:{coordinates:[80,17]},properties:{name:'Village'}}]});assert.equal(p.length,1);assert.equal(p[0].label,'Village');
});
