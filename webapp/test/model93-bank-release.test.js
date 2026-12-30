/**
 * Model 9.3.1 — selected route labels, policy status, loan structure search, bank pack totals.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { supplyHTML } from '../src/ui/screens-pr3.js';
import { displayRouteLabel, selectedRouteLabel } from '../src/route-label.js';
import { policyLines, gailPayStatus, countsAsConfirmed, isPolicyValid } from '../src/policy-status.js';
import { defaultLoanStructure, evaluateLoanStructure, findPassingStructures } from '../src/loan-structure.js';
import { moneyTotals, bankPackHTML, bankPackExcel, buildBankPack } from '../src/bank-pack.js';
import { moneyScenarios } from '../src/margin-tornado.js';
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

test('9.3 version labels', () => {
  assert.equal(MODEL_85_VERSION, '9.3.1');
  assert.equal(DEFAULT_SCORING_MODEL, '9.3.1');
  assert.equal(SCORE_MODEL_VERSION, 'screening-9.3.1');
  assert.equal(ESTIMATION_VERSION, 'screening-9.3.1');
  assert.equal(MODEL_LABEL, '9.3.1');
});

test('9.3 Pin A Supply route label is Trunk + cascade (9 stations)', () => {
  const A = pinA();
  const best = A.routes.find(r => r.chosen);
  assert.equal(best?.id, 'blend-trunk-k9');
  assert.equal(displayRouteLabel(best), 'Trunk + cascade (9 stations)');
  assert.equal(selectedRouteLabel(A), 'Trunk + cascade (9 stations)');
  const vm = analysisViewModel(A);
  assert.equal(vm.site.headlines.routeLabel, 'Trunk + cascade (9 stations)');
  const html = supplyHTML(vm, A);
  assert.match(html, /Trunk \+ cascade \(9 stations\)/);
  assert.doesNotMatch(html, /\bbasisRoute\b/);
});

test('9.3 Confirmed (policy) lines and GAIL renews', () => {
  const lines = policyLines(new Date('2026-12-14T00:00:00Z'));
  const acp = lines.find(l => l.id === 'acp_gobardhan');
  const cas = lines.find(l => l.id === 'gail_compression_cascade');
  assert.equal(acp.status, 'Confirmed (policy)');
  assert.equal(acp.validTo, '2036-03-31');
  assert.equal(cas.status, 'Confirmed (policy)');
  assert.equal(cas.renews, '2027-04-30');
  assert.ok(countsAsConfirmed('Confirmed (policy)'));
  assert.equal(gailPayStatus(new Date('2026-12-14')).note.includes('renews'), true);
  assert.equal(isPolicyValid('2027-04-30', new Date('2027-05-01')), false);
  const expired = gailPayStatus(new Date('2027-05-02T00:00:00Z'));
  assert.equal(expired.status, 'Estimate');
});

test('9.3 GAIL scheme price is policy-risk scenario', () => {
  const A = pinA();
  const rows = moneyScenarios(A);
  const gail = rows.find(r => r.id === 'gailScheme');
  assert.ok(gail);
  assert.equal(gail.policyRisk, true);
  assert.match(gail.label, /policy risk/i);
});

test('9.3 Pin A fails today ~0.86×; find structures or none in range', () => {
  const A = pinA();
  const I = A.basisInputs || A.inputs;
  const base = evaluateLoanStructure(I, defaultLoanStructure(I));
  assert.ok(base.badYearCover < 1.0, `expected fail today, got ${base.badYearCover}`);
  assert.ok(Math.abs(base.badYearCover - 0.86) < 0.05, `expected ~0.86×, got ${base.badYearCover}`);
  assert.equal(base.bankable, false);
  const found = findPassingStructures(I);
  if (found.none) {
    assert.match(found.message, /none in range/i);
    console.log('PIN_A_93_STRUCTURES\tnone');
  } else {
    assert.ok(found.passers.length >= 1 && found.passers.length <= 3);
    for (const p of found.passers) {
      assert.ok(p.baseCover >= 1.3 - 1e-6, p.label);
      assert.ok(p.badYearCover >= 1.0 - 1e-6, p.label);
    }
    console.log('PIN_A_93_STRUCTURES\t' + found.passers.map(p => p.label).join(' | '));
  }
  console.log(`PIN_A_93_BEFORE\tbadCover=${base.badYearCover.toFixed(3)}\tbaseCover=${base.baseCover.toFixed(3)}`);
});

test('9.3 bank pack totals match Money tab', () => {
  const A = pinA();
  const vm = analysisViewModel(A);
  const totals = moneyTotals(vm, A);
  assert.equal(totals.marginKg, vm.money.marginKg);
  assert.equal(totals.baseLoanCover, vm.money.baseLoanCover);
  assert.equal(totals.badYearLoanCover, vm.money.badYearLoanCover);
  assert.equal(totals.equityAtCloseCr, vm.money.equityAtCloseCr ?? vm.money.fundingEquityCr);
  assert.equal(totals.routeLabel, 'Trunk + cascade (9 stations)');
  const pack = buildBankPack(vm, A);
  assert.equal(pack.totals.marginKg, vm.money.marginKg);
  const html = bankPackHTML(vm, A);
  assert.match(html, /screening estimate, not a DPR/i);
  assert.match(html, /Trunk \+ cascade \(9 stations\)/);
  assert.match(html, /Model 9\.3\.1/);
  const xls = bankPackExcel(vm, A);
  assert.match(xls, /Workbook/);
  assert.match(xls, /MoneyReconcile/);
});

test('9.3 next checks swap GAIL written confirmation for GOBARdhan register', () => {
  const A = pinA();
  const checks = A.decision?.feasibility?.nextChecks || [];
  assert.ok(checks.some(c => /Register plant under GOBARdhan/i.test(c)));
  assert.ok(!checks.some(c => /compression and transport payments in writing/i.test(c)));
  const todos = analysisViewModel(A).todo.items || [];
  assert.ok(todos.some(t => /Register plant under GOBARdhan/i.test(t.what)));
});
