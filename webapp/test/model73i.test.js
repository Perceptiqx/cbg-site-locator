import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateSite,plantCapexPrior} from '../src/estimation.js';
import {economics} from '../src/engine.js';

const live={land:{byRadius:Object.fromEntries([10,15,20,25,50].map(r=>[r,{40:Math.PI*r*r*.6}]))},gw:{stations:Array.from({length:8},(_,i)=>({lat:17+i*.01,lon:80.4+i*.01,d:i+1,age_days:1,latest:{depth:6,t:'2026-11-28'}})),category:{category:'safe'}}};
const analysis={pt:[80.4,17],score:80,cng:{d:10},mother:{d:15},cgs:{d:18},tapoff:{d:3}};

test('7.3i: Napier EPC is Rs 5 cr/TPD and land, pre-operative and loan costs are separate', () => {
  assert.equal(plantCapexPrior({tpd:15,mix:{napier:100}}).value,75);
  const E=estimateSite({tpd:15},live,analysis),I=E.inputs;
  assert.equal(I.plantCapexCr,75);
  assert.ok(Math.abs(I.plantLandAcres-9)<0.01);
  assert.ok(Math.abs(I.landCapexCr-9*I.landLakhPerAcre*1.15/100)<0.01,'land = acres x matched mandal/district rate x 1.15');
  assert.ok(I.preopCr>75*0.06,'pre-operative includes misc plus loan processing');
  assert.ok(E.records.landCapexCr&&E.records.preopCr&&E.records.plantLandAcres);
});

test('7.3i: land, pre-operative and interest during construction are added to funded capital and annual cost', () => {
  const I=estimateSite({tpd:15},live,analysis).inputs;
  const C=economics(I);
  const none=economics({...I,landCapexCr:0,preopCr:0});
  assert.ok(C.fundedCapitalCr>none.fundedCapitalCr+I.landCapexCr+I.preopCr-1e-6);
  assert.ok(C.idcCr>0);
  assert.ok(C.capitalKg>none.capitalKg);
});

test('7.3i: a user-entered land cost is respected', () => {
  const I=estimateSite({tpd:15,landCapexCr:20,manualOverrides:{landCapexCr:true}},live,analysis).inputs;
  assert.equal(I.landCapexCr,20);
});
