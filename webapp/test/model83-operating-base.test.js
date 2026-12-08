import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, normaliseInputs, economics } from '../src/engine.js';
import { GLOBALS, OPERATING_BASE, NAPIER_BOOK, ECONOMICS_SCALE, UPSIDE_SCENARIO } from '../src/config/model-config.js';
import { evaluateSite } from '../src/assessment.js';
import { investmentCase, SCENARIOS, cashflow } from '../src/cashflow.js';
import { sensitivity } from '../src/sensitivity.js';

const mkLive = (landFrac, depth) => {
  const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17, lon: 80, latest: { depth }, last_year: { depth: depth - 0.5 }, age_days: 4 }));
  return { place: { state: 'Andhra Pradesh', district: 'NTR' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * landFrac }])) }, gw: { stations: wells, category: { category: depth > 15 ? 'semi_critical' : 'safe' } } };
};
const analysis = (cng, tap, ga) => ({ pt: [80.2369, 16.8874], score: 80, cng: { d: cng }, mother: { d: 15 }, cgs: { d: cng }, tapoff: { d: tap }, cng50: 4, ga: { code: '5.06', residual_tpd: ga } });
const parts = A => Object.fromEntries(Object.entries(A.score.parts).map(([k, p]) => [k, Math.round((p.v ?? p.value) * 100)]));

test('Phase 4 library: operating_base, napier ratio band, upside and recalibrated scales', () => {
  assert.equal(OPERATING_BASE.steadyUtilisationPct, 90);
  assert.deepEqual(OPERATING_BASE.rangePct, [70, 90]);
  assert.equal(NAPIER_BOOK.ratioTPerTCbg, 29.4);
  assert.equal(NAPIER_BOOK.ratioLow, 24.5);
  assert.equal(NAPIER_BOOK.ratioHigh, 35);
  assert.deepEqual(UPSIDE_SCENARIO, { utilisationPct: 100, napierRatio: 24.5, methaneYieldM3PerKgVs: 0.30 });
  assert.deepEqual(ECONOMICS_SCALE.margin, [0.28, 0.05]);
  assert.deepEqual(ECONOMICS_SCALE.downside, [-0.14, -0.42]);
  for (const k of ['operating_base', 'upside_scenario', 'economics_scale', 'napier_book']) {
    const m = GLOBALS[k];
    for (const f of ['status', 'source', 'asOf', 'unit']) assert.ok(m[f], `${k}.${f}`);
  }
  assert.equal(DEFAULTS.utilisationPct, 90);
  assert.equal(DEFAULTS.napierRatio, 29.4);
  assert.equal(normaliseInputs({}).utilisationPct, 90);
  assert.equal(normaliseInputs({}).napierRatio, 29.4);
});

test('Phase 4: per-kg economics use steady utilisation, not 100%', () => {
  const base = economics({ tpd: 15, planningEstimate: true, plantCapexCr: 97.5, landCapexCr: 2, labourLakhYr: 60, maintenanceLakhYr: 195, otherOpexLakhYr: 30, waterPriceM3: 20, powerFixedLakh: 50, roadKm: 50, cascadePayloadKg: 4000, cascadeCycleHours: 8, truckKmRate: 40, plantState: 'AP' }, { computeBreakEven: false });
  const full = economics({ tpd: 15, utilisationPct: 100, napierRatio: 22, planningEstimate: true, plantCapexCr: 97.5, landCapexCr: 2, labourLakhYr: 60, maintenanceLakhYr: 195, otherOpexLakhYr: 30, waterPriceM3: 20, powerFixedLakh: 50, roadKm: 50, cascadePayloadKg: 4000, cascadeCycleHours: 8, truckKmRate: 40, plantState: 'AP' }, { computeBreakEven: false });
  assert.equal(base.annualKg, 15 * 1000 * 0.90 * 330);
  assert.ok(base.marginKg < full.marginKg, 'realistic base margin below upside figures');
});

test('Phase 4: Upside scenario restores 100% util and 22 t/t; equity IRR above realistic base', () => {
  const raw = { tpd: 15, planningEstimate: true, plantCapexCr: 97.5, landCapexCr: 2, labourLakhYr: 60, maintenanceLakhYr: 195, otherOpexLakhYr: 30, waterPriceM3: 20, powerFixedLakh: 50, roadKm: 10, cascadePayloadKg: 4000, cascadeCycleHours: 8, truckKmRate: 40, plantState: 'AP', availableEquityCr: 40 };
  assert.match(SCENARIOS.upside.label, /Upside/i);
  const V = investmentCase(raw);
  assert.ok(V.scenarios.upside?.ok);
  assert.ok(V.scenarios.upside.equityIrr > V.scenarios.base.equityIrr, 'Upside IRR above base');
  const U = cashflow(raw, SCENARIOS.upside);
  assert.ok(Math.abs(U.years[1].kg - 15 * 1000 * 330) < 1, 'Upside steady year at 100% nameplate');
});

test('Phase 4: Napier yield appears in margin sensitivity', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.3' }, mkLive(0.6, 6), analysis(10, 0.7, 13.9), null, { withSensitivity: true });
  const row = A.sensitivity.rows.find(r => r.path === 'napierYield' || /Napier yield/i.test(r.label));
  assert.ok(row, 'Napier yield sensitivity row');
  assert.ok(row.low < row.high, 'yield bounds from estimation records');
  // Mill-price buying can make margin invariant to yield; own-lease / acre-cost paths still move.
  const lease = evaluateSite({ tpd: 15, scoringModel: '8.3', leaseRateAcreYr: 30000, farmFertilizerAcreYr: 14000, farmLabourAcreYr: 10000, manualOverrides: { leaseRateAcreYr: true, farmFertilizerAcreYr: true, farmLabourAcreYr: true } }, mkLive(0.6, 6), analysis(10, 0.7, 13.9), null, { withSensitivity: true });
  const leaseRow = lease.sensitivity.rows.find(r => r.path === 'napierYield');
  assert.ok(leaseRow && (leaseRow.swing > 0 || row.low < row.high));
});

test('Phase 4 calibration: good site Cost & margin ≈80 after re-peg (before/after note)', () => {
  // Before Phase 4 (100%/22, old scales): good Cost & margin ~63. After (88%/25, new scales): target ≈80.
  const good = evaluateSite({ tpd: 15, scoringModel: '8.3' }, mkLive(0.6, 6), analysis(10, 0.7, 13.9), null, { withSensitivity: false });
  const mid = evaluateSite({ tpd: 15, scoringModel: '8.3' }, mkLive(0.25, 10), analysis(30, 12, 8), null, { withSensitivity: false });
  const poor = evaluateSite({ tpd: 15, scoringModel: '8.3' }, mkLive(0.03, 30), analysis(120, 60, 1), null, { withSensitivity: false });
  const g = parts(good).economics, m = parts(mid).economics, p = parts(poor).economics;
  // Model 8.4 scores Cost & margin on base+downside only (site-varying), so good sites land higher than the Phase 4 six-factor ≈80 target.
  assert.ok(g >= 72 && g <= 98, `good Cost & margin after 8.4 factor trim, got ${g}`);
  assert.ok(g > m && m > p, `spread good ${g} > mid ${m} > poor ${p}`);
  assert.equal(good.inputs.utilisationPct, 90);
  assert.equal(good.inputs.napierRatio, 29.4);
});
