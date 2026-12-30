import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateSite,groundwaterEstimate,acceptedAIEstimates} from '../src/estimation.js';
import {siteScore,decide} from '../src/sitescore.js';
import {economics,needs} from '../src/engine.js';
import {authenticated,sessionCookie} from '../api/_lib/research-auth.js';
import {POST as unlock} from '../api/research-session.js';
const wells=Array.from({length:8},(_,i)=>({name:`Well ${i}`,d:i+1,lat:17+i*.01,lon:80+i*.01,latest:{depth:8+i,t:'2026-11-25'},age_days:4,well_depth_m:100+i*5}));
const fixtures={gw:{stations:wells,category:{category:'safe'}},place:{district:'Khammam',state:'Telangana'},land:{byRadius:{25:{40:100}}},osm:{lines:[{d:1,voltage_kv:11,name:'Mapped feeder'}]},rain:{mean:900,et0:1600,monthly:Array(12).fill(75),monthlyEt0:Array(12).fill(1600/12)}};
function scored(E){const I=E.inputs,N=needs(I);return siteScore({analysis:{score:80},needAcres:N.acres,napierAble25:E.potentialAcres,waterM3Day:N.waterM3Day,estimates:E,priceKg:N.priceKg});}
test('offline pin immediately has finite automatic water/power/cost estimates and full score',()=>{
 const E=estimateSite({},{}),S=scored(E),C=economics(E.inputs);
 assert.equal(S.have,S.of);assert.ok(Number.isFinite(S.score));assert.ok(S.range[0]<=S.score&&S.range[1]>=S.score);
 for(const k of ['waterSupplyM3Day','pinWaterLevelM','boreDepthM','boreYieldLpm','connectionKm','lineLakhKm','powerFixedLakh','plantCapexCr','cascadePayloadKg'])assert.ok(E.inputs[k]>0,k);
 assert.ok(C.costKg>0);assert.equal(C.estimated,true);assert.equal(C.complete,false);assert.equal(E.inputs.powerConfirmed,false);assert.equal(E.inputs.waterLevelKnown,false);assert.equal(E.inputs.evidence.water,undefined);
 assert.equal(decide(S,{estimates:E},{acres:100}).confidence,'Low');
});
test('spatial groundwater model rejects stale/QC wells and reports held-out errors',()=>{
 const g=groundwaterEstimate({stations:[...wells,{d:0,latest:{depth:500},age_days:999},{d:0,latest:{depth:600},age_days:0,qc:'spike'}]});
 assert.equal(g.n,8);assert.ok(g.depth>=8&&g.depth<=15);assert.equal(g.validation.n,8);assert.ok(Number.isFinite(g.validation.maeM));
 assert.ok(groundwaterEstimate({}).high-groundwaterEstimate({}).low>g.high-g.low);
});
test('groundwater stress lowers water suitability and predicted Napier yield',()=>{
 const a=estimateSite({},fixtures),b=estimateSite({},{...fixtures,gw:{stations:wells.map(w=>({...w,latest:{...w.latest,depth:55}})),category:{category:'over-exploited'}}});
 assert.ok(b.water.value<a.water.value);assert.ok(b.inputs.napierYield<a.inputs.napierYield);assert.ok(scored(b).score<scored(a).score);
});
test('bores sized to meet demand do not create a perfect water score',()=>{
 const E=estimateSite({tpd:20},fixtures);assert.ok(E.bores>1);assert.ok(E.water.value<1);assert.notEqual(scored(E).parts.water.v,1);
});
test('km² land raster areas are converted to acres, not hectares',()=>{
 const E=estimateSite({scoringModel:'8.5'},fixtures);
 const expected=100*.95*.85*.05*247.10538;
 assert.ok(Math.abs(E.potentialAcres-expected)<.01);
 assert.ok(Math.abs(E.potentialAcres-E.procurement.landAccounting.interestedAcres.base)<.01);
});
test('multi-voltage substations are eligible, unknown voltages are not fabricated',()=>{
 const sub={kind:'substation',d:.5,voltage_kv:132,voltages_kv:[132,33],name:'132/33 kV'};
 const E=estimateSite({},{...fixtures,place:{},osm:{substations:[sub]}});
 assert.equal(E.power.lead.name,'132/33 kV');assert.equal(E.inputs.connectionKm,.68);
 // 15 TPD → 1,950 kVA → TG rule prescribes 33 kV; a 132/33 asset is eligible.
 const TG=estimateSite({tpd:15},{...fixtures,place:{state:'Telangana'},osm:{substations:[sub]}});
 assert.equal(TG.inputs.contractedKva,1950);assert.equal(TG.inputs.supplyKv,33);
 assert.ok(TG.power.lead);assert.equal(TG.power.lead.voltageKv,33);
 const TG11=estimateSite({tpd:10},{...fixtures,place:{state:'Telangana'},osm:{substations:[{kind:'substation',d:.5,voltage_kv:33,name:'33 only'}]}});
 assert.equal(TG11.inputs.supplyKv,11);assert.equal(TG11.power.lead,null);assert.match(TG11.power.options.ruleExclusions[0].reason,/11 kV/);
 const U=estimateSite({},{osm:{lines:[{d:.01,voltage_kv:null}]}});assert.equal(U.power.lead,null);assert.equal(U.inputs.connectionKm,5);
});
test('farther power route and higher connection burden lower power score',()=>{
 // 15 TPD needs 33 kV; compare short vs long 33 kV routes.
 const a=estimateSite({tpd:15},{...fixtures,osm:{lines:[{d:1,voltage_kv:33}],substations:[{d:1,voltage_kv:33,kind:'substation'}]}});
 const b=estimateSite({tpd:15},{...fixtures,osm:{lines:[{d:10,voltage_kv:33}],substations:[{d:10,voltage_kv:33,kind:'substation'}]}});
 assert.ok(b.power.value<a.power.value);assert.ok(b.inputs.connectionKm>a.inputs.connectionKm);
});
test('automatic rerenders update dependent defaults and preserve explicit zero overrides',()=>{
 const E=estimateSite({},fixtures),raw={...E.inputs,tpd:20,waterPriceM3:0,manualOverrides:{waterPriceM3:true}};
 const R=estimateSite(raw,fixtures);assert.equal(R.inputs.waterPriceM3,0);assert.equal(R.inputs.waterStorageM3,400);assert.equal(R.records.waterPriceM3.manual,true);
 assert.equal(R.inputs.evidence.offtake,undefined);assert.equal(R.inputs.acceptedTpd,0);
});
test('existing quoted values are preserved during model migration',()=>{
 const E=estimateSite({boreDepthM:180,feedstockRates:{napier:{price:1400}},powerConfirmed:true},fixtures);
 assert.equal(E.inputs.boreDepthM,180);assert.equal(E.inputs.feedstockRates.napier.price,1400);assert.equal(E.records.boreDepthM.manual,true);
});
const aiFact={field:'tariff',value:8,low:7,high:10,unit:'INR/kWh',data_date:'2026-04-01',scope:'district',locality:'Khammam district',basis:'Official local tariff plus demand adjustment planning range.',source:'https://tgnpdcl.com/tariff'};
const hit=estimates=>({searched_at:new Date().toISOString(),result:{estimates},sources:[{url:aiFact.source}]});
test('AI accepts bounded current cited local primary-source estimates only',()=>{
 const facts=[aiFact,{...aiFact,field:'acceptedTpd'},{...aiFact,source:'https://fake.test'},{...aiFact,locality:'Guntur'},{...aiFact,value:999},{...aiFact,unit:'USD/kWh'},{...aiFact,data_date:'2030-01-01'}];
 assert.equal(acceptedAIEstimates(hit(facts),Date.now(),fixtures.place).length,1);
 const E=estimateSite({},fixtures,null,hit([aiFact]));assert.equal(E.inputs.tariff,8);assert.equal(E.inputs.acceptedTpd,0);
});
test('AI cannot overwrite a manual quote and old research expires',()=>{
 const E=estimateSite({tariff:6,manualOverrides:{tariff:true}},fixtures,{},hit([aiFact]));assert.equal(E.inputs.tariff,6);
 assert.deepEqual(acceptedAIEstimates({...hit([aiFact]),searched_at:'2020-01-01'}),[]);
});
test('research unlock uses expiring signed HttpOnly cookie and rejects tampering',async()=>{
 const old=process.env.RESEARCH_PASSCODE;process.env.RESEARCH_PASSCODE='test-pass-2';try{
 const r=await unlock(new Request('https://atlas.test/api/research-session',{method:'POST',headers:{origin:'https://atlas.test','content-type':'application/json'},body:JSON.stringify({passcode:'test-pass-2'})}));
 assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);
 const token=r.headers.get('set-cookie').split(';')[0];assert.equal(authenticated(new Request('https://atlas.test/api/research',{headers:{cookie:token}})),true);
 assert.equal(authenticated(new Request('https://atlas.test/api/research',{headers:{cookie:token+'bad'}})),false);
 const expired=sessionCookie(Date.now()-9*3600000).split(';')[0];assert.equal(authenticated(new Request('https://atlas.test/api/research',{headers:{cookie:expired}})),false);
 }finally{if(old==null)delete process.env.RESEARCH_PASSCODE;else process.env.RESEARCH_PASSCODE=old;}
});
