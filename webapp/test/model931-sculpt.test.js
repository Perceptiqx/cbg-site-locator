/**
 * Model 9.3.1 — sculpted repayment fixed from base CFADS; shared across scenarios.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import {
  defaultLoanStructure,
  evaluateLoanStructure,
  findPassingStructures,
  inputsWithStructure,
} from '../src/loan-structure.js';
import { cashflow, SCENARIOS, roundCover, coverMeets } from '../src/cashflow.js';
import { moneyTotals, buildBankPack, bankPackHTML } from '../src/bank-pack.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { MODEL_85_VERSION, DEFAULT_SCORING_MODEL } from '../src/config/scoring-mode.js';
import { SCORE_MODEL_VERSION } from '../src/sitescore.js';
import { ESTIMATION_VERSION } from '../src/estimation.js';
import { MODEL_LABEL } from '../src/build-info.js';
import { loadFixture } from './golden/load-fixture.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData } from '../src/gw-category.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
const GW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8'));
const MANDALS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8'));
setSubstationsCatalog(SS); setSS(SS); setGwCategoryData(GW, MANDALS);

const SCULPT_75_20 = {
  debtSharePct: 75,
  interestPct: 10,
  loanYears: 20,
  moratoriumMonths: 6,
  dsraMonths: 6,
  repayment: 'sculpted',
  targetCover: 1.3,
};

function pinA() {
  const fix = loadFixture('A');
  return evaluateSite(
    { tpd: 15, scoringModel: '9.3.1', pinLandClass: fix.live.landcoverAtPin?.class },
    fix.live,
    fix.analysis,
    null,
    {},
  );
}

test('9.3.1 version labels', () => {
  assert.equal(MODEL_85_VERSION, '9.3.1');
  assert.equal(DEFAULT_SCORING_MODEL, '9.3.1');
  assert.equal(SCORE_MODEL_VERSION, 'screening-9.3.1');
  assert.equal(ESTIMATION_VERSION, 'screening-9.3.1');
  assert.equal(MODEL_LABEL, '9.3.1');
});

test('9.3.1 cover rounding: 1.2999 meets 1.30', () => {
  assert.equal(roundCover(1.2999), 1.3);
  assert.equal(coverMeets(1.2999, 1.3), true);
  assert.equal(coverMeets(1.294, 1.3), false);
});

test('9.3.1 Pin A sculpted 75%/20y: bad-year cover ≠ target; below base; debt clears at tenor end', () => {
  const A = pinA();
  const I0 = A.basisInputs || A.inputs;
  const r = evaluateLoanStructure(I0, SCULPT_75_20);
  assert.ok(r.baseCover != null && r.badYearCover != null);
  assert.ok(r.badYearCover < r.baseCover, `bad ${r.badYearCover} should be below base ${r.baseCover}`);
  assert.ok(Math.abs(r.badYearCover - 1.3) > 0.05, `bad-year cover must not equal target 1.30 by construction, got ${r.badYearCover}`);

  const I = inputsWithStructure(I0, SCULPT_75_20);
  const base = cashflow(I, SCENARIOS.base);
  const bad = cashflow(I, SCENARIOS.downside, { fixedPrincipalSchedule: base.principalSchedule });
  assert.equal(base.years.length, 20);
  assert.equal(bad.years.length, 20);
  const last = base.years[19];
  const lastBad = bad.years[19];
  const penult = base.years[18];
  assert.ok((last.debtEnd ?? 0) < 1, `base balance at tenor end must be 0, got ${last.debtEnd}`);
  assert.ok((lastBad.debtEnd ?? 0) < 1, `bad-year balance at tenor end must be 0, got ${lastBad.debtEnd}`);
  assert.ok((penult.debtEnd ?? 0) > 1, `balance must not clear before final year, year 19 debt=${penult.debtEnd}`);

  // Same fixed principal path → service matches; cover scales with CFADS.
  const post = (R) => R.years.map((y, i) => ({ year: i + 1, ...y })).filter((y) => y.year > 1 && y.service > 1000);
  const worst = post(base).reduce((a, b) => (a.cfads / a.service) <= (b.cfads / b.service) ? a : b);
  const badY = post(bad).find((y) => y.year === worst.year);
  assert.ok(badY, 'bad year has the same service year');
  assert.ok(Math.abs(worst.service - badY.service) < 1, 'fixed schedule ⇒ same debt service');
  // Fixed schedule ⇒ cover_bad = cover_base × (CFADS_bad / CFADS_base) on the binding year.
  const baseCoverY = worst.cfads / worst.service;
  const badCoverY = badY.cfads / badY.service;
  const predicted = baseCoverY * (badY.cfads / worst.cfads);
  assert.ok(Math.abs(predicted - badCoverY) < 0.02, `year ${worst.year}: predicted ${predicted} vs ${badCoverY}`);
  assert.ok(Math.abs(roundCover(baseCoverY) - r.baseCover) < 0.02 || Math.abs(baseCoverY - r.baseCover) < 0.05);

  console.log(`PIN_A_931_SCULPT\tbase=${r.baseCover}\tbad=${r.badYearCover}\tyear=${worst.year}`);
});

test('9.3.1 findPassingStructures on corrected engine', () => {
  const A = pinA();
  const I = A.basisInputs || A.inputs;
  const def = evaluateLoanStructure(I, defaultLoanStructure(I));
  assert.ok(def.badYearCover < 1.0);
  const found = findPassingStructures(I);
  if (found.none) {
    assert.match(found.message, /none in range/i);
    console.log('PIN_A_931_STRUCTURES\tnone');
  } else {
    assert.ok(found.passers.length >= 1 && found.passers.length <= 3);
    for (const p of found.passers) {
      assert.ok(coverMeets(p.baseCover, 1.3), p.label);
      assert.ok(coverMeets(p.badYearCover, 1.0), p.label);
      assert.ok(p.structure?.loanYears != null);
      assert.ok(p.structure?.debtSharePct != null);
      assert.ok(p.structure?.moratoriumMonths != null);
      assert.ok(Number.isFinite(p.equityAtCloseCr) || p.equityAtCloseCr == null);
      assert.ok(Number.isFinite(p.extraEquityCr));
    }
    console.log('PIN_A_931_STRUCTURES\t' + found.passers.map((p) => (
      `${p.label} | base ${p.baseCover} bad ${p.badYearCover} equityClose ${p.equityAtCloseCr?.toFixed?.(2)} extra ${p.extraEquityCr?.toFixed?.(2)}`
    )).join(' || '));
  }
});

test('9.3.1 bank pack regenerates for Pin A with model 9.3.1', () => {
  const A = pinA();
  const vm = analysisViewModel(A);
  const totals = moneyTotals(vm, A);
  const pack = buildBankPack(vm, A, {
    loanState: {
      result: evaluateLoanStructure(A.basisInputs || A.inputs, defaultLoanStructure(A.basisInputs || A.inputs)),
    },
  });
  assert.equal(pack.totals.marginKg, totals.marginKg);
  assert.equal(pack.totals.baseLoanCover, totals.baseLoanCover);
  const html = bankPackHTML(vm, A);
  assert.match(html, /Model 9\.3\.1/);
  assert.match(html, /screening estimate, not a DPR/i);
});
