import test from 'node:test';
import assert from 'node:assert/strict';
import {needs} from '../src/engine.js';
import {osmDiagnostics} from '../src/live/osm-diagnostics.js';
test('industry timeout never reports a successful power query as failed',()=>{
 const osm={parts:{power:{ok:true,stationRadiusKm:30,lineRadiusKm:12},industry:{ok:false,error:'Industry timeout'}}};
 assert.equal(osmDiagnostics(osm,'power').issue,false);
 assert.equal(osmDiagnostics(osm,'industry').state,'unavailable');
 assert.equal(osmDiagnostics(osm,'industry').detail,'Industry timeout');
});
test('stale power and reduced coverage remain explicit',()=>{
 assert.equal(osmDiagnostics({parts:{power:{ok:false,stale:true,error:'timeout'}}},'power').state,'stale');
 const d=osmDiagnostics({parts:{power:{ok:true,limited:true,stationRadiusKm:15,lineRadiusKm:6}}},'power');
 assert.equal(d.state,'limited');assert.equal(d.lineRadiusKm,6);
});
test('electricity energy, preliminary kVA and demand charges have distinct units and costs',()=>{
 // Model 8.7: kWh/day at utilisation; contracted kVA = 130×TPD (1950 at 15 TPD → 33 kV).
 const n=needs({tpd:15,utilisationPct:100,kwhPerKg:.9,tariff:7,days:330,demandChargeKvaMonth:450,scoringModel:'8.5',powerFactor:0.9,loadFactor:0.7});
 assert.equal(n.kwhDay,13500);assert.equal(n.averageKw,562.5);
 assert.equal(n.kva,1950);assert.equal(n.supplyKv,33);assert.equal(n.powerCostCr,3.1185);
 assert.ok(Math.abs(n.powerDemandCostCr-(1950*450*12/1e7))<1e-10);
 const at90=needs({tpd:15,utilisationPct:90,kwhPerKg:.9,tariff:7,days:330,demandChargeKvaMonth:450,scoringModel:'8.5',powerFactor:0.9,loadFactor:0.7});
 assert.equal(at90.kwhDay,12150);assert.equal(at90.averageKw,506.25);
 const b=needs({tpd:15,utilisationPct:100,kwhPerKg:.9,tariff:7,days:300,demandChargeKvaMonth:450,scoringModel:'8.5',powerFactor:0.9,loadFactor:0.7});
 assert.ok(b.powerCostCr<n.powerCostCr);assert.equal(b.powerDemandCostCr,n.powerDemandCostCr);
});
