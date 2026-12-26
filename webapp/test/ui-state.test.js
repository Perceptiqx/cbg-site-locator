// Component/state smoke checks through the real Vite bundle; no external calls.
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
let ui;
const data=new Map();
function mandalGeojsonResponse(){
 return Response.json({type:'FeatureCollection',features:[{type:'Feature',properties:{state:'Telangana'},geometry:{type:'Polygon',coordinates:[[[77,12],[85,12],[85,20],[77,20],[77,12]]]}}]});
}
function withMandalFetch(handler){return async(url,opts)=>{if(String(url).includes('mandals_ap_tg'))return mandalGeojsonResponse();return handler(url,opts);};}
function setup(){
 ui.resetAptgMandalsCacheForTests();
 data.clear();globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 globalThis.document={activeElement:null,addEventListener(){},removeEventListener(){},dispatchEvent(){},querySelector(){return null;}};
 ui.app.map={getSource(){return {setData(){}};},getLayer(){return false;}};ui.app.states=[];ui.app.ga={};ui.app.raw={};ui.app.cfg={};ui.app.facets={};ui.app.range={};
 for(const id of ['plants','ipsv','cng','mother','cgs','sites']){ui.app.raw[id]={type:'FeatureCollection',features:[]};ui.app.cfg[id]={render:'circle'};}
 globalThis.fetch=withMandalFetch(async()=>{throw new Error('Fixture offline');});
}
before(async()=>{await build({logLevel:'silent',cacheDir:'test/.vite-cache-ui',build:{ssr:'test/harness.js',outDir:'test/.runtime',emptyOutDir:true},ssr:{noExternal:true}});ui=await import('./.runtime/harness.js');});
after(async()=>{await fs.rm(new URL('./.runtime',import.meta.url),{recursive:true,force:true});});
async function waitForPanel(e, re, ms = 2000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (re.test(e.innerHTML)) return;
    await new Promise(r => setTimeout(r, 20));
  }
  assert.match(e.innerHTML, re);
}
test('site panel renders automatic estimates and does not force a saved site',async()=>{
 setup();const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector(){return null;}};
 ui.mountFeasibility(e,[80,17],{analysis:{score:80}});await waitForPanel(e,/Automatic estimate/);assert.match(e.innerHTML,/5\/5 modelled parts/);assert.doesNotMatch(e.innerHTML,/Assessment incomplete/);assert.match(e.innerHTML,/Unsaved pin/);assert.equal(ui.siteScenario([81,18]).tpd,15);e._dispose();
});
test('the live five-screen shell keeps the site tools, source details and editable checklist',async()=>{
 setup();
 const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector(){return null;}};
 ui.mountFeasibility(e,[80.314,17.314],{analysis:{score:80},offtakeHTML:'<p>Supplier network fixture</p>'});
 await waitForPanel(e,/Supplier network fixture/);
 try{
  assert.match(e.innerHTML,/<div class="m88-shell">/);
  assert.match(e.innerHTML,/data-m88-tab="decision" aria-current="page"/);
  assert.deepEqual([...e.innerHTML.matchAll(/data-analysis-view="(\w+)"/g)].map(x=>x[1]),['decision','ledger','money','site','supply','insights','checks','compare','workings']);
  assert.doesNotMatch(e.innerHTML,/data-m88-tab="todo"/);
  const section=id=>e.innerHTML.split(`data-analysis-view="${id}"`)[1].split('data-analysis-view=')[0];
  assert.match(section('site'),/Supplier network fixture/);
  for(const key of ['feed','dung','mix','sources','farms','delivery','water','power','checks','land-intelligence'])assert.ok(section('site').includes(`data-sec="${key}"`),key);
  for(const feature of ['data-auto-reset','data-analysis-progress','data-score-proof','data-ai-box','data-sec="strategy"','data-sec="pricestack"','data-sec="evidence"'])assert.ok(section('workings').includes(feature),feature);
  assert.match(section('money'),/data-m88-sizes/);assert.match(section('money'),/data-k="interestPct"/);
  assert.match(section('checks'),/data-feature="checks-evidence"/);
  assert.match(section('checks'),/data-m88-todo=/);
  const t={dataset:{m88Todo:'verify:economics'},checked:true};
  e.onchange({target:t});
  assert.match(section('checks'),/data-m88-todo="verify:economics"[^>]+checked/);
  assert.equal(e._scenario.inputs.evidence.todos['verify:economics'].done,true);
  assert.notEqual(e._scenario.inputs.manualOverrides.plantCapexCr,true);
  assert.equal(data.has('cbg-atlas:userSites'),false);
 }finally{e._dispose();}
});
test('pin inside the box but outside mandals shows the outside message only',async()=>{
 setup();
 const mandals=JSON.parse(await fs.readFile(path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../data/mandals_ap_tg.geojson'),'utf8'));
 globalThis.fetch=async url=>{
  if(String(url).includes('mandals_ap_tg'))return Response.json(mandals);
  throw new Error('Fixture offline');
 };
 const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector(){return null;}};
 ui.mountFeasibility(e,[77.35,14.2],{});
 await waitForPanel(e,/not within an Andhra Pradesh or Telangana mandal/);
 assert.doesNotMatch(e.innerHTML,/Checking live sources/);
 assert.doesNotMatch(e.innerHTML,/data-feature="decision-gauge-score"/);
 assert.doesNotMatch(e.innerHTML,/data-feature="decision-gates"/);
 e._dispose();
});
test('failed mandal coverage map keeps the workbench shell and pending score',async()=>{
 setup();
 globalThis.fetch=async url=>{
  if(String(url).includes('mandals_ap_tg'))throw new Error('map offline');
  throw new Error('Fixture offline');
 };
 const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector(){return null;}};
 ui.mountFeasibility(e,[80,17],{analysis:{score:80}});
 await waitForPanel(e,/Automatic estimate/);
 assert.doesNotMatch(e.innerHTML,/Mandal coverage map unavailable/);
 assert.match(e.innerHTML,/Location could not be confirmed/);
 assert.match(e.innerHTML,/m88-peek-score[^>]*>—<small>\/100<\/small>/);
 e._dispose();
});
test('a late mandal map response cannot repaint a closed selection',async()=>{
 setup();
 let resolveMandal;
 globalThis.fetch=async url=>{
  if(String(url).includes('mandals_ap_tg'))return new Promise(resolve=>{resolveMandal=()=>resolve(Response.json({type:'FeatureCollection',features:[]}));});
  throw new Error('Fixture offline');
 };
 let paints=0,html='';const e={isConnected:true,get innerHTML(){return html;},set innerHTML(v){html=v;paints++;},addEventListener(){},querySelector(){return null;}};
 ui.mountFeasibility(e,[80.5,17.5],{analysis:{score:90}});await new Promise(resolve=>setTimeout(resolve,15));
 assert.equal(typeof resolveMandal,'function');e._dispose();const count=paints;
 resolveMandal();await new Promise(resolve=>setTimeout(resolve,25));assert.equal(paints,count);
});
test('a late place response cannot repaint a closed selection',async()=>{
 setup();let resolvePlace;
 globalThis.fetch=withMandalFetch(async url=>{if(String(url).includes('/api/place?'))return new Promise(resolve=>{resolvePlace=resolve;});throw new Error('Fixture offline');});
 let paints=0,html='';const e={isConnected:true,get innerHTML(){return html;},set innerHTML(v){html=v;paints++;},addEventListener(){},querySelector(){return null;}};
 ui.mountFeasibility(e,[80.5,17.5],{analysis:{score:90}});await new Promise(resolve=>setTimeout(resolve,15));assert.equal(typeof resolvePlace,'function');e._dispose();const count=paints;
 resolvePlace(Response.json({district:'Khammam',state:'Telangana'}));await new Promise(resolve=>setTimeout(resolve,5));assert.equal(paints,count);
});
test('saved scenarios retain their own inputs without leaking to another site',()=>{
 setup();data.set('cbg-atlas:userSites',JSON.stringify([{id:'a',lat:17,lon:80,inputs:{tpd:12}},{id:'b',lat:18,lon:81,inputs:{tpd:20}}]));
 assert.equal(ui.siteScenario([80,17],'a').tpd,12);assert.equal(ui.siteScenario([81,18],'b').tpd,20);
 assert.equal(ui.persistScenario('a',{tpd:10},{score:50}),true);assert.equal(ui.siteScenario([81,18],'b').tpd,20);
});
test('a failed source refresh keeps last good public layers and private sites',()=>{
 setup();const plant={type:'Feature',geometry:{type:'Point',coordinates:[80,17]},properties:{id:'p',name:'Last good'}};
 ui.app.raw.plants.features=[plant];ui.app.raw.sites.features=[{...plant,properties:{id:'private',name:'Private site'}}];
 ui.applyPublicSnapshot({layers:{},sources:[{id:'gobardhan',status:'failed'}]},{persist:true});
 assert.equal(ui.app.raw.plants.features[0].properties.name,'Last good');assert.equal(ui.app.raw.sites.features[0].properties.id,'private');
});
test('saving immediately after a numeric edit uses a matching new assessment',async()=>{
 setup();const toast={classList:{add(){},remove(){}}};document.querySelector=s=>s==='#toast'?toast:null;
 data.set('cbg-atlas:userSites',JSON.stringify([{id:'quick',lat:17.1,lon:80.1,inputs:{tpd:15}}]));
 const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector(){return null;}};
 ui.mountFeasibility(e,[80.1,17.1],{siteId:'quick',analysis:{score:80}});
 await waitForPanel(e,/data-k="tpd"/);
 const target={dataset:{k:'tpd'},type:'number',value:'12',min:'1',max:'100',hasAttribute(){return false;}};
 e.oninput({target});const button={dataset:{},hasAttribute:k=>k==='data-save-scenario'};e.onclick({target:{closest:()=>button}});
 const saved=JSON.parse(data.get('cbg-atlas:userSites'))[0];assert.equal(saved.inputs.tpd,12);assert.equal(saved.snapshot.inputs.tpd,12);assert.ok(saved.snapshot.economics.costKg>0);e._dispose();
});
test('the mounted workbench renders and applies a capacity/route without saving',async()=>{
 setup();const toast={classList:{add(){},remove(){}}};document.querySelector=s=>s==='#toast'?toast:null;
 data.set('cbg-atlas:feasOpen',JSON.stringify(['workbench']));let box={innerHTML:''};
 const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector:s=>s==='[data-workbench]'?box:null};
 ui.mountFeasibility(e,[80.2,17.2],{analysis:{pt:[80.2,17.2],score:80,cng:{d:10},cgs:{d:20},tapoff:{d:5}}});
 try{for(let i=0;i<80&&!box.innerHTML.includes('data-apply-scenario="12:cgd"');i++)await new Promise(r=>setTimeout(r,25));
 assert.match(e.innerHTML,/data-workbench/);assert.match(box.innerHTML,/data-apply-scenario="12:cgd"/);assert.match(box.innerHTML,/Gross funding/);
 const button={dataset:{applyScenario:'12:cgd'},hasAttribute(){return false;}};e.onclick({target:{closest:()=>button}});
 assert.equal(e._scenario.inputs.tpd,12);assert.equal(e._scenario.inputs.deliveryMode,'cgd');assert.equal(data.has('cbg-atlas:userSites'),false);
 }finally{e._dispose();}
});

test('overview exposes model metrics and score clicks open their weighted evidence breakdown',async()=>{
 setup();let scrolled;
 const proof={open:false,getBoundingClientRect:()=>({top:450})};
 const parts=['offtake','feedstock','water','power'].map(k=>({dataset:{scorePart:k},classList:{toggle(c,on){this.on=on;}}}));
 const root={scrollTop:0,getBoundingClientRect:()=>({top:200}),scrollTo:o=>scrolled=o,querySelector:()=>proof};
 document.getElementById=id=>id==='panel-body'?root:null;
 const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector:s=>s==='details[data-score-proof]'?proof:null,querySelectorAll:()=>parts};
 ui.mountFeasibility(e,[80.3131,17.3131],{analysis:{score:80}});
 await waitForPanel(e,/Site economics and utility needs/);
 try{assert.match(e.innerHTML,/Site economics and utility needs/);assert.match(e.innerHTML,/Funding budget/);assert.match(e.innerHTML,/30% weight/);assert.match(e.innerHTML,/Running cost|Location cost/);
 const button={dataset:{breakdown:'feedstock'},hasAttribute(){return false;}};e.onclick({target:{closest:()=>button}});
 assert.equal(proof.open,true);assert.equal(parts[1].classList.on,true);assert.equal(parts[0].classList.on,false);assert.ok(scrolled.top>0);
 }finally{e._dispose();}
});

test('typing a place shows remote suggestions without moving the map automatically',async()=>{
 setup();const nodes=new Map();const node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',focus(){},handlers:{},classList:{add(){},remove(){},toggle(){}},setAttribute(){},addEventListener(k,f){this.handlers[k]=f;}});return nodes.get(id);};
 document.querySelector=s=>node(s);ui.app.order=[];ui.app.map.getCenter=()=>({toArray:()=>[80,17]});let moved=false;ui.app.map.flyTo=()=>moved=true;
 globalThis.fetch=async()=>Response.json({results:[{type:'place',label:'Uppal',pt:[78.56,17.4],sub:'Hyderabad, Telangana'}]});
 ui.initSearch();const q=node('#q');q.value='Uppal';q.handlers.input();await new Promise(r=>setTimeout(r,540));
 assert.match(node('#results').innerHTML,/Places &amp; addresses|Places & addresses/);assert.match(node('#results').innerHTML,/Uppal/);assert.equal(moved,false);node('#q-clear').onclick();
});

test('power panel excludes unrelated industry failures and uses preliminary sizing wording',async()=>{
 setup();
 globalThis.fetch=withMandalFetch(async url=>{
  if(String(url).includes('/api/osm?'))return Response.json({fetched:new Date().toISOString(),parts:{power:{ok:true,stationRadiusKm:30,lineRadiusKm:12},industry:{ok:false,error:'Industry-only timeout'}},substations:[{kind:'substation',name:'33 kV fixture',voltage_kv:33,at:[80.8,17.8],d:1}],powerLines:[],industries:[],places:[],water:[]});
  throw Error('Fixture offline');
 });
 const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector(){return null;}};
 ui.mountFeasibility(e,[80.81,17.81],{analysis:{score:80}});
 try{
  for(let i=0;i<50&&!e.innerHTML.includes('Industry-only timeout');i++)await new Promise(r=>setTimeout(r,20));
  const power=e.innerHTML.split('data-sec="power"')[1].split('data-sec="sources"')[0];
  assert.match(power,/Contract demand/);assert.match(power,/demand charges at planning rates/);assert.match(power,/Compression is counted once/);
  assert.match(power,/33 kV fixture/);assert.doesNotMatch(power,/Industry-only timeout|Power map lookup unavailable/);
  assert.match(e.innerHTML,/Industry source diagnostics/);
 }finally{e._dispose();}
});

test('government industry leads appear with source precision and cannot auto-confirm supply',async()=>{
 setup();
 const record={id:'gov:fixture',name:'Fixture Dairy',activity:'Milk processing',address:'',district:'Khammam',state:'Telangana',point:[80.3131,17.3131],locationPrecision:'industrial plot boundary point',status:'Allotted',statusKind:'allotted',sourceId:'apiic',sourceUrl:'https://gisviewer.apiic.in/',sourceDate:null,checkedAt:'2026-11-29',profile:{category:'dairy',label:'Dairy processing',role:'feedstock',residues:'Whey / effluent; no dung',caution:'Verify surplus'},capacityTpd:null,procurableTpd:null,supplyConfirmed:false,evidence:[{sourceId:'apiic',id:'fixture',url:'https://gisviewer.apiic.in/'}]};
 globalThis.fetch=withMandalFetch(async url=>{const u=String(url);if(u.includes('/api/place?'))return Response.json({district:'Khammam',state:'Telangana'});if(u.includes('/api/industries?')&&!u.includes('kind=utilities'))return Response.json({records:[record],sources:[{id:'apiic',status:'updated',records:1}],summary:{mapped:1}});if(u.includes('/api/industry-utilities?')||u.includes('kind=utilities'))return Response.json({substations:[],lines:[],gas:[],water:[],sources:[]});throw Error('Fixture offline');});
 const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector(){return null;}};ui.mountFeasibility(e,[80.3131,17.3131],{analysis:{score:80}});
 try{for(let i=0;i<60&&!e.innerHTML.includes('Fixture Dairy');i++)await new Promise(r=>setTimeout(r,20));assert.match(e.innerHTML,/Fixture Dairy/);assert.match(e.innerHTML,/industrial plot boundary point/);assert.match(e.innerHTML,/Procurable surplus: unquantified/);assert.match(e.innerHTML,/data-industry-category/);assert.equal(e._scenario.inputs.evidence.feedstock,undefined);}finally{e._dispose();}
});
test('Decision repaints after a pointer hold that overlapped a live source render',async()=>{
 setup();
 let onDown=null,onUp=null;
 document.addEventListener=(type,fn)=>{if(type==='pointerup')onUp=fn;};
 document.removeEventListener=()=>{};
 const e={isConnected:true,innerHTML:'',addEventListener(type,fn){if(type==='pointerdown')onDown=fn;},removeEventListener(){},querySelector(){return null;}};
 ui.mountFeasibility(e,[80.41,17.41],{analysis:{score:80}});
 try{
  assert.equal(typeof onDown,'function');
  assert.equal(typeof onUp,'function');
  // Let a source failure queue the 60 ms render, then hold the pointer across that timer.
  await new Promise(r=>setTimeout(r,20));
  onDown();
  await new Promise(r=>setTimeout(r,120));
  const held=e.innerHTML.split('data-analysis-view="decision"')[1].split('data-analysis-view=')[0];
  assert.match(held,/Checking live sources/);
  onUp();
  let decision='';
  for(let i=0;i<40;i++){
    await new Promise(r=>setTimeout(r,50));
    decision=e.innerHTML.split('data-analysis-view="decision"')[1].split('data-analysis-view=')[0];
    if(!/Checking live sources/.test(decision)&&/data-feature="decision-gauge-score"/.test(decision))break;
  }
  assert.doesNotMatch(decision,/Checking live sources/);
  assert.match(decision,/data-feature="decision-gauge-score"/);
 }finally{e._dispose();}
});
test('live loads share one request across callers, honour per-caller aborts, and retry transient failures once',async()=>{
 setup();let calls=0,upstream=null,release;
 globalThis.fetch=async(url,opts)=>{if(!String(url).includes('/api/place?'))throw new Error('Fixture offline');calls++;upstream=opts.signal;await new Promise((r,j)=>{release=r;opts.signal.addEventListener('abort',()=>j(opts.signal.reason),{once:true});});return Response.json({district:'Khammam',state:'Telangana'});};
 const a=new AbortController(),b=new AbortController(),pt=[80.123,17.456];
 const pa=ui.load('place',pt,{signal:a.signal}),pb=ui.load('place',pt,{signal:b.signal});
 await new Promise(r=>setTimeout(r,5));assert.equal(calls,1,'second caller joins the in-flight request');
 a.abort();await assert.rejects(pa);assert.equal(upstream.aborted,false,'one caller leaving does not cancel the other');
 release();assert.equal((await pb).district,'Khammam');
 const c=new AbortController(),pt2=[80.2121,17.2121];calls=0;
 const pc=ui.load('place',pt2,{signal:c.signal});await new Promise(r=>setTimeout(r,5));c.abort();await assert.rejects(pc);assert.equal(upstream.aborted,true,'last caller leaving cancels upstream');assert.equal(ui.inflightCount(),0);
 let n=0;globalThis.fetch=async url=>{if(!String(url).includes('/api/place?'))throw new Error('Fixture offline');n++;return n===1?new Response('{"error":"busy"}',{status:503}):Response.json({district:'Retry',state:'Telangana'});};
 assert.equal((await ui.load('place',[80.6767,17.6767])).district,'Retry');assert.equal(n,2,'one bounded retry');
 n=0;globalThis.fetch=async url=>{n++;return new Response('{"error":"bad"}',{status:400});};
 await assert.rejects(ui.load('place',[80.4141,17.4141]));assert.equal(n,1,'client errors are not retried');
 n=0;globalThis.fetch=async()=>{n++;return Response.json({district:'Forced',state:'Telangana'});};
 await Promise.all([ui.load('place',[80.6767,17.6767],{force:true}),ui.load('place',[80.6767,17.6767],{force:true})]);assert.equal(n,2,'forced refreshes never join older requests');
});
