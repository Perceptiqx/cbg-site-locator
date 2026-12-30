import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {POST,parseJSON,validateResult} from '../api/research.js';
import {GET as config} from '../api/config.js';
import {refreshSources,POST as refresh} from '../api/refresh.js';
import {GET as osm, _test as osmTest} from '../api/osm.js';
const request=(body,headers={})=>new Request('https://atlas.test/api/research',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
test('research configuration exposes booleans only; missing keys fail clearly',async()=>{
 const saved={...process.env};delete process.env.OPENAI_API_KEY;delete process.env.ANTHROPIC_API_KEY;
 try{const r=await POST(request({lat:17,lon:80}));assert.equal(r.status,503);const c=await(await config()).json();assert.equal(c.research.openai,false);assert.equal(JSON.stringify(c).includes('sk-'),false);}finally{process.env=saved;}
});
test('OpenAI research validates passcodes, uses server key, citations and bounded tools',async()=>{
 const env={...process.env},fetch=globalThis.fetch;process.env.OPENAI_API_KEY='test-secret';process.env.RESEARCH_PASSCODE='test-pass';
 try{
  assert.equal((await POST(request({lat:17,lon:80}))).status,401);
  assert.equal((await POST(request({lat:100,lon:80},{'x-research-passcode':'test-pass'}))).status,400);
  let sent;
  globalThis.fetch=async(url,options)=>{sent=JSON.parse(options.body);assert.equal(options.headers.authorization,'Bearer test-secret');return Response.json({status:'completed',model:'test',usage:{input_tokens:1},output:[{type:'message',content:[{type:'output_text',text:'```json\n{"summary":"Evidence only","power":[]}\n```',annotations:[{type:'url_citation',url:'https://cgwb.gov.in/',title:'CGWB'}]}]}]});};
  const r=await POST(request({lat:17,lon:80,tpd:12,provider:'openai'},{'x-research-passcode':'test-pass'})),j=await r.json();
  assert.equal(r.status,200);assert.equal(j.provider,'openai');assert.equal(j.verified,false);assert.equal(sent.model,'gpt-5.4-mini');assert.equal(sent.store,false);assert.equal(sent.max_tool_calls,6);assert.equal(j.sources[0].url,'https://cgwb.gov.in/');assert.equal(JSON.stringify(j).includes('test-secret'),false);
 }finally{process.env=env;globalThis.fetch=fetch;}
});
test('malformed research output does not count as validated evidence',()=>{
 assert.equal(parseJSON('not JSON'),null);assert.equal(validateResult({power:'bad'}),null);assert.equal(validateResult({summary:'ok',power:{}}),null);
});
test('refresh rejects cross-origin calls',async()=>{
 const r=await refresh(new Request('https://atlas.test/api/refresh',{method:'POST',headers:{origin:'https://other.test'}}));assert.equal(r.status,403);
});
test('refresh reports upstream failure instead of inventing refreshed layers',async()=>{
 const fetch=globalThis.fetch;globalThis.fetch=async()=>{throw new Error('Source offline');};
 try{const r=await refreshSources();assert.equal(Object.keys(r.layers).length,0);assert.ok(r.sources.filter(s=>s.id==='gobardhan')[0].status==='failed');assert.ok(r.sources.some(s=>s.status==='manual-review'));}finally{globalThis.fetch=fetch;}
});
test('OSM returns 11 kV geometry; untagged line becomes labelled estimate (DISCOM check)',async()=>{
 const fetch=globalThis.fetch;
 osmTest.reset(); osmTest.setForceOverpass(true);
 globalThis.fetch=async()=>Response.json({elements:[{type:'way',id:1,tags:{power:'minor_line'},geometry:[{lat:17,lon:80},{lat:17.01,lon:80}]},{type:'way',id:2,tags:{power:'line',voltage:'11000'},geometry:[{lat:17,lon:80.001},{lat:17.01,lon:80.001}]}]});
 try{const r=await osm(new Request('https://atlas.test/api/osm?lat=17&lon=80&parts=power&overpass=1&refresh=1'));const j=await r.json();assert.equal(j.parts.power.ok,true);
  const unk=j.powerLines.find(l=>l.id==='way/1'),tagged=j.powerLines.find(l=>l.id==='way/2');
  assert.equal(tagged.voltage_kv,11);assert.equal(tagged.voltage_inferred,false);
  // Model 8.6: infer from nearest tagged neighbour; never silent.
  assert.equal(unk.voltage_kv,11);assert.equal(unk.voltage_inferred,true);assert.equal(unk.discomCheck,true);assert.equal(unk.voltage_step,'estimate');
  assert.equal(j.gati_shakti.enabled,false);assert.deepEqual(j.gati_shakti.layers,[]);
  assert.ok(j.powerLines[0].geometry.length>1);
 }finally{globalThis.fetch=fetch;osmTest.reset();}
});
test('successful public refresh returns validated portal records and operator groups',async()=>{
 const fetch=globalThis.fetch,raw=JSON.parse(fs.readFileSync(new URL('../../data/gobardhan/gobardhan_locator_raw.json',import.meta.url)));
 const kvks=JSON.parse(fs.readFileSync(new URL('../../data/gobardhan/gobardhan_kvks_raw.json',import.meta.url)));
 globalThis.fetch=async url=>{
  const u=String(url);
  if(u.includes('/public/locator'))return Response.json(raw);
  if(u.includes('/public/kvks'))return Response.json(kvks);
  return Response.json({features:[{attributes:{ro_name:'Station',ga_name:'cgd_krishna',latitude:16.5,longitude:80.5,status:'OPERATIONAL'}}]});
 };
 try{
  const r=await refreshSources();
  assert.equal(r.layers.plants.features.length,1196);
  assert.equal(r.layers.plants.features.filter(f=>/Andhra|Telangana/.test(f.properties.state)).length,119);
  assert.equal(r.ga['9.68'].residual_tpd,10.75);
  assert.equal(r.layers.kvks.features.length,524);
  assert.ok(r.layers.kvks.features.some(f=>/Telangana|Andhra/.test(f.properties.state)));
  assert.equal(r.operatorUpdates.length,5);
  assert.equal(r.sources.filter(s=>s.status==='updated').length,7);
  assert.ok(r.sources.some(s=>s.id==='gobardhan-kvks'&&s.status==='updated'));
 }finally{globalThis.fetch=fetch;}
});
