/**
 * Model 8.7.1 cash-flow-only: line escalation, ACP price path, negative IRR label, Year-3 CFADS.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cashflow, formatIrr, irr, investmentCase, SCENARIOS } from '../src/cashflow.js';
import { CASHFLOW } from '../src/config/model-config.js';
import { investmentHTML } from '../src/summary-ui.js';

const base = {
  tpd: 15, utilisationPct: 90, napierRatio: 28.6, planningEstimate: true,
  plantCapexCr: 79.5, landCapexCr: 0, labourLakhYr: 60, maintenanceLakhYr: 198.75,
  otherOpexLakhYr: 30, waterPriceM3: 20, powerFixedLakh: 50, plantState: 'AP',
  deliveryMode: 'trunk', availableEquityCr: 40,
};

test('8.7.1 cashflow config has line escalation and ACP price path', () => {
  assert.equal(CASHFLOW.priceEscalationAfterAcpPct, 3);
  assert.equal(CASHFLOW.acpFixedUntil, '2036-03-31');
  assert.equal(CASHFLOW.codAssumed, '2028-04-01');
  assert.equal(CASHFLOW.escalation.labour, 5);
  assert.equal(CASHFLOW.escalation.admin, 5);
  assert.equal(CASHFLOW.escalation.napier, 3);
  assert.equal(CASHFLOW.escalation.power, 3);
  assert.equal(CASHFLOW.escalation.chemicals, 3);
  assert.equal(CASHFLOW.escalation.repairs, 3);
  assert.equal(CASHFLOW.escalation.water, 3);
});

test('8.7.1 formatIrr: null / floor → Negative (equity not recovered)', () => {
  assert.equal(formatIrr(null), 'Negative (equity not recovered)');
  assert.equal(formatIrr(undefined), 'Negative (equity not recovered)');
  assert.equal(formatIrr((1 - 0.0999) ** 12 - 1), 'Negative (equity not recovered)');
  assert.equal(formatIrr(0.201), '20.1%');
  assert.equal(irr([1, 2, 3]), null);
  assert.equal(formatIrr(irr([1, 2, 3])), 'Negative (equity not recovered)');
});

test('8.7.1 base run exposes Year-3 CFADS vs debt service', () => {
  const R = cashflow(base);
  assert.ok(R.ok);
  assert.ok(Number.isFinite(R.year3CfadsCr), `year3Cfads ${R.year3CfadsCr}`);
  assert.ok(Number.isFinite(R.year3DebtServiceCr), `year3Debt ${R.year3DebtServiceCr}`);
  assert.ok(R.year3DebtServiceCr > 0);
  const html = investmentHTML(investmentCase(base));
  assert.match(html, /Year-3 CFADS ₹[\d.]+ cr vs debt service ₹[\d.]+ cr/);
  assert.match(html, /Negative \(equity not recovered\)|[\d.]+%/);
});

test('8.7.1 investment HTML uses formatIrr for missing IRR', () => {
  // Stress/downside on a weak case often has null IRR — HTML must not show blank.
  const V = investmentCase({ ...base, utilisationPct: 40, plantCapexCr: 200 });
  const html = investmentHTML(V);
  if (V.scenarios.base?.equityIrr == null) {
    assert.match(html, /Negative \(equity not recovered\)/);
  }
  assert.doesNotMatch(html, /−70\.|−71\./);
});

test('8.7.1 gas price stays flat through Mar 2036 then rises', () => {
  // Ops month 1 = Apr 2028. Year 8 = Apr 2035–Mar 2036 (still flat ACP); year 9 = Apr 2036–Mar 2037 (+3%).
  // With flat price, opex escalation alone would keep CFADS falling; a year-9 uptick implies the ACP step-up.
  const R = cashflow(base);
  assert.ok(R.ok);
  assert.ok(R.years.length >= 10, `years ${R.years.length}`);
  const y7 = R.years[6].cfads, y8 = R.years[7].cfads, y9 = R.years[8].cfads, y10 = R.years[9].cfads;
  assert.ok(y8 < y7, `pre-step CFADS should keep falling under opex escalation: y7 ${y7} y8 ${y8}`);
  assert.ok(y9 > y8, `year-9 CFADS should rise after ACP +3%: y8 ${y8} y9 ${y9}`);
  assert.ok(y10 > y9, `year-10 CFADS should keep rising with price: y9 ${y9} y10 ${y10}`);
});
