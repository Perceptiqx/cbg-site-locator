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
 ui.mountFeasibility(e,[80,17],{analysis:{score:80}});assert.match(e.innerHTML,/Automatic estimate/);assert.match(e.innerHTML,/4\/4 parts/);assert.doesNotMatch(e.innerHTML,/Assessment incomplete/);assert.match(e.innerHTML,/Unsaved pin/);assert.equal(ui.siteScenario([81,18]).tpd,15);e._dispose();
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
