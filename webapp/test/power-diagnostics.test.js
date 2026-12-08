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
 // Legacy peak/PF kVA path (7.3l). Model 8.4 uses contracted demand = 130 kVA × TPD.
 const n=needs({tpd:15,kwhPerKg:.9,tariff:7,days:330,demandChargeKvaMonth:450,scoringModel:'7.3l',powerFactor:0.9,loadFactor:0.7});
 assert.equal(n.kwhDay,13500);assert.equal(n.averageKw,562.5);
 assert.ok(Math.abs(n.kva-892.857142857)<.00001);assert.equal(n.powerCostCr,3.1185);
 assert.ok(Math.abs(n.powerDemandCostCr-.48214285714285715)<1e-10);
 const b=needs({tpd:15,kwhPerKg:.9,tariff:7,days:300,demandChargeKvaMonth:450,scoringModel:'7.3l',powerFactor:0.9,loadFactor:0.7});
 assert.ok(b.powerCostCr<n.powerCostCr);assert.equal(b.powerDemandCostCr,n.powerDemandCostCr);
 const m84=needs({tpd:15,scoringModel:'8.4'});
 assert.equal(m84.kva,15*130);
});
