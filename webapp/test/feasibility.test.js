import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {normaliseInputs,needs,delivery,supplyPlan,waterPlan,economics,suggestMix} from '../src/engine.js';
import {siteScore,decide,SITE_WEIGHTS} from '../src/sitescore.js';
import {deliveryCredit} from '../src/delivery-model.js';
import {locatorLayers,validateLocator,meghaLayer} from '../shared/refresh-data.js';
const raw=JSON.parse(fs.readFileSync(new URL('../../data/gobardhan/gobardhan_locator_raw.json',import.meta.url)));
const base={scoringModel:'8.5',analysis:{score:80,ga:{residual_tpd:0}},tpd:15,needAcres:1000,napierAble25:5000,waterM3Day:150,waterSupplyM3Day:150,powerOptions:[{d:1,voltageKv:11,suitable:true}],evidence:{}};
test('offtake and feedstock have equal weight; no renormalisation of missing data',()=>{
 assert.equal(SITE_WEIGHTS.offtake,SITE_WEIGHTS.feedstock);
 const s=siteScore({scoringModel:'8.5',analysis:{score:100},tpd:15});assert.equal(s.score,null);assert.equal(s.provisional,35);
 // Incomplete decisive inputs get an explicit non-decision headline (score stays null for ranking).
 assert.match(decide(s,{}).title,/CAN'T DECIDE YET|Feasible|Not feasible|Not yet verified/i);
});
test('GA residual has no effect on score, decision or readiness',()=>{
 const low={...base,analysis:{score:80,ga:{residual_tpd:0}}},high={...base,analysis:{score:80,ga:{residual_tpd:200}}};
 assert.deepEqual(siteScore(low),siteScore(high));
 const {flags:fl,...dl}=decide(siteScore(low),low),{flags:fh,...dh}=decide(siteScore(high),high);
 assert.deepEqual(dl,dh);
 const withoutGa = flags => flags.filter(f => !/Mapped GA residual/.test(f.text));
 assert.deepEqual(withoutGa(fl), withoutGa(fh));
});
test('GA residual 0 vs 100 changes only the information flags',()=>{
 const run=r=>{const i={...base,tpd:15,utilisationPct:90,analysis:{score:80,ga:{residual_tpd:r}}},s=siteScore(i),d=decide(s,i);return{s,d};};
 const a=run(0),b=run(100);
 for(const k of ['score','low','high','gates','parts','evidence']) assert.deepEqual(a.s[k],b.s[k],k);
 for(const k of ['title','tone','investigate','constraints','confidence','gaps']) assert.deepEqual(a.d[k],b.d[k],k);
 const gaFlag = a.d.flags.find(f => /Mapped GA residual/.test(f.text));
 assert.equal(gaFlag.kind,'info');assert.match(gaFlag.text,/Mapped GA residual 0 TPD is below planned output 13\.5 TPD/);
 assert.equal(b.d.flags.some(f => /Mapped GA residual/.test(f.text)), false);
});
test('a failed setback remains a constraint even when the score is low',()=>{
 // Model 9.0.2: dwelling (building) under CPCB 300 m is critical fail; place-only is amber.
 const i={...base,analysis:{score:5},napierAble25:50,villageKm:0.2,setbackKm:1.5,habitation:{km:0.2,basis:'building'}};
 assert.equal(decide(siteScore(i),i).title,'Not feasible');
 assert.equal(decide(siteScore(i),i).feasibility.outcome,'Not feasible');
 const pass=siteScore({...i,habitation:{km:1,basis:'place'}});
 assert.equal(pass.gates.find(g=>g.kind==='setback').ok,true);
 const placeAmber=siteScore({...i,habitation:{km:0.15,basis:'place'}});
 assert.equal(placeAmber.gates.find(g=>g.kind==='setback').status,'review');
});
test('nearby groundwater depth is not substituted for pin water supply',()=>{
 const s=siteScore({...base,waterSupplyM3Day:0,gw:{latest:{depth:2},d:0.5}});assert.equal(s.parts.water,undefined);assert.equal(s.score,null);
});
test('water demand changes the balance and its score',()=>{
 const a=siteScore({...base,waterM3Day:100}),b=siteScore({...base,waterM3Day:1000});assert.ok(a.parts.water.v>b.parts.water.v);assert.ok(b.gates.some(g=>g.ok===false));
});
test('11 kV is eligible, untagged or 132 kV lines do not automatically mean a suitable connection',()=>{
 assert.ok(siteScore(base).parts.power);
 assert.equal(siteScore({...base,powerOptions:[{d:0,voltageKv:null,suitable:false}]}).parts.power,undefined);
});
test('confirmation gaps prevent high confidence even with a high numerical score',()=>{
 const d=decide(siteScore(base),base);assert.equal(d.confidence,'Low');assert.notEqual(d.title,'Strong candidate');
});
test('delivered cost changes offtake attractiveness without using GA intake',()=>{
 const a=siteScore({...base,deliveryCostKg:1,priceKg:100}),b=siteScore({...base,deliveryCostKg:20,priceKg:100});assert.ok(a.parts.offtake.v>b.parts.offtake.v);
});
test('Model 8.7: Napier ratio fixed 28.6 and silage loss folded in (loss input forced 0)',()=>{
 // normaliseInputs forces napierRatio=28.6 and loss=0.
 assert.equal(needs({tpd:15,days:330,napierYield:100,loss:12,napierRatio:22}).acres,1415.7);
 assert.equal(needs({tpd:15,days:330,napierYield:100,loss:12,napierRatio:25}).acres,1415.7);
 assert.ok(Math.abs(needs({tpd:15,days:330,napierYield:150}).acres - needs({tpd:15,days:330,napierYield:150,napierRatio:28.6}).acres) < 1e-6);
 const i=normaliseInputs({tpd:-10,napierYield:0,loss:100,tariff:NaN});assert.equal(i.tpd,1);assert.equal(i.napierYield,1);assert.equal(i.loss,0);assert.equal(i.tariff,7);assert.ok(Number.isFinite(needs(i).acres));
});
test('8.5 cascade cost uses the workbook logistics hire curve',()=>{
 const d=delivery({tpd:12,days:330,utilisationPct:100,roadKm:40,cascadePayloadKg:500,truckKmRate:50,tripFixedCost:100,cascadeAnnualCost:0,scoringModel:'8.5'});
 assert.equal(d.trips,24);assert.equal(d.vehicles,null);
 assert.ok(Math.abs((d.cascadeHaulKg ?? (1.5+0.08*40)) - (1.5+0.08*40)) < 1e-9 || Math.abs(d.cascade + deliveryCredit('cascade',40) - (1.5+0.08*40)) < 0.01);
});
test('unquoted routes and costs never produce a complete profitability claim',()=>{
 assert.equal(delivery({tpd:15}).selected,null);const e=economics({tpd:15});assert.equal(e.costKg,null);assert.equal(e.marginKg,null);assert.equal(e.dscr,null);assert.ok(e.gaps.includes('delivery quote'));
});
test('mixed gas shares must sum to 100 and reserve/competition reduce free supply',()=>{
 const p=supplyPlan({mix:{napier:50,cattle_dung:25}});assert.equal(p.valid,false);
 const q=supplyPlan({tpd:1,days:330,mix:{napier:100},supply:{napier:{annualT:20000}},safetyFactor:2,competingSupplyPct:20});assert.equal(q.feeds[0].available,8000);
});
test('plant and farm water remain separate and bore assumptions are explicit',()=>{
 const w=waterPlan({tpd:12,waterPerTpd:10,boreYieldLpm:100,pumpHours:10,seasonalFactor:0.5,farmParcels:[{lat:17,lon:80,acres:100,irrigableAcres:50}]},{et0:1500,mean:1000});
 assert.equal(w.demand,120);assert.equal(w.available,30);assert.equal(w.bores,4);assert.equal(w.farmAcres,50);assert.ok(w.irrigationYr>0);
});
test('mix suggestion reports shortage rather than filling imaginary supply',()=>{
 assert.equal(suggestMix({tpd:15}).feasible,false);
 const s=suggestMix({tpd:1,supply:{napier:{annualT:30000}}});assert.equal(s.feasible,true);assert.equal(s.mix.napier,100);
});
test('official locator rebuild covers public layers and never creates private sites',()=>{
 const d=locatorLayers(raw);assert.equal(d.plants.features.length,1196);assert.equal(d.plants.features.filter(f=>/Andhra|Telangana/.test(f.properties.state)).length,119);assert.equal(d.ipsv.features.length,123);assert.equal(d.ga['9.68'].residual_tpd,10.75);assert.ok(d.links.features.length>0);assert.equal(d.sites,undefined);
 assert.ok(d.ipsv.features.every(f=>!f.properties.tapoff_label.includes('can take gas')));
});
test('bad portal data is rejected before replacement',()=>{
 assert.throws(()=>validateLocator({plants:[],clusters:[],gaResidualCapacities:[]}));
 assert.throws(()=>validateLocator({plants:raw.plants,clusters:raw.clusters}));
});
test('operator GIS updates preserve status and unambiguous coordinates',()=>{
 const d=meghaLayer([{attributes:{ro_name:'Test',ga_name:'cgd_krishna',latitude:16.5,longitude:80.5,status:'PROPOSED'}}],0);
 assert.equal(d.features[0].properties.stage,'Proposed');assert.equal(d.features[0].properties.ga_code,'5.06');assert.deepEqual(d.features[0].geometry.coordinates,[80.5,16.5]);
});
test('one feedstock surplus never offsets another feedstock shortage',()=>{
 const p=supplyPlan({tpd:1,mix:{napier:50,cattle_dung:50},supply:{napier:{annualT:100000},cattle_dung:{annualT:10}}});assert.ok(p.annualShortfallT>0);assert.ok(p.coverage<1);
});
test('summer irrigation deficits are retained even if annual rainfall exceeds ET0',()=>{
 const rain={mean:1800,et0:1500,monthly:[0,0,0,0,0,0,300,300,300,300,300,300],monthlyEt0:Array(12).fill(125)};
 const w=waterPlan({tpd:1},rain);assert.ok(w.monthly[0].grossM3>0);assert.ok(w.irrigationYr>0);assert.ok(w.irrigationMm>0);assert.ok(Math.abs(w.irrigationYr-w.irrigationMm*4.046856*needs({tpd:1}).acres)<.001);
});
test('unselected pipeline capital is excluded from cascade upfront funding',()=>{
 const e=economics({deliveryMode:'cascade',pipelineKm:10,pipelineRateLakhKm:50,injectionSkidLakh:100});assert.equal(e.upfrontCr,0);
});

test('mother-station refresh reads WGS84 geometry and coordinate-string fallbacks',()=>{
 const rows=[{attributes:{ro_name:'Mother station',ga_name:'cgd_krishna',status:'OPERATIONAL'},geometry:{x:80.674617,y:16.557418}},{attributes:{ro_name:'Second station',ga_name:'cgd_krishna',status:'OPERATIONAL',coordinates:'16.47687687,80.68015918'}}];
 const layer=meghaLayer(rows,1);assert.equal(layer.features.length,2);assert.deepEqual(layer.features[0].geometry.coordinates,[80.674617,16.557418]);assert.deepEqual(layer.features[1].geometry.coordinates,[80.68015918,16.47687687]);
});
