/**
 * Model 8.7 review fixes: post-tax IRR, cashflow downside=bad year,
 * absolute Output 80%, 33 kV @ 1950 kVA for 15 TPD AP.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS } from '../src/cashflow.js';
import { economics, needs, normaliseInputs } from '../src/engine.js';
import { contractedKva } from '../src/config/utility-rules.js';
import { tariffFor } from '../src/power-model.js';
import { DOWNSIDE } from '../src/config/model-config.js';
import { estimateSite } from '../src/estimation.js';
import { economicsFactors } from '../src/sitescore.js';
import { evaluateSite } from '../src/assessment.js';

const pinA = {
  tpd: 15, scoringModel: '8.7', plantState: 'AP',
  deliveryMode: 'trunk', pipelineKm: 0.8, pipelineLeadMonths: 0,
  utilisationPct: 90, napierRatio: 28.6, plantCapexCr: 79.5, landCapexCr: 0,
  powerFactor: 0.95,
};

test('8.7 review: contracted kVA 1950 → 33 kV; AP tariff 5.85 / PF 0.95', () => {
  const ck = contractedKva(15);
  assert.equal(ck.raw, 1950);
  assert.equal(ck.kva, 1950);
  assert.equal(ck.kv, 33);
  const N = needs({ ...pinA, contractedKva: 1950 });
  assert.equal(N.kva, 1950);
  assert.equal(N.supplyKv, 33);
  const t = tariffFor('Andhra Pradesh', 33);
  assert.equal(t.energy, 5.85);
  assert.equal(t.demand, 475);
  const live = {
    place: { state: 'Andhra Pradesh', district: 'NTR' },
    land: { byRadius: { 15: { 40: 50 } } },
    gw: { stations: [], category: { category: 'safe' } },
    osm: {
      roads: [{ d: 0.5, class: 'primary', highway: 'primary' }],
      lines: [{ d: 2, voltage_kv: 33, name: '33 line', kind: 'line', state: 'Andhra Pradesh' }],
      substations: [{ d: 2, voltage_kv: 33, name: '33 SS', kind: 'substation', state: 'Andhra Pradesh' }],
    },
    flood: { occurrencePct: 0, hand: 12 },
    landcoverAtPin: { class: 40, label: 'cropland' },
  };
  const analysis = {
    pt: [80.25, 16.88],
    tapoff: { d: 0.8, f: { properties: { status: 'operational', name: 'MLV-7', tapoff: true } } },
    cgs: { d: 40 }, cng: { d: 12 }, mother: { d: 18 }, cng50: 4,
    ga: { code: '5.06', residual_tpd: 20 },
    cascadeOutlets: [],
  };
  const E = estimateSite(pinA, live, analysis);
  assert.equal(E.inputs.contractedKva, 1950);
  assert.equal(E.inputs.supplyKv, 33);
  assert.equal(E.tariff?.kv, 33);
  assert.equal(E.tariff?.energy, 5.85);
  assert.ok(Math.abs(E.inputs.tariff - 5.85 / 0.95) < 0.05, `effective tariff ${E.inputs.tariff}`);
  assert.equal(E.inputs.demandChargeKvaMonth, 475);
});

test('8.7 review: Output 80% is absolute utilisation, not util×0.8', () => {
  const I = normaliseInputs({ ...pinA, utilisationPct: 90 });
  const C = economics(I, { computeBreakEven: false });
  assert.equal(C.downside.outputAbsUtil, 0.8);
  const out = C.downside.tornado.find(t => /Output 80%/.test(t.label));
  assert.ok(out, 'tornado label Output 80%');
  // At 90% util, absolute 80% penalty = fixed×(0.9/0.8 − 1); relative 0.8× would be fixed×(1/0.8 − 1) = larger.
  assert.ok(out.deltaKg < 0);
  assert.ok(C.downside.badYear.outputAbsUtil === 0.8);
  assert.match(C.downside.badYear.label, /output 80%/i);
});

test('8.7 review: cashflow downside = bad year only; stress = bad year + delay + no FOM', () => {
  assert.match(SCENARIOS.downside.label, /bad year/i);
  assert.equal(SCENARIOS.downside.price, DOWNSIDE.badYear.price);
  assert.equal(SCENARIOS.downside.feed, DOWNSIDE.badYear.feed);
  assert.equal(SCENARIOS.downside.outputAbsUtil, 0.8);
  assert.equal(SCENARIOS.downside.power, undefined);
  assert.equal(SCENARIOS.downside.noState, undefined);
  assert.equal(SCENARIOS.stress.price, DOWNSIDE.badYear.price);
  assert.equal(SCENARIOS.stress.feed, DOWNSIDE.badYear.feed);
  assert.equal(SCENARIOS.stress.outputAbsUtil, 0.8);
  assert.equal(SCENARIOS.stress.fomZero, true);
  assert.ok(SCENARIOS.stress.aidDelayMonths > 0);
});

test('8.7 review: post-tax IRR ≤ pre-tax and > 0 for Pin A when pre-tax > 0', () => {
  const live = {
    place: { state: 'Andhra Pradesh', district: 'NTR' },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])) },
    gw: { stations: [{ name: 'W', d: 1, latest: { depth: 8, t: '2026-11-01' }, deepest: { depth: 10 }, dry_est: 9, monthly: Array(8).fill({ depth: 8 }), age_days: 4 }], category: { category: 'safe' } },
    osm: {
      roads: [{ d: 0.5, class: 'primary', highway: 'primary' }],
      parts: { roads: { ok: true } },
      lines: [{ d: 2, voltage_kv: 33, name: '33 line', kind: 'line', state: 'Andhra Pradesh' }],
      substations: [{ d: 2, voltage_kv: 33, name: '33 SS', kind: 'substation', state: 'Andhra Pradesh' }],
    },
    flood: { occurrencePct: 0, hand: 12, drainDistanceKm: 2 },
    landcoverAtPin: { class: 40, label: 'cropland' },
  };
  const analysis = {
    pt: [80.249547, 16.883371],
    tapoff: { d: 0.8, f: { properties: { status: 'operational', name: 'MLV-7', tapoff: true } } },
    cgs: { d: 40 }, cng: { d: 12 }, mother: { d: 18 }, cng50: 4,
    ga: { code: '5.06', residual_tpd: 27.83 },
    tapCluster: { plants: 1, tpd: 12, radiusKm: 75 },
    cascadeOutlets: Array.from({ length: 8 }, (_, i) => ({ d: 12 + i * 6, type: 'cng', name: `O${i}`, absorptionKgDay: 900 })),
    habitation: { km: 2.1, basis: 'place' },
  };
  const A = evaluateSite({ ...pinA, pinLandClass: 40 }, live, analysis, null, {});
  const B = A.investment?.scenarios?.base;
  assert.ok(B?.ok, 'base cashflow ok');
  assert.ok(B.equityIrr > 0, `pre-tax IRR ${B.equityIrr}`);
  assert.ok(B.equityIrrPostTax != null && B.equityIrrPostTax > 0, `post-tax IRR ${B.equityIrrPostTax}`);
  assert.ok(B.equityIrrPostTax <= B.equityIrr + 1e-9, `post ${B.equityIrrPostTax} ≤ pre ${B.equityIrr}`);
  assert.equal(B.equity.length, B.equityPostTax.length);
  const M = 12;
  for (let m = 0; m < M; m++) assert.equal(B.equityPostTax[m], B.equity[m], `construction mirror m=${m}`);
  // Ops months: post-tax ≤ pre-tax equity CF (tax ≥ 0).
  for (let m = M; m < B.equity.length; m++) assert.ok(B.equityPostTax[m] <= B.equity[m] + 1e-6, `ops tax m=${m}`);
});

test('8.7 review: flat p10=p90 location-cost factors are dropped', () => {
  const I = {
    tpd: 15, deliveryMode: 'trunk',
    economics: { costs: { feedstock: 30.225, power: 14 }, complete: true, marginKg: 20, downsideMargin: 5 },
    roadAccessKm: 0.5,
  };
  const factors = economicsFactors(I, {
    best: { mode: 'trunk', marginKg: 20, downsideMargin: 5, feedKg: 30.225, powerKg: 14, deliveryGrossKg: 5, deliveryKg: 3, creditKg: 2 },
    routes: [],
  });
  const dropped = factors.filter(f => f.dropped);
  assert.ok(dropped.length >= 1, 'at least one flat factor dropped');
  assert.ok(factors._dropped?.length >= 1);
  assert.ok(dropped.every(f => f.weight === 0));
});
