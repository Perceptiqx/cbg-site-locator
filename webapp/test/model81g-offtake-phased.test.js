import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };

import { detourFactor } from '../src/delivery-model.js';
import { evaluateSite } from '../src/assessment.js';
import { economics } from '../src/engine.js';
import { GLOBALS, PRICE_SCHEMES, INTERIM_INJECTION_81, OFFTAKE_COSTING_81 } from '../src/config/model-config.js';

const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17, lon: 80, latest: { depth: 8, t: '2026-11-25' }, last_year: { depth: 7.5 }, age_days: 4 }));
const live = { place: { state: 'Andhra Pradesh', district: 'NTR' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * .5 }])) }, gw: { stations: wells, category: { category: 'safe' } } };
const analysis = (tap = 0.8, cgs = 30, extra = {}) => ({
  pt: [80.2369, 16.8874], score: 80, cng: { d: 9.6 }, mother: { d: 15 }, cgs: { d: cgs }, tapoff: { d: tap, f: { properties: { status: 'planned', name: 'MLV-7' } } },
  cng50: 4, ga: { code: '5.06', residual_tpd: 27.83 }, gaOptions: [{ code: '5.06', own: true, residual_tpd: 27.83 }, { code: '9.68', own: false, residual_tpd: 10.75 }],
  plant: { d: 1.2, f: { properties: { id: 'P-HAPL-TS-0001', name: 'Harivi BioEnergy', tpd: 12 } } },
  tapCluster: { radiusKm: 25, plants: 1, tpd: 12 },
  cascadeOutlets: [{ d: 9.6, type: 'cng', name: 'A', operator: 'Megha' }, { d: 14, type: 'cng', name: 'B', operator: 'Megha' }, { d: 25, type: 'cng', name: 'C', operator: 'BGL' }, { d: 40, type: 'mother', name: 'M', operator: 'Megha' }],
  ...extra,
});

test('library carries interim and Excel offtake costing priors', () => {
  assert.equal(INTERIM_INJECTION_81.months, 9);
  assert.equal(OFFTAKE_COSTING_81.cascadeLogisticsInrPerKgAt40Km, 4.7);
  assert.equal(OFFTAKE_COSTING_81.injectionSkidCr, 2.5);
  assert.equal(OFFTAKE_COSTING_81.steelSpurCrPerKm, 1);
  assert.equal(GLOBALS.downside.value.syncPriceFloor81, true);
});

test('8.1 detour shrink pulls a short routed trip toward 1.35', () => {
  const raw = detourFactor(17.5, 9.6); // ~1.82
  const shrunk = detourFactor(17.5, 9.6, { shrink: true });
  assert.ok(raw > 1.7, `raw ${raw}`);
  assert.ok(shrunk < raw && shrunk > 1.35, `shrunk ${shrunk} between 1.35 and raw`);
  assert.equal(detourFactor(null, 9.6, { shrink: true }), 1.35);
});

test('8.1 defaults to interim when a tap-off is nearby; no residual cap; planned status multiplies access', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.1' }, live, analysis(), null, {});
  assert.equal(A.inputs.deliveryMode, 'interim');
  assert.equal(A.score.strategy.bestRoute, 'interim');
  const qty = A.score.parts.offtake.factors.find(f => f.label === 'GAIL offtake quantity');
  assert.equal(qty.value, 1);
  assert.match(qty.basis, /contextual only/);
  const access = A.score.parts.offtake.factors.find(f => f.label === 'Pipeline injection access');
  assert.match(access.basis, /planned/);
  // Model 8.3 Phase 8: planned × 0.7 — 0.82 km trunk distance score ~0.97 → ~0.68 after multiplier.
  assert.ok(access.value > 0.65 && access.value < 0.75, `planned access ${access.value}`);
  assert.equal(A.inputs.pipelineLeadMonths, INTERIM_INJECTION_81.months + 6);
  const timing = A.score.parts.offtake.factors.find(f => f.label === 'Commissioning timing, GAIL route');
  assert.ok(timing.value < 0.7, `timing ${timing.value} reflects planned +6 months`);
});

test('8.1 cascade-only when no injection point is within reach', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.1' }, live, analysis(60, 60), null, {});
  assert.equal(A.inputs.deliveryMode, 'cascade');
  assert.equal(A.score.strategy.bestRoute, 'cascade');
});

test('8.1 downside uses the sync price floor so both workbook prices enter the score', () => {
  const raw = { tpd: 15, deliveryMode: 'cascade', roadKm: 40, truckKmRate: 15, tripFixedCost: 300, cascadePayloadKg: 480, cascadeCycleHours: 5, cascadeAnnualCost: 14e5, plantCapexCr: 75, landCapexCr: 4, preopCr: 3, labourLakhYr: 60, maintenanceLakhYr: 3, otherOpexLakhYr: 2, kwhPerKg: 1.8, tariff: 7.15, planningEstimate: true, mix: { napier: 100 }, supply: { napier: { annualT: 200000 } }, salesDeductionPct: 0 };
  const base = economics({ ...raw, scoringModel: '7.3k' }, { computeBreakEven: false });
  const m81 = economics({ ...raw, scoringModel: '8.1' }, { computeBreakEven: false });
  const syncKg = PRICE_SCHEMES.sync_gail.inrPerMmbtu * PRICE_SCHEMES.sync_gail.mmbtuPerKg;
  assert.ok(m81.downside.priceKg <= syncKg + 1e-6, `8.1 downside price ${m81.downside.priceKg} ≤ sync ${syncKg}`);
  assert.ok(m81.priceKg > syncKg, 'base case stays on ACP');
  assert.ok(m81.downside.priceKg < base.downside.priceKg - 1, 'sync floor is tighter than the 10% ACP shock alone');
});

test('cluster warns when a nearby registered plant is not selected as own', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.1' }, live, analysis(), null, {});
  const cluster = A.score.parts.offtake.factors.find(f => f.label === 'GAIL cluster potential');
  assert.match(cluster.basis, /Your registered project/);
  const B = evaluateSite({ tpd: 15, scoringModel: '8.1', ownPlantId: 'P-HAPL-TS-0001' }, live, analysis(0.8, 30, { tapCluster: { radiusKm: 25, plants: 0, tpd: 0 }, plant: { d: 1.2, f: { properties: { id: 'P-HAPL-TS-0001', name: 'Harivi', tpd: 12 } } } }), null, {});
  const clusterB = B.score.parts.offtake.factors.find(f => f.label === 'GAIL cluster potential');
  assert.doesNotMatch(clusterB.basis, /Your registered project/);
});
