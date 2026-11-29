// Component/state smoke checks through the real Vite bundle; no external calls.
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'vite';
import fs from 'node:fs/promises';
let ui;
const data=new Map();
function setup(){
 data.clear();globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 globalThis.document={activeElement:null,addEventListener(){},removeEventListener(){},dispatchEvent(){},querySelector(){return null;}};
 ui.app.map={getSource(){return {setData(){}};},getLayer(){return false;}};ui.app.states=[];ui.app.ga={};ui.app.raw={};ui.app.cfg={};ui.app.facets={};ui.app.range={};
 for(const id of ['plants','ipsv','cng','mother','cgs','sites']){ui.app.raw[id]={type:'FeatureCollection',features:[]};ui.app.cfg[id]={render:'circle'};}
 globalThis.fetch=async()=>{throw new Error('Fixture offline');};
}
before(async()=>{await build({logLevel:'silent',build:{ssr:'test/harness.js',outDir:'test/.runtime',emptyOutDir:true},ssr:{noExternal:true}});ui=await import('./.runtime/harness.js');});
after(async()=>{await fs.rm(new URL('./.runtime',import.meta.url),{recursive:true,force:true});});
test('site panel renders automatic estimates and does not force a saved site',()=>{
 setup();const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector(){return null;}};
 ui.mountFeasibility(e,[80,17],{analysis:{score:80}});assert.match(e.innerHTML,/Automatic estimate/);assert.match(e.innerHTML,/4\/4 modelled parts/);assert.doesNotMatch(e.innerHTML,/Assessment incomplete/);assert.match(e.innerHTML,/Unsaved pin/);assert.equal(ui.siteScenario([81,18]).tpd,15);e._dispose();
});
test('a late place response cannot repaint a closed selection',async()=>{
 setup();let resolvePlace;
 globalThis.fetch=async url=>{if(String(url).includes('/api/place?'))return new Promise(resolve=>{resolvePlace=resolve;});throw new Error('Fixture offline');};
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
test('saving immediately after a numeric edit uses a matching new assessment',()=>{
 setup();const toast={classList:{add(){},remove(){}}};document.querySelector=s=>s==='#toast'?toast:null;
 data.set('cbg-atlas:userSites',JSON.stringify([{id:'quick',lat:17.1,lon:80.1,inputs:{tpd:15}}]));
 const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector(){return null;}};
 ui.mountFeasibility(e,[80.1,17.1],{siteId:'quick',analysis:{score:80}});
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

test('overview exposes model metrics and score clicks open their weighted evidence breakdown',()=>{
 setup();let scrolled;
 const proof={open:false,getBoundingClientRect:()=>({top:450})};
 const parts=['offtake','feedstock','water','power'].map(k=>({dataset:{scorePart:k},classList:{toggle(c,on){this.on=on;}}}));
 const root={scrollTop:0,getBoundingClientRect:()=>({top:200}),scrollTo:o=>scrolled=o,querySelector:()=>proof};
 document.getElementById=id=>id==='panel-body'?root:null;
 const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector:s=>s==='details[data-score-proof]'?proof:null,querySelectorAll:()=>parts};
 ui.mountFeasibility(e,[80.3,17.3],{analysis:{score:80}});
 try{assert.match(e.innerHTML,/Site economics and utility needs/);assert.match(e.innerHTML,/Funding budget/);assert.match(e.innerHTML,/35% weight/);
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
 globalThis.fetch=async url=>{
  if(String(url).includes('/api/osm?'))return Response.json({fetched:new Date().toISOString(),parts:{power:{ok:true,stationRadiusKm:30,lineRadiusKm:12},industry:{ok:false,error:'Industry-only timeout'}},substations:[{kind:'substation',name:'33 kV fixture',voltage_kv:33,at:[80.8,17.8],d:1}],powerLines:[],industries:[],places:[],water:[]});
  throw Error('Fixture offline');
 };
 const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector(){return null;}};
 ui.mountFeasibility(e,[80.81,17.81],{analysis:{score:80}});
 try{
  for(let i=0;i<50&&!e.innerHTML.includes('Industry-only timeout');i++)await new Promise(r=>setTimeout(r,20));
  const power=e.innerHTML.split('data-sec="power"')[1].split('data-sec="sources"')[0];
  assert.match(power,/Preliminary connection sizing/);assert.match(power,/indicative demand charges/);
  assert.match(power,/33 kV fixture/);assert.doesNotMatch(power,/Industry-only timeout|Power map lookup unavailable/);
  assert.match(e.innerHTML,/Industry source diagnostics/);
 }finally{e._dispose();}
});

test('government industry leads appear with source precision and cannot auto-confirm supply',async()=>{
 setup();
 const record={id:'gov:fixture',name:'Fixture Dairy',activity:'Milk processing',address:'',district:'Khammam',state:'Telangana',point:[80.3,17.3],locationPrecision:'industrial plot boundary point',status:'Allotted',statusKind:'allotted',sourceId:'apiic',sourceUrl:'https://gisviewer.apiic.in/',sourceDate:null,checkedAt:'2026-11-29',profile:{category:'dairy',label:'Dairy processing',role:'feedstock',residues:'Whey / effluent; no dung',caution:'Verify surplus'},capacityTpd:null,procurableTpd:null,supplyConfirmed:false,evidence:[{sourceId:'apiic',id:'fixture',url:'https://gisviewer.apiic.in/'}]};
 globalThis.fetch=async url=>{const u=String(url);if(u.includes('/api/place?'))return Response.json({district:'Khammam',state:'Telangana'});if(u.includes('/api/industries?')&&!u.includes('kind=utilities'))return Response.json({records:[record],sources:[{id:'apiic',status:'updated',records:1}],summary:{mapped:1}});if(u.includes('/api/industry-utilities?')||u.includes('kind=utilities'))return Response.json({substations:[],lines:[],gas:[],water:[],sources:[]});throw Error('Fixture offline');};
 const e={isConnected:true,innerHTML:'',addEventListener(){},querySelector(){return null;}};ui.mountFeasibility(e,[80.3,17.3],{analysis:{score:80}});
 try{for(let i=0;i<60&&!e.innerHTML.includes('Fixture Dairy');i++)await new Promise(r=>setTimeout(r,20));assert.match(e.innerHTML,/Fixture Dairy/);assert.match(e.innerHTML,/industrial plot boundary point/);assert.match(e.innerHTML,/Procurable surplus: unquantified/);assert.match(e.innerHTML,/data-industry-category/);assert.equal(e._scenario.inputs.evidence.feedstock,undefined);}finally{e._dispose();}
});
