import test from 'node:test';
import assert from 'node:assert/strict';
import {landGrid,assessLand,waterAt,coverAt,dueDiligence} from '../src/land-intelligence.js';
import {createLandExplorer,handleLandClick,landDetailHTML,landExplorerHTML} from '../src/land-explorer.js';
const at=[80.4,17];
const gw={stations:Array.from({length:5},(_,i)=>({lon:80.4+.01*i,lat:17,d:99,age_days:2,latest:{depth:5,t:'2026-11-29'},name:'Well '+i}))};
test('spatial water recalculates distance, rejects stale/QC and does not assert yield',()=>{
 const w=waterAt(at,gw);assert.equal(w.status,'favourable');assert.ok(w.depth<=5.001);assert.equal(w.nearestKm,0);
 assert.equal(waterAt([81.4,17],gw).status,'unknown');
 assert.equal(waterAt(at,{stations:gw.stations.map(w=>({...w,age_days:300}))}).depth,null);
 assert.equal(waterAt(at,{stations:gw.stations.map(w=>({...w,qc:true}))}).depth,null);
});
test('soil values stay local and do not make an unobserved farm fertile',()=>{
 assert.equal(assessLand(at,{gw,soil:{phh2o:6.8}},at,'soil').ph,6.8);
 assert.equal(assessLand([80.41,17],{gw,soil:{phh2o:6.8}},at,'soil').ph,null);
 assert.equal(assessLand(at,{gw,soil:{phh2o:6.8}},at,'suitability').status,'unknown');
});
test('radius aggregate land statistics never become cell-specific cropland',()=>{
 assert.equal(coverAt(at,{byRadius:{10:{40:100}}}),null);
 const land={grid:{w:80.39,n:17.01,res:.02,W:1,H:1,data:[40]}};
 assert.equal(coverAt(at,land),40);
 const A=assessLand(at,{gw,soil:{phh2o:6.8},land},at,'suitability');assert.equal(A.status,'caution');
 const B=assessLand(at,{gw,land:{grid:{...land.grid,data:[80]}}},at,'suitability');assert.equal(B.status,'excluded');
});
test('grid polygons are closed, radius-clipped and bounded for large radii',()=>{
 for(const radius of [5,15,50]){const G=landGrid(at,radius,{gw});assert.ok(G.geojson.features.length>10&&G.geojson.features.length<2000);
 for(const f of G.geojson.features){const r=f.geometry.coordinates[0];assert.deepEqual(r[0],r.at(-1));for(const c of r){const dx=(c[0]-at[0])*111.32*Math.cos(at[1]*Math.PI/180),dy=(c[1]-at[1])*110.57;assert.ok(Math.hypot(dx,dy)<=radius+.0001);}}
 }
});
test('ownership is never inferred and imported names are escaped in evidence cards',()=>{
 assert.equal(assessLand(at,{gw},at,'ownership').ownership,'Unverified');
 const record={owner_name:'<img onerror=alert(1)>',survey_number:'12',source_url:'https://example.gov.in/record',record_date:'2026-11-01'};
 const G=landGrid(at,5,{gw,farms:[{name:'Farm',lon:80.4,lat:17,record,geometry:{type:'Polygon',coordinates:[[[80.4,17],[80.401,17],[80.401,17.001],[80.4,17]]]}}]},'ownership');
 const d=G.details.get('parcel-0');assert.equal(d.ownership,'Imported record — verify');const html=landDetailHTML(d);assert.ok(html.includes('&lt;img'));assert.ok(!html.includes('<img onerror'));assert.ok(html.includes('Not identified; no crop API'));
});
test('mapped water distance is geometry-based without asserting canal allocation',()=>{
 const A=assessLand(at,{gw,osm:{water:[{name:'Canal lead',geometry:[[80.4,16.99],[80.4,17.01]]}]}},at);
 assert.ok(A.mappedWater.km<.001);assert.equal(A.mappedWater.name,'Canal lead');
});

test('due diligence checklist stays honest about missing crop and ownership APIs',()=>{
 const items=dueDiligence({gw,land:{grid:{data:[40]}},soil:{phh2o:6.5},osm:{water:[{geometry:[[80.4,17],[80.41,17]]}]},farms:[{record:{survey_number:'1',owner_name:'A',source_url:'https://example.gov.in',record_date:'2026-01-01'}}]},{caution:4,unknown:2},15);
 assert.equal(items.find(i=>i.id==='crop').state,'open');
 assert.equal(items.find(i=>i.id==='water').state,'ready');
 assert.equal(items.find(i=>i.id==='ownership').state,'partial');
 assert.ok(landExplorerHTML({enabled:false,mode:'water'},{gw},{},15).includes('Land due diligence'));
});

test('map clicks inspect cells without dropping another pin, and hidden/disposed layers stop intercepting',()=>{
 const layers=new Map(),sources=new Map(),handlers=new Map();let selected;
 const map={on:(k,v)=>handlers.set(k,v),off:k=>handlers.delete(k),isStyleLoaded:()=>true,getLayer:k=>layers.get(k),getSource:k=>sources.get(k),addSource:(k,s)=>sources.set(k,{data:s.data,setData(d){this.data=d;}}),addLayer:l=>layers.set(l.id,l),setLayoutProperty(){},removeLayer:k=>layers.delete(k),removeSource:k=>sources.delete(k),queryRenderedFeatures:()=>[{properties:{id:'screen-0'}}]};
 const c=createLandExplorer(map,at,d=>selected=d);c.update({gw},5,true,'water');assert.ok(layers.has('li-fill'));assert.equal(handleLandClick({point:{x:1,y:1}}),true);assert.equal(selected.kind,'Screening cell, not a land parcel');
 layers.clear();sources.clear();handlers.get('style.load')();assert.ok(layers.has('li-fill'));
 c.update({gw},5,false,'water');assert.equal(handleLandClick({point:{}}),false);c.dispose();assert.equal(sources.size,0);assert.equal(layers.size,0);assert.equal(handlers.size,0);
});
