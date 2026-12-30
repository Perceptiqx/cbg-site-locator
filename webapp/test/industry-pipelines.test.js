import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeIndustry,dedupeIndustries,selectIndustries,industrySummary,profile} from '../shared/industry-model.js';
import {importIndustries,parseCSV} from '../shared/industry-import.js';
import {arcgisPlots,wfs,parseTables,udyam,configuredFeed} from '../api/_lib/industry-connectors.js';
import {fetchIndustries,snapshotRecords} from '../api/industries.js';
import {utilityFeatures,voltages} from '../api/_lib/industry-utilities.js';
import {mergeUtilities} from '../src/live/industries.js';
import {estimateSite} from '../src/estimation.js';
const src={id:'apiic',url:'https://gisviewer.apiic.in/',state:'Andhra Pradesh'};
const record=(raw)=>normalizeIndustry(raw,src);
test('industry normalisation excludes contact/identity fields and never invents a survey date',()=>{
 const r=record({name:'Example Dairy',activity:'Milk processing',geometry:{type:'Point',coordinates:[80,17]},owner:'Owner',ownphone:'12345',ownemail:'x@y.test',aadhaar:'secret',gender:'male'});
 assert.deepEqual(r.point,[80,17]);assert.equal(r.sourceDate,null);assert.equal(r.profile.category,'dairy');assert.equal(r.procurableTpd,null);
 assert.doesNotMatch(JSON.stringify(r),/12345|x@y.test|secret|gender|ownphone/);
});
test('address-only enterprises stay unlocated and plot area does not become feedstock',()=>{
 const r=record({name:'Rice mill',address:'District office',AREA_ACRES:1000,capacity_tpd:100});
 assert.equal(r.point,null);assert.equal(r.procurableTpd,null);assert.equal(r.supplyConfirmed,false);assert.equal(industrySummary([r]).confirmedSupplyTpd,0);
});
test('explicit feed processing does not become poultry litter and industrial consumers get a buyer role',()=>{
 assert.equal(profile('Poultry feed mill','ABC').category,'feed');
 assert.equal(profile('Glass processing','ABC').role,'buyer');
 assert.match(profile('Dairy processing').residues,/no dung/);
});
test('same factory evidence merges without merging distant branches',()=>{
 const a=record({id:'1',name:'ABC Mill',geometry:{type:'Point',coordinates:[80,17]}}),b=record({id:'2',name:'ABC Mill',geometry:{type:'Point',coordinates:[80.001,17]}}),c=record({id:'3',name:'ABC Mill',geometry:{type:'Point',coordinates:[81,17]}});
 const d=dedupeIndustries([a,a,b,c]);assert.equal(d.length,2);assert.equal(d[0].evidence.length,2);assert.equal(selectIndustries(d,[80,17],20).length,1);
});
test('inactive/proposed and unconfirmed quantities do not inflate supply summaries',()=>{
 const closed=record({name:'Closed sugar mill',status:'Closed',capacity_tpd:100,procurable_tpd:30,supply_confirmed:true,geometry:{type:'Point',coordinates:[80,17]}});
 const unconfirmed=record({name:'Dairy',status:'Operating',procurable_tpd:50,geometry:{type:'Point',coordinates:[80,17]}});
 assert.equal(industrySummary([closed,unconfirmed]).confirmedSupplyTpd,0);
});
test('authorised CSV/JSON import validates provenance and preserves multiline addresses',()=>{
 const csv='EnterpriseName,CommunicationAddress,Activities\n"ABC, Foods","Road one\nRoad two","Food processing"\n';
 assert.equal(parseCSV(csv)[0].CommunicationAddress,'Road one\nRoad two');
 const d=importIndustries(csv,{sourceId:'fssai',sourceUrl:'https://foscos.fssai.gov.in/',sourceDate:'2026-11-01'});
 assert.equal(d.records[0].name,'ABC, Foods');assert.equal(d.records[0].point,null);
 assert.throws(()=>importIndustries(csv,{sourceId:'fssai',sourceUrl:'javascript:alert(1)',sourceDate:'2026-11-01'}),/requires/);
 assert.throws(()=>parseCSV('"unterminated'),/quote/);
});
test('persistent snapshots round-trip stable IDs, coordinates and observation dates',()=>{
 const r=record({id:'44',name:'ABC',lon:80,lat:17,sourceDate:'2025-01-02'});
 const rows=snapshotRecords({records:[r]});assert.equal(rows[0].id,r.id);assert.deepEqual(rows[0].point,r.point);assert.equal(rows[0].sourceDate,'2025-01-02');
});
test('ArcGIS uses explicit ID batches and never requests owner contact fields',async()=>{
 const fetch=globalThis.fetch,queries=[];
 globalThis.fetch=async url=>{const u=new URL(url);queries.push(u);return Response.json(u.searchParams.has('returnIdsOnly')?{objectIds:Array.from({length:205},(_,i)=>i+1)}:{features:u.searchParams.get('objectIds').split(',').map(id=>({attributes:{OBJECTID_1:+id,entreprene:'Factory '+id},geometry:{rings:[[[80,17],[80.01,17],[80,17]]]}}))});};
 try{const d=await arcgisPlots([80,17],25);assert.equal(d.records.length,205);assert.equal(queries.length,3);assert.ok(queries[1].searchParams.has('objectIds'));assert.doesNotMatch(queries[1].searchParams.get('outFields'),/ownphone|ownemail|owner/);}finally{globalThis.fetch=fetch;}
});
test('WFS pagination uses stable ordering and rejects repeated pages',async()=>{
 const { setApiicTestFetch } = await import('../api/_lib/apiic-fetch.js');
 const queries=[];
 setApiicTestFetch(async url=>{queries.push(new URL(url));return Response.json({type:'FeatureCollection',features:[{id:'same',properties:{},geometry:{type:'Point',coordinates:[80,17]}}]});});
 try{await assert.rejects(()=>wfs('plots',[80,17],25,{limit:1,pages:2}),/repeated/);assert.equal(queries[0].searchParams.get('sortBy'),'OGR_FID A');assert.equal(queries[0].searchParams.has('startIndex'),false);assert.equal(queries[1].searchParams.get('startIndex'),'1');}finally{setApiicTestFetch(null);}
});
test('OCMMS parser accepts actual public industry tables and rejects a login page',()=>{
 const rows=parseTables('<table><tr><th>Industry Name</th><th>Industry Address</th><th>Industry Type</th></tr><tr><td>A &amp; B</td><td>Road<br>Village</td><td>Rice mill</td></tr></table>');
 assert.equal(rows[0]['Industry Name'],'A & B');assert.equal(rows[0]['Industry Address'],'Road Village');assert.equal(parseTables('<form>Login / CAPTCHA</form>').length,0);
});
test('Udyam needs its own key; configured requests validate district and never expose the key',async()=>{
 const prior=process.env.DATA_GOV_API_KEY,fetch=globalThis.fetch;delete process.env.DATA_GOV_API_KEY;
 try{assert.equal((await udyam('Telangana','Khammam')).status,'needs-key');
 process.env.DATA_GOV_API_KEY='fixture-key';globalThis.fetch=async url=>{const q=new URL(url).searchParams;assert.equal(q.get('filters[District]'),'KHAMMAM');return Response.json({records:[{EnterpriseName:'Correct',State:'TELANGANA',District:'KHAMMAM'},{EnterpriseName:'Wrong',State:'DELHI',District:'DELHI'}],total:2});};
 const d=await udyam('Telangana','Khammam');assert.equal(d.records.length,1);assert.doesNotMatch(JSON.stringify(d),/fixture-key/);
 }finally{if(prior===undefined)delete process.env.DATA_GOV_API_KEY;else process.env.DATA_GOV_API_KEY=prior;globalThis.fetch=fetch;}
});
test('FSSAI feed requires authorised access and cannot use a local endpoint',async()=>{
 const prior=process.env.FSSAI_INDUSTRY_FEED_URL;delete process.env.FSSAI_INDUSTRY_FEED_URL;
 try{assert.equal((await configuredFeed('fssai')).status,'needs-access');process.env.FSSAI_INDUSTRY_FEED_URL='https://localhost/feed';await assert.rejects(()=>configuredFeed('fssai'),/public/);}finally{if(prior===undefined)delete process.env.FSSAI_INDUSTRY_FEED_URL;else process.env.FSSAI_INDUSTRY_FEED_URL=prior;}
});
test('government line distances use geometry; multi-voltage substations can improve access without confirming it',()=>{
 assert.deepEqual(voltages('33/11 kV'),[33,11]);
 const rows=utilityFeatures([{id:'1',geometry:{type:'LineString',coordinates:[[80,16.9],[80,17.1]]},properties:{KV_TYPE:'11000',LINE_NAME:'Feeder'}}],'PWR_SPDCL_LINE',[80,17],10);
 assert.ok(rows[0].d<.001);assert.equal(rows[0].voltage_kv,11);
 const osm=mergeUtilities(null,{substations:[{id:'gov1',kind:'substation',name:'33/11 kV GIS',sourceUrl:'https://gisviewer.apiic.in/',d:.2,voltage_kv:33,voltages_kv:[33,11],at:[80,17]}],lines:[]});
 const e=estimateSite({},{osm});assert.ok(e.power.lead);assert.equal(e.inputs.powerConfirmed,false);assert.equal(e.records.connectionKm.source,'https://gisviewer.apiic.in/');
 const unknown=estimateSite({},{osm:mergeUtilities(null,{substations:[{id:'x',kind:'substation',d:.1,voltage_kv:null,voltages_kv:[]}],lines:[]})});assert.equal(unknown.power.lead,null);
});
test('failed source refresh preserves last-good records and marks them stale',async()=>{
 const fetch=globalThis.fetch;globalThis.fetch=async url=>new URL(url).searchParams.has('returnIdsOnly')?Response.json({objectIds:[9]}):Response.json({features:[{attributes:{OBJECTID_1:9,entreprene:'Fixture factory',line_of_ac:'Rice mill'},geometry:{rings:[[[81,18],[81.01,18],[81,18]]]}}]});
 const ctx={pt:[81,18],radius:10,state:'Telangana',district:'Test district'};
 try{const a=await fetchIndustries(ctx,{parts:['tgrac'],refresh:true});assert.ok(a.records.some(r=>r.name==='Fixture factory'));
 globalThis.fetch=async()=>{throw Error('offline');};const b=await fetchIndustries(ctx,{parts:['tgrac'],refresh:true});assert.equal(b.sources[0].status,'stale');assert.ok(b.records.some(r=>r.name==='Fixture factory'));
 }finally{globalThis.fetch=fetch;}
});

test('rated mill residue scenarios do not become procurable supply',async()=>{
 const {residueScenario}=await import('../shared/industry-model.js');
 const sugar=record({name:'Sugar Mill',activity:'Sugar mill',status:'Working',capacity:'3500 TCD',lon:80,lat:17});
 assert.ok(Math.abs(residueScenario(sugar).base-122.5)<1e-8);assert.equal(sugar.procurableTpd,null);assert.equal(industrySummary([sugar]).confirmedSupplyTpd,0);
 const palm=record({name:'Palm Mill',activity:'Oil palm mill',status:'Operating; +60 TPH proposed',capacity:'30 TPH FFB',lon:80,lat:17});
 assert.equal(palm.statusKind,'operating');assert.equal(residueScenario(palm).base,390);
 assert.equal(residueScenario(record({name:'Rice Mill',capacity_tpd:100})),null);
});

test('short WFS pages with a known remaining total continue at the actual received offset',async()=>{
 const { setApiicTestFetch } = await import('../api/_lib/apiic-fetch.js');
 const offsets=[];
 setApiicTestFetch(async url=>{const q=new URL(url).searchParams,o=Number(q.get('startIndex')||0);offsets.push(o);return Response.json({type:'FeatureCollection',numberMatched:3,features:[{id:String(o),properties:{},geometry:{type:'Point',coordinates:[80,17]}}]});});
 try{const d=await wfs('plots',[80,17],25,{limit:10,pages:3});assert.deepEqual(offsets,[0,1,2]);assert.equal(d.records.length,3);assert.equal(d.limited,false);}finally{setApiicTestFetch(null);}
});

test('Udyam short/sample pages cannot be mistaken for complete district coverage',async()=>{
 const prior=process.env.DATA_GOV_API_KEY,fetch=globalThis.fetch,offsets=[];process.env.DATA_GOV_API_KEY='fixture-key';
 globalThis.fetch=async url=>{const q=new URL(url).searchParams,o=Number(q.get('offset'));offsets.push(o);return Response.json({total:100,records:[{EnterpriseName:'Factory '+o,CommunicationAddress:'Address '+o,State:'TELANGANA',District:'KHAMMAM'}]});};
 try{const d=await udyam('Telangana','Khammam');assert.deepEqual(offsets,[0,1,2]);assert.equal(d.limited,true);assert.equal(d.records.length,3);}finally{globalThis.fetch=fetch;if(prior===undefined)delete process.env.DATA_GOV_API_KEY;else process.env.DATA_GOV_API_KEY=prior;}
});
