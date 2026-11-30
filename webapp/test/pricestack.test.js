import test from 'node:test';
import assert from 'node:assert/strict';
import {priceStack,transportBandLabel} from '../src/price-stack.js';
import {transportPay} from '../src/delivery-model.js';
import {normaliseInputs,economics} from '../src/engine.js';
import {estimateSite} from '../src/estimation.js';
import {priceStackHTML} from '../src/summary-ui.js';

test('price stack: Rs 2,110/MMBtu is about Rs 98/kg; Rs 95/kg is the net modelling figure', () => {
  const I=normaliseInputs({tpd:15}),P=priceStack(I,2110*0.04645);
  assert.ok(Math.abs(P.acp.grossKg-98.01)<0.01);
  assert.ok(Math.abs(P.netKg-P.acp.grossKg*(1-I.salesDeductionPct/100))<1e-9);
  assert.ok(P.netKg>94.9&&P.netKg<95.2);
  assert.match(P.netBasis,/Modelling assumption/);
});

test('transport payment is Rs/kg by one-way km: 0 up to and including 50, 1.50 to 75, 2.50 above', () => {
  assert.equal(transportPay(40),0); assert.equal(transportPay(50),0);
  assert.equal(transportPay(50.01),1.5); assert.equal(transportPay(65),1.5); assert.equal(transportPay(75),1.5);
  assert.equal(transportPay(80),2.5);
  assert.match(transportBandLabel(50),/including 50 km/); assert.match(transportBandLabel(80),/above 75 km/);
});

test('price stack: policy arithmetic is gas + compression + transport, cascade only gets transport', () => {
  const I=normaliseInputs({tpd:15,roadKm:65}),P=priceStack(I,98),R=Object.fromEntries(P.routes.map(r=>[r.mode,r]));
  assert.equal(R.cascade.policyTotal,98+8+1.5); assert.equal(R.cgd.policyTotal,98+2); assert.equal(R.cgd.transportPay,0);
  assert.match(R.trunk.status,/inferred/); assert.match(R.cascade.status,/unconfirmed/);
  assert.ok(P.caveats.some(c=>/does not expire at 50 km/.test(c))&&P.caveats.some(c=>/not a pipeline transportation tariff/.test(c)));
  assert.equal(priceStack(normaliseInputs({tpd:15,roadKm:80}),98).routes[0].policyTotal,98+8+2.5);
});

test('price stack: compression payment and own compression cost are separate lines in the economics output', () => {
  const I=normaliseInputs({tpd:15,compressionKwhKg:0.8,tariff:7}),C=economics(I);
  assert.ok(C.priceStack&&Math.abs(C.priceStack.compression.cashCostKg-5.6)<1e-9);
  assert.ok(Math.abs(C.priceStack.netKg-C.priceKg)<1e-9);
});

test('UI: the price stack renders the separate payments and caveats', () => {
  const live={land:{byRadius:Object.fromEntries([10,15,20,25,50].map(r=>[r,{40:Math.PI*r*r*.6}]))},gw:{stations:[],category:{category:'safe'}}};
  const I=estimateSite({tpd:15},live,{pt:[80.4,17],score:80,cng:{d:10},mother:{d:15},cgs:{d:18},tapoff:{d:3}}).inputs;
  const html=priceStackHTML(economics(I));
  assert.match(html,/Administered price/); assert.match(html,/Modelling assumption/); assert.match(html,/Policy arithmetic/); assert.match(html,/not per km/);
});
