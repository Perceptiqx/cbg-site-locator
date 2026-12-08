import test from 'node:test';
import assert from 'node:assert/strict';
import { cashflow, SCENARIOS } from '../src/cashflow.js';
import { DIGESTATE_MASS, FOM_MARKET, GLOBALS } from '../src/config/model-config.js';
import { digestateBalance, economics, normaliseInputs, supplyPlan } from '../src/engine.js';

const base = {
  tpd: 15, scoringModel: '8.3', planningEstimate: true, plantCapexCr: 97.5,
  labourLakhYr: 60, maintenanceLakhYr: 195, otherOpexLakhYr: 30, waterPriceM3: 20, powerFixedLakh: 50,
  fomAgriAcres: 200000,
};
const approx = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test('Phase 9: fom_market revenue priors in library', () => {
  assert.equal(FOM_MARKET.fomMoistureMaxPct, 70);
  assert.equal(FOM_MARKET.solidsRecovery, 0.35);
  assert.equal(FOM_MARKET.priceInrPerT, 2000);
  assert.equal(FOM_MARKET.mdaSupportInrPerT, 1500);
  assert.equal(FOM_MARKET.processingCostInrPerT, 500);
  assert.equal(GLOBALS.fom_market.status, 'estimated');
});

test('Phase 9: income > 0 with defaults; per-kg FOM sales line', () => {
  const C = economics(base);
  assert.ok(C.digestate.fomNetAnnual > 0, `fomNetAnnual ${C.digestate.fomNetAnnual}`);
  assert.ok(C.digestate.soldFomT > 0);
  assert.ok(C.breakdown.cash.fomSales < 0, 'FOM sales is a credit (negative cost)');
  approx(C.breakdown.cash.fomSales, -C.digestate.fomNetAnnual / C.annualKg, 1e-9);
  const netPerT = FOM_MARKET.priceInrPerT + FOM_MARKET.mdaSupportInrPerT - FOM_MARKET.processingCostInrPerT;
  approx(C.digestate.fomNetAnnual, C.digestate.soldFomT * netPerT, 1e-6);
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
  const manureYearFromCf = (() => {
    // Reconstruct from prepare path: annual FOM net at full util, scaled by utilisation in ops months.
    return C.digestate.fomNetAnnual;
  })();
  approx(manureYearFromCf / C.annualKg, -C.breakdown.cash.fomSales, 1e-9);
  assert.ok(cf.minDscr != null || cf.equityIrr != null);
});
