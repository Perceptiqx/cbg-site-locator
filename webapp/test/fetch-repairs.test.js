import test from 'node:test';
import assert from 'node:assert/strict';
import {writeArrayBuffer} from 'geotiff';
import {readRaster} from '../api/_lib/raster.js';
import {GET as osm, _test as osmTest} from '../api/osm.js';
import {assessLand} from '../src/land-intelligence.js';
test('numeric TIFF preserves spatial extents and crosswalks actual classes',async()=>{
 const fetch=globalThis.fetch;
 const tif=writeArrayBuffer(new Uint8Array([5,1,7,2]),{width:2,height:2,GeographicTypeGeoKey:4326,ModelTiepoint:[0,0,0,80,17,0],ModelPixelScale:[.01,.01,0]});
 globalThis.fetch=async()=>new Response(tif,{headers:{'content-type':'image/tiff'}});
 try{const g=await readRaster('https://example.test/raster',{crosswalk:{5:40,1:80,7:50,2:10}});assert.deepEqual(g.data,[40,80,50,10]);assert.equal(g.W,2);assert.equal(g.n,17);assert.ok(Math.abs(g.resY-.01)<1e-9);}finally{globalThis.fetch=fetch;}
});
test('raster rejects rendered images and malformed provider responses',async()=>{
 const fetch=globalThis.fetch;globalThis.fetch=async()=>new Response('{}',{headers:{'content-type':'application/json'}});
 try{await assert.rejects(()=>readRaster('https://example.test/raster'),/numeric TIFF/);}finally{globalThis.fetch=fetch;}
});
test('spatial soil grid samples each location instead of copying pin pH',()=>{
 const phGrid={w:80,n:17,W:2,H:2,res:.1,resY:.2,data:[6.5,8.8,null,7]};
 assert.equal(assessLand([80.15,16.9],{soil:{phGrid,phh2o:6.5}},[80,17],'soil').ph,8.8);
 assert.equal(assessLand([80.05,16.7],{soil:{phGrid,phh2o:6.5}},[80,17],'soil').ph,null);
});
test('one OSM part failing does not discard another successful part',async()=>{
 const fetch=globalThis.fetch;
 osmTest.reset(); osmTest.setForceOverpass(true);
 globalThis.fetch=async(_url,opts)=>String(opts.body).includes('power')?new Response('Busy',{status:503}):Response.json({elements:[{type:'node',id:5,lon:80.8,lat:17.8,tags:{natural:'water',name:'Tank'}}]});
 try{const r=await osm(new Request('https://local/api/osm?lat=17.8&lon=80.8&parts=power,water&refresh=1&overpass=1'));const d=await r.json();assert.equal(r.status,200);assert.equal(d.parts.power.ok,false);assert.equal(d.parts.water.ok,true);assert.equal(d.water[0].name,'Tank');}finally{globalThis.fetch=fetch;osmTest.reset();}
});
test('livestock-only Overpass miss retries once and returns 200 when the second pass succeeds',async()=>{
 const fetch=globalThis.fetch;
 osmTest.reset(); osmTest.setForceOverpass(true);
 let n=0;
 globalThis.fetch=async()=>{
  n++;
  if(n<=3)return new Response('Busy',{status:503});
  return Response.json({elements:[{type:'node',id:44,lon:80.25,lat:16.89,tags:{amenity:'animal_shelter',name:'Goshala'}}]});
 };
 try{
  const r=await osm(new Request('https://local/api/osm?lat=16.88711&lon=80.24327&parts=livestock&refresh=1&overpass=1'));
  const d=await r.json();
  assert.equal(r.status,200);
  assert.equal(d.parts.livestock.ok,true);
  assert.equal(d.livestockCount,1);
  assert.ok(n>3,'second Overpass pass runs after the first mirror set misses');
 }finally{globalThis.fetch=fetch;osmTest.reset();}
});
test('OSM refresh failure retains last-good geometry but marks it stale',async()=>{
 const fetch=globalThis.fetch;
 osmTest.reset(); osmTest.setForceOverpass(true);
 globalThis.fetch=async()=>Response.json({elements:[{type:'node',id:8,lon:81,lat:18,tags:{power:'substation',voltage:'33000'}}]});
 try{await osm(new Request('https://local/api/osm?lat=18&lon=81&parts=power&refresh=1&overpass=1'));globalThis.fetch=async()=>new Response('Busy',{status:503});const r=await osm(new Request('https://local/api/osm?lat=18&lon=81&parts=power&refresh=2&overpass=1'));const d=await r.json();assert.equal(d.parts.power.stale,true);assert.equal(d.parts.power.ok,false);assert.equal(d.substations[0].voltage_kv,33);}finally{globalThis.fetch=fetch;osmTest.reset();}
});

test('industry bbox lookup filters results to the circle and reports complete radius',async()=>{
 // Force Overpass — Overture tiles are preferred for industry when present.
 const fetch=globalThis.fetch;let query='';
 globalThis.fetch=async(_url,opts)=>{query=new URLSearchParams(opts.body).get('data');return Response.json({elements:[
 {type:'node',id:91,lon:80,lat:17.01,tags:{industrial:'rice_mill',name:'Near rice mill'}},
 {type:'node',id:92,lon:80.5,lat:17.5,tags:{industrial:'rice_mill',name:'Outside circle'}}
 ]});};
 try{const r=await osm(new Request('https://local/api/osm?lat=17&lon=80&parts=industry&refresh=1&overpass=1')),d=await r.json();
 assert.doesNotMatch(query,/around:/);assert.match(query,/nwr\([0-9.,-]+\)\[industrial\]/);
 assert.equal(d.parts.industry.ok,true);assert.equal(d.parts.industry.radiusKm,50);
 assert.equal(d.industryCount,1);assert.equal(d.industries[0].name,'Near rice mill');
 }finally{globalThis.fetch=fetch;}
});
test('industry smaller-radius failover is labelled and excludes outside-radius features',async()=>{
 const fetch=globalThis.fetch;let count=0;
 globalThis.fetch=async()=>++count<3?new Response('Busy',{status:503}):Response.json({elements:[
 {type:'node',id:93,lon:80,lat:18.2,tags:{industrial:'rice_mill',name:'Outside fallback'}}
 ]});
 try{const d=await(await osm(new Request('https://local/api/osm?lat=18&lon=80&parts=industry&refresh=1&overpass=1'))).json();
 assert.equal(d.parts.industry.limited,true);assert.equal(d.parts.industry.radiusKm,15);assert.equal(d.industries.length,0);
 }finally{globalThis.fetch=fetch;}
});
