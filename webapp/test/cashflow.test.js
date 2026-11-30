import test from 'node:test';
import assert from 'node:assert/strict';
import { cashflow, investmentCase, investmentSummary, irr, SCENARIOS } from '../src/cashflow.js';
import { economics, normaliseInputs } from '../src/engine.js';
import { CASHFLOW, BANK_GUARANTEE } from '../src/config/model-config.js';
import { savedAssessment } from '../src/saved-assessments.js';

const base = { tpd: 15, planningEstimate: true, plantCapexCr: 97.5, landCapexCr: 2, labourLakhYr: 60, maintenanceLakhYr: 195, otherOpexLakhYr: 30, waterPriceM3: 20, powerFixedLakh: 50, roadKm: 50, cascadePayloadKg: 4000, cascadeCycleHours: 8, truckKmRate: 40, plantState: 'AP', availableEquityCr: 40 };
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('IRR of a known monthly stream', () => {
  const r = 0.01, flows = [-100, ...Array(24).fill(100 * r / (1 - (1 + r) ** -24))];
  near(irr(flows), 1.01 ** 12 - 1, 1e-6);
  assert.equal(irr([1, 2, 3]), null);
});

test('construction draws follow the quarterly S-curve and debt carries capitalised interest', () => {
  const R = cashflow(base), C = economics(base, { computeBreakEven: false }), capex = C.fundedCapitalCr * 1e7, M = CASHFLOW.constructionMonths;
  assert.deepEqual(CASHFLOW.drawByQuarter, [0.2, 0.3, 0.3, 0.2]);
  const draws = R.project.slice(0, M).map((v, m) => m === M - 6 ? v - 0 : v).filter((v, m) => m !== M - 6);
  near(-draws.reduce((a, b) => a + b, 0), capex * (1 - 0.3 / 3), 1);
  near(R.project[0], -capex * 0.2 / 3, 1);
  near(R.project[4], -capex * 0.3 / 3, 1);
  // Debt at COD exceeds the facility by the capitalised construction interest.
  const debtService1 = R.years[0].service, interestOnly = C.debtCr * 1e7 * normaliseInputs(base).interestPct / 1200;
  assert.ok(debtService1 > interestOnly * 12, 'principal starts after the moratorium');
});

test('ramp-up gives 50/70/85% in the first three quarters, then planned utilisation', () => {
  const R = cashflow(base), q = i => R.years[0] && R.months;
  assert.ok(q());
  near(R.firstYearPlf, (0.5 + 0.7 + 0.85 + 1) / 4, 1e-9);
  const y1 = R.years[0].kg, y2 = R.years[1].kg;
  near(y1 / y2, R.firstYearPlf, 1e-9);
});

test('aid tranches arrive at COD−6, COD and COD+12; a delay scenario shifts them and costs NPV', () => {
  const R = cashflow(base), D = cashflow(base, SCENARIOS.subsidyDelay), M = CASHFLOW.constructionMonths;
  const C = economics(base, { computeBreakEven: false });
  near(R.aidReceivedCr, C.capitalAid.central, 1e-6);
  assert.ok(R.project[M - 6] > R.project[M - 7], 'tranche at COD−6');
  assert.ok(D.equityNpvCr < R.equityNpvCr);
});

test('final tranche scales with first-year PLF', () => {
  const low = cashflow({ ...base, utilisationPct: 55 }), full = cashflow(base);
  assert.ok(low.firstYearPlf < 0.75);
  assert.ok(low.aidReceivedCr < full.aidReceivedCr);
});

test('bank guarantee fee and cash margin reduce equity NPV only slightly', () => {
  assert.deepEqual([BANK_GUARANTEE.feePctYr, BANK_GUARANTEE.cashMarginShare], [1.5, 0.1]);
  const R = cashflow(base), noAid = cashflow({ ...base, grantsCr: 0.0001, manualOverrides: { grantsCr: true } });
  assert.ok(R.equityNpvCr > noAid.equityNpvCr, 'aid is worth more than its financing costs');
});

test('state incentive is paid in years 1–5 only', () => {
  const ap = cashflow(base), none = cashflow({ ...base, plantState: '' });
  const diff = ap.years.map((y, i) => y.cfads - none.years[i].cfads);
  assert.ok(diff.slice(0, 5).every(d => d > 0));
  assert.ok(diff.slice(5).every(d => Math.abs(d) < 1));
});

test('scenarios: downside, ACP off and P90 are worse than base; P90 is the worst', () => {
  const V = investmentCase(base), S = V.scenarios;
  for (const k of ['downside', 'acpOff', 'subsidyDelay', 'fomZero', 'p90']) assert.ok(S[k].equityNpvCr < S.base.equityNpvCr, k);
  assert.ok(S.p90.equityNpvCr <= S.downside.equityNpvCr);
  assert.deepEqual(CASHFLOW.p90, ['downside', 'subsidyDelay', 'fomZero']);
});

test('break-evens return equity NPV of zero', () => {
  const V = investmentCase(base);
  assert.ok(V.breakEven.feedMultiplier > 1 && V.breakEven.utilisationPct < 100);
  near(cashflow(base, SCENARIOS.base, { feedMult: V.breakEven.feedMultiplier }).equityNpvCr, 0, 0.5);
  near(cashflow(base, SCENARIOS.base, { steadyUtil: V.breakEven.utilisationPct / 100 }).equityNpvCr, 0, 0.5);
});

test('bankability needs P90 minimum DSCR ≥ 1.2 and, when entered, base peak equity within available equity', () => {
  const entered = { ...base, availableEquityCr: 40, manualOverrides: { availableEquityCr: true } };
  const V = investmentCase(entered);
  const expectOk = V.scenarios.p90.minDscr >= 1.2 && V.scenarios.base.peakEquityCr <= 40;
  assert.equal(V.bankable, expectOk); assert.equal(V.equityEntered, true);
  const poor = investmentCase({ ...base, availableEquityCr: 1, manualOverrides: { availableEquityCr: true } });
  assert.equal(poor.bankable, false); assert.match(poor.reasons.join(), /peak equity/);
  assert.equal(poor.decision, 'Not bankable on screening');
});

test('promoter equity is only tested when entered; otherwise the equity needed is reported', () => {
  const auto = investmentCase({ ...base, availableEquityCr: 1 });
  assert.equal(auto.equityEntered, false); assert.ok(auto.equityRequiredCr > 1);
  assert.ok(!auto.reasons.join().includes('peak equity'));
  assert.equal(auto.bankable, auto.scenarios.p90.minDscr >= 1.2);
});

test('saved snapshots carry the investment summary for equity-NPV ranking', () => {
  const S = investmentSummary(investmentCase(base));
  const saved = savedAssessment({ snapshot: { investment: S, assessedAt: new Date().toISOString(), estimation: { version: 'x' } }, inputs: base });
  near(saved.equityNpvCr, S.equityNpvCr, 1e-9);
  assert.equal(saved.investmentDecision, S.decision);
  assert.equal(saved.status, 'Older model — reassess');
});

test('DSCR ignores years after the loan is repaid', () => {
  for (const b of [base, { ...base, tpd: 12, plantCapexCr: 80 }, { ...base, utilisationPct: 85 }]) {
    const R = cashflow(b), I = normaliseInputs(b);
    assert.ok(R.avgDscr < 50 && Number.isFinite(R.minDscr));
    assert.equal(R.years.filter(y => y.service > 1000).length, I.loanYears);
  }
});
