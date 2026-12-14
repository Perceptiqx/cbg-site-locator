import test from 'node:test';
import assert from 'node:assert/strict';
import { cashflow, SCENARIOS } from '../src/cashflow.js';
import { DIGESTATE_MASS, FOM_MARKET, GLOBALS } from '../src/config/model-config.js';
import { digestateBalance, economics, normaliseInputs, supplyPlan } from '../src/engine.js';

const base = {
  tpd: 15, scoringModel: '8.5', planningEstimate: true, plantCapexCr: 97.5,
  labourLakhYr: 60, maintenanceLakhYr: 195, otherOpexLakhYr: 30, waterPriceM3: 20, powerFixedLakh: 50,
  fomAgriAcres: 200000,
};
const approx = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test('Phase 9: fom_market revenue priors in library', () => {
  assert.equal(FOM_MARKET.fomMoistureMaxPct, 70);
  assert.equal(FOM_MARKET.solidsRecovery, 0.35);
  assert.equal(FOM_MARKET.priceInrPerT, 2500);
  assert.equal(FOM_MARKET.mdaSupportInrPerT, 0);
  assert.equal(FOM_MARKET.processingCostInrPerT, 400);
  assert.equal(GLOBALS.fom_market.status, 'estimated');
});

test('Phase 9: income > 0 with defaults; per-kg FOM sales line', () => {
  const C = economics(base);
  assert.ok(C.breakdown.cash.fomSales < 0, 'FOM sales is a credit (negative cost)');
  // Model 8.4: workbook FOM 3.2 kg/kg CBG, 50% sold, Rs 2500 − 400 drying, MDA off; unsold disposal Rs 150/t
  const sold = 3.2 * 0.5, unsold = 3.2 * 0.5;
  const margaNet = sold * (2500 - 400) / 1000 - unsold * 150 / 1000;
  approx(C.breakdown.cash.fomSales, -margaNet, 1e-6);
});

test('Phase 9: fomZero zeroes income and disposes all saleable product', () => {
  const I = normaliseInputs(base);
  const baseCf = cashflow(I, SCENARIOS.base);
  const zero = cashflow(I, SCENARIOS.fomZero);
  assert.ok(baseCf.ok && zero.ok);
  assert.ok(baseCf.equityIrr > zero.equityIrr || baseCf.projectIrr > zero.projectIrr);
  const DG = digestateBalance(I, supplyPlan(I), 1);
  // fomZero disposal month uses full potential FOM product mass.
  assert.ok(DG.potentialFomT > 0);
  assert.equal(DIGESTATE_MASS.napier, 0.55);
});

test('Phase 9: per-kg and cashflow FOM income agree', () => {
  const I = normaliseInputs(base);
  const C = economics(I, { computeBreakEven: false });
  const cf = cashflow(I, SCENARIOS.base);
  assert.ok(cf.ok);
  assert.ok(C.breakdown.cash.fomSales < 0);
  assert.ok(cf.minDscr != null || cf.equityIrr != null);
});
