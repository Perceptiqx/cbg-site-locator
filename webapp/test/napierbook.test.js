import test from 'node:test';
import assert from 'node:assert/strict';
import {napierBook,napierBookFor,ownFarmAcreCost,haulPerTPerKm,defaultIrrigationAcreYr} from '../src/napier-book.js';
import {normaliseInputs} from '../src/engine.js';
import {estimateSite} from '../src/estimation.js';
import {bookRows,napierBookHTML} from '../src/procurement-ui.js';

const live={land:{byRadius:Object.fromEntries([10,15,20,25,50].map(r=>[r,{40:Math.PI*r*r*.6}]))},gw:{stations:Array.from({length:8},(_,i)=>({lat:17+i*.01,lon:80.4+i*.01,d:i+1,age_days:1,latest:{depth:6,t:'2026-11-28'}})),category:{category:'safe'}}};
const analysis={pt:[80.4,17],score:80,cng:{d:10},mother:{d:15},cgs:{d:18},tapoff:{d:3}};

test('book: default price has no lease line and hits Rs 1,100/t delivered at the 17.5 km reference', () => {
  const b=napierBook({tpd:15}),I=normaliseInputs({tpd:15});
  assert.equal(b.basis.mode,'market anchor');
  const perKm=haulPerTPerKm(I);
  assert.ok(Math.abs(b.basis.farmGatePerT+perKm*17.5-1100)<1e-6);
  const r10=b.bands.find(r=>r.km===10),r20=b.bands.find(r=>r.km===20);
  assert.ok(Math.abs(r20.marketPerT-r10.marketPerT-10*perKm)<1e-6,'price rises by the per-km haul');
  assert.equal(r10.flatPerT,1100); assert.equal(b.bands.find(r=>r.km===25).flatPerT,b.bands.find(r=>r.km===25).marketPerT);
});

test('book: own lease carries lease and growing inputs, so lease changes only the own column', () => {
  const a=napierBook({tpd:15}),c=napierBook({tpd:15,leaseRateAcreYr:35000,manualOverrides:{leaseRateAcreYr:true,feedstockRates:undefined}});
  const y=normaliseInputs({tpd:15}).napierYield;
  assert.ok(Math.abs((c.bands[2].ownPerT-a.bands[2].ownPerT)-10000/y)<1e-6);
  const own=ownFarmAcreCost(normaliseInputs({tpd:15}),{irrigationAcreYr:defaultIrrigationAcreYr(normaliseInputs({tpd:15})),roadKm:20});
  assert.ok(own>normaliseInputs({tpd:15}).leaseRateAcreYr+60000,'all growing inputs plus handling are inside the acre cost');
});

test('book: mix table, volumes and walk-away are consistent', () => {
  const b=napierBook({tpd:15}),m0=b.mixes[0],m100=b.mixes[b.mixes.length-1];
  assert.ok(Math.abs(m0.deliveredPerT-(b.basis.farmGatePerT+b.basis.haulPerTPerKm*b.basis.refKm))<1e-6,'0% own lease is the buying price');
  assert.equal(m0.leasedAcres,0); assert.ok(m100.contractedAcres===0&&Math.abs(m100.leasedAcres-b.volumes.acresTotal)<1e-6);
  assert.ok(Math.abs(b.volumes.requiredT/normaliseInputs({tpd:15}).days-b.volumes.tDay)<1e-6);
  const x=b.walkAwayKm.market; assert.ok(Math.abs(b.basis.farmGatePerT+b.basis.haulPerTPerKm*x-b.budgetPerT)<1e-6);
  assert.ok(b.sensitivities.length>=5&&b.playbook.length>=5);
});

test('book: entering farm costs switches the buying price to bottom-up', () => {
  const b=napierBook({tpd:15,farmEstablishmentAcreYr:9000,manualOverrides:{farmEstablishmentAcreYr:true}});
  assert.equal(b.basis.mode,'bottom-up'); assert.ok(b.basis.farmGatePerT>1000);
});

test('estimation: own-grown acre cost is the real growing cost, not the market buying price', () => {
  const E=estimateSite({tpd:15},live,analysis),I=E.inputs;
  const buyAcre=I.napierYield*E.procurement.selected.deliveredPerT;
  assert.ok(I.farmCostAcreYr>buyAcre,'own lease with lease + inputs costs more per acre than the market price at default priors');
  assert.ok(I.farmCostAcreYr>I.leaseRateAcreYr+I.farmFertilizerAcreYr+I.farmLabourAcreYr);
  const book=napierBookFor(I,E.procurement);
  assert.ok(book.bands.length===6&&book.farmer.growAcre>I.leaseRateAcreYr);
});

test('UI: the book renders and exports rows', () => {
  const E=estimateSite({tpd:15},live,analysis),html=napierBookHTML(E,E.inputs);
  assert.match(html,/Napier operating book/); assert.match(html,/no lease line/); assert.match(html,/data-export-napier-book/);
  const {rows,columns}=bookRows(napierBookFor(E.inputs,E.procurement));
  assert.ok(rows.length===6+5&&columns.includes('ownLeaseDeliveredPerT'));
});
