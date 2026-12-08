import test from 'node:test';
import assert from 'node:assert/strict';
import { GLOBALS, NAPIER_MILL_PRICE, OPEX, DOWNSIDE } from '../src/config/model-config.js';
import { economics, routeCredits, normaliseInputs } from '../src/engine.js';
import { estimateSite } from '../src/estimation.js';
import { investmentCase } from '../src/cashflow.js';

const live = { place: { state: 'Andhra Pradesh', district: 'NTR' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * .6 }])) } };
const site = { pt: [80.2369, 16.8874], score: 80, cng: { d: 10 }, tapoff: { d: 1 } };
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);

test('7.3h Napier mill price: library constant with provenance, delivered ₹1,100/t at the reference radius', () => {
  const g = GLOBALS.napier_mill_price;
  for (const k of ['source', 'unit', 'confidence', 'status']) assert.ok(g[k], k);
  assert.equal(NAPIER_MILL_PRICE.deliveredInrPerT, 1100);
  const E = estimateSite({ tpd: 15, scoringModel: '7.3l' }, live, site), z = E.procurement.zones;
  const haulRef = 2 * NAPIER_MILL_PRICE.referenceRadiusKm * NAPIER_MILL_PRICE.roadFactor * E.inputs.farmTruckKmRate / E.inputs.farmPayloadT;
  const w = z.find(x => x.radius === 20);
  near(w.exFarmPerT, 1100 - haulRef, 1e-6);
  assert.ok(E.procurement.selected.deliveredPerT < 1300, 'delivered cost near the mill price, not the bottom-up ₹1,600');
  assert.ok(w.bottomUpPerT > w.exFarmPerT, 'bottom-up build kept as cross-check');
});

test('7.3h entered farm cost inputs switch Napier back to the bottom-up build', () => {
  const E = estimateSite({ tpd: 15, scoringModel: '7.3l', leaseRateAcreYr: 90000, manualOverrides: { leaseRateAcreYr: true } }, live, site);
  const z = E.procurement.zones[0];
  near(z.exFarmPerT, z.bottomUpPerT, 1e-6);
});

test('7.3h downside: shocks combine as root-sum-square, scale below 1', () => {
  assert.equal(DOWNSIDE.combine, 'root_sum_square');
  const E = estimateSite({ tpd: 15, scoringModel: '7.3l' }, live, site), C = economics(E.inputs);
  const k = C.downside.shockScale; assert.ok(k > 0.4 && k < 1);
  const stacked = C.priceKg * 0.9 - (C.costKg + C.costs.feedstock * DOWNSIDE.feed + C.costs.power * DOWNSIDE.power) - C.downside.yieldPenaltyKg - C.downside.lostCreditKg - C.downside.pipelineDelayKg;
  assert.ok(C.downsideMargin > stacked);
});

test('7.3h downside keeps the cascade transport payment (handbook 3.2.3) and drops compression', () => {
  const I = normaliseInputs({ tpd: 15, scoringModel: '7.3l', deliveryMode: 'cascade', roadKm: 60 });
  const c = routeCredits(I);
  assert.equal(c.transportSelected, 1.5); assert.equal(c.selected, 8 + 1.5);
  const C = economics(I);
  near(C.downside.lostCreditKg, 8);
  const trunk = routeCredits(normaliseInputs({ tpd: 15, scoringModel: '7.3l', deliveryMode: 'trunk', roadKm: 60 }));
  assert.equal(trunk.transportSelected, 0);
});

test('7.3h opex priors come from the library: staffing, 4% maintenance, insurance + consumables', () => {
  const g = GLOBALS.opex_priors; for (const k of ['source', 'unit', 'confidence', 'status']) assert.ok(g[k], k);
  const E = estimateSite({ tpd: 15, scoringModel: '7.3l' }, live, site), I = E.inputs;
  near(I.labourLakhYr, (OPEX.staffBase + OPEX.staffPerTpd * 15) * OPEX.lakhPerHead, 0.01);
  near(I.maintenanceLakhYr, I.plantCapexCr * OPEX.maintenancePctCapex, 0.01);
  near(I.otherOpexLakhYr, 15 * OPEX.consumablesLakhPerTpd + I.plantCapexCr * OPEX.insurancePctCapex, 0.01);
});

test('7.3h investment case: downside cash flow is less severe than the stacked 7.3g case and P90 is consistent', () => {
  const E = estimateSite({ tpd: 15, scoringModel: '7.3l' }, live, site), V = investmentCase(E.inputs);
  assert.ok(V.ok); assert.ok(V.scenarios.downside.equityNpvCr > V.scenarios.p90.equityNpvCr - 1e-9);
  assert.equal(V.equityEntered, false);
});
