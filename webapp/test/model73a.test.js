// screening-7.3a: price scheme, delivery payments, capex prior by feed mix, capital assistance and state incentive.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseInputs, needs, economics, capitalAid, routeCredits, crf } from '../src/engine.js';
import { deliveryCredit, transportPay } from '../src/delivery-model.js';
import { plantCapexPrior, estimateSite, ESTIMATION_VERSION } from '../src/estimation.js';
import { evaluateSite, routeEconomics } from '../src/assessment.js';
import { SCORE_MODEL_VERSION, SITE_WEIGHTS } from '../src/sitescore.js';
import { savedAssessment } from '../src/saved-assessments.js';
import { PRICE_SCHEMES, GLOBALS, toVerify } from '../src/config/model-config.js';

const close = (a, b, tol = 0.01, msg) => assert.ok(Math.abs(a - b) <= tol, msg || `${a} ≠ ${b} ± ${tol}`);
const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17 + i * .01, lon: 80 + i * .01, latest: { depth: 6 + i * .2, t: '2026-11-25' }, last_year: { depth: 5.5 + i * .2 }, age_days: 4 }));
const live = { place: { state: 'Andhra Pradesh', district: 'NTR' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * .6 }])) }, gw: { stations: wells, category: { category: 'safe', available_ham: 5000, draft_ham: 2500 } } };
const ring = [4, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34].map((d, i) => ({ d, type: 'cng', name: `O${i}`, operator: 'CGD' }));
const site = (tap, extra = {}) => ({ pt: [80.243, 16.887], score: 70, cng: { d: 4 }, cgs: { d: 30 }, tapoff: { d: tap }, cascadeOutlets: ring, cng50: 15, tapCluster: { radiusKm: 25, plants: 1, tpd: 10 }, ...extra });

test('versions are a 7.3 phase and weights are unchanged', () => {
  assert.match(SCORE_MODEL_VERSION, /^screening-(7\.3[a-z]|8\.\d(?:\.\d+)?|9\.\d(?:\.\d+)?)$/);
  assert.equal(ESTIMATION_VERSION, SCORE_MODEL_VERSION);
  assert.deepEqual(SITE_WEIGHTS, { economics: 30, offtake: 25, feedstock: 25, water: 12, power: 8 });
});

test('new constants carry value, unit, source, confidence and a valid status', () => {
  for (const k of ['price_schemes', 'default_price_scheme', 'compression_pay_inr_per_kg', 'transport_pay_bands', 'include_delivery_pay_in_base', 'central_capital_assistance', 'state_incentive', 'machinery_capex_share', 'capex_inr_cr_per_tpd']) {
    const g = GLOBALS[k];
    for (const f of ['value', 'unit', 'source', 'confidence', 'status']) assert.ok(g[f] != null, `${k}.${f}`);
    assert.ok(['verified', 'verify', 'estimated', 'confirmed_policy'].includes(g.status), k);
  }
  // Model 9.3.1: compression pay is Confirmed (policy) while the synchro circular is in force.
  assert.equal(GLOBALS.compression_pay_inr_per_kg.status, 'confirmed_policy');
  assert.ok(!toVerify().some(v => v.key === 'compression_pay_inr_per_kg'));
});

test('A1: ACP gives ₹98/kg gross at 15 TPD; GAIL scheme ≈ ₹69/kg', () => {
  close(needs({ tpd: 15 }).priceKg, 98.0, 0.1);
  close(needs({ tpd: 15, priceScheme: 'sync_gail' }).priceKg, 68.65, 0.2);
  close(PRICE_SCHEMES.acp_gobardhan.inrPerMmbtu * PRICE_SCHEMES.acp_gobardhan.mmbtuPerKg, PRICE_SCHEMES.acp_gobardhan.refInrPerKg, 0.1);
});

test('A1: old 7.2 default (2110 × 0.05237 = ₹110.5) migrates to ₹98 and is flagged', () => {
  const old = { priceMmbtu: 2110, energyMmbtuKg: 0.05237 };
  close(old.priceMmbtu * old.energyMmbtuKg, 110.5, 0.05);
  const I = normaliseInputs(old);
  close(needs(I).priceKg, 98.0, 0.1);
  assert.equal(I.priceBasisCorrected, true);
  assert.equal(normaliseInputs(I).priceBasisCorrected, true, 'flag survives re-normalisation');
  const manual = normaliseInputs({ ...old, manualOverrides: { energyMmbtuKg: true } });
  close(needs(manual).priceKg, 110.5, 0.05);
  assert.equal(manual.priceBasisCorrected, false);
});

test('A1: switching scheme updates derived values; explicit values are kept', () => {
  const acp = normaliseInputs({});
  const sync = normaliseInputs({ ...acp, priceScheme: 'sync_gail' });
  assert.equal(sync.priceMmbtu, 1478); assert.equal(sync.energyMmbtuKg, 0.04645);
  const back = normaliseInputs({ ...sync, priceScheme: 'acp_gobardhan' });
  assert.equal(back.priceMmbtu, 2110); assert.equal(back.energyMmbtuKg, 0.04645);
  assert.equal(normaliseInputs({ ...acp, priceMmbtu: 1793.5 }).priceMmbtu, 1793.5, 'sensitivity/compare value kept');
  assert.equal(normaliseInputs({ priceMmbtu: 9000 }).priceMmbtu, 9000);
  assert.equal(normaliseInputs({ ...acp, priceScheme: 'sync_gail', priceMmbtu: 2500, manualOverrides: { priceMmbtu: true } }).priceMmbtu, 2500);
});

test('A2: delivery credit by route and transport band', () => {
  assert.equal(deliveryCredit('cascade', 40), 8);
  assert.equal(deliveryCredit('cascade', 60), 9.5);
  assert.equal(deliveryCredit('cascade', 90), 10.5);
  assert.equal(deliveryCredit('trunk', 90), 2);
  assert.equal(deliveryCredit('cgd', 10), 2);
  assert.equal(transportPay(50), 0); assert.equal(transportPay(75), 1.5); assert.equal(transportPay(75.1), 2.5);
});

test('A2: each route carries its own credit; a user-entered credit overrides all routes', () => {
  const I = normaliseInputs({ deliveryMode: 'trunk', roadKm: 60 });
  assert.deepEqual([routeCredits(I).cascade, routeCredits(I).pipeline, I.deliveryCreditKg], [9.5, 2, 2]);
  const M = normaliseInputs({ deliveryMode: 'trunk', roadKm: 60, deliveryCreditKg: 1, manualOverrides: { deliveryCreditKg: true } });
  assert.deepEqual([routeCredits(M).cascade, routeCredits(M).pipeline], [1, 1]);
  const A = evaluateSite({ scoringModel: '8.5', tpd: 15 }, live, site(1.5));
  const R = Object.fromEntries(routeEconomics(A.inputs).map(r => [r.mode, r]));
  assert.equal(R.cascade.creditKg, deliveryCredit('cascade', A.inputs.roadKm));
  assert.equal(R.trunk.creditKg, 2); assert.equal(R.cgd.creditKg, 2);
});

test('A2: base margin includes the delivery credit; the downside excludes it', () => {
  // Model 9.1: credit delta measured on deliveryMode economics (no routeCost overlay).
  const A = evaluateSite({ scoringModel: '8.7', tpd: 15, deliveryMode: 'trunk', route: 'trunk' }, live, site(1.5));
  const I = { ...A.inputs, deliveryMode: 'trunk', route: 'trunk', routeCost: null };
  const C = economics(I, { computeBreakEven: false });
  const zero = economics({ ...I, deliveryCreditKg: 0, manualOverrides: { ...I.manualOverrides, deliveryCreditKg: true } }, { computeBreakEven: false });
  close(C.marginKg - zero.marginKg, C.deliveryCreditKg || 2, 0.05);
  assert.ok(C.downsideMargin < C.marginKg);
});

test('A2: with payments in the base case, the cascade credit (₹8) can outweigh a short trunk spur (₹2)', () => {
  const A = evaluateSite({ scoringModel: '8.5', tpd: 15 }, live, site(1.5));
  const R = Object.fromEntries(routeEconomics(A.inputs).map(r => [r.mode, r]));
  assert.ok(R.trunk.deliveryKg + R.trunk.creditKg < R.cascade.deliveryKg + R.cascade.creditKg, 'physical cost: spur is cheaper');
  assert.ok(R.cascade.creditKg - R.trunk.creditKg >= 6);
});

test('A3: capex prior is gas-share-weighted from the library', () => {
  close(plantCapexPrior({ tpd: 15, mix: { napier: 100 } }).value, 79.5, 1e-9);
  close(plantCapexPrior({ tpd: 15, mix: { napier: 75, press_mud: 25 } }).value, 15 * (0.75 * 5.3 + 0.25 * 5.3), 1e-9);
  close(plantCapexPrior({ tpd: 15, mix: { napier: 75, press_mud: 25 } }).value, 79.5, 1e-9);
  const E = estimateSite({ tpd: 15 }, live, site(1.5)), r = E.records.plantCapexCr;
  assert.equal(r.value, 79.5, 'Napier EPC Rs 5.3 cr/TPD (Model 8.7)'); close(r.low, 79.5 * 0.8, 0.05); close(r.high, 79.5 * 1.25, 0.05);
  close(E.inputs.maintenanceLakhYr, E.inputs.plantCapexCr * 2.5, 0.01, 'maintenance is 2.5% of EPC');
  close(E.inputs.machineryCapexCr, 79.5 * 0.1, 0.05);
  const user = estimateSite({ tpd: 15, plantCapexCr: 84, manualOverrides: { plantCapexCr: true }, estimationVersion: 'screening-7.2' }, live, site(1.5));
  assert.equal(user.inputs.plantCapexCr, 84, 'user override wins');
});

test('A4: central assistance with machinery, single COD+12 receipt, project cap and liquid-feed exclusion', () => {
  const a = capitalAid({ tpd: 15, mix: { napier: 100 }, machineryCapexCr: 9.75 }, 79.5, 1);
  close(a.mainAid, 18.75, 1e-9); close(a.machineryAid, 4.875, 1e-9); close(a.central, 23.625, 1e-9); close(a.centralReceived, 23.625, 1e-9);
  // Model 8.7: no PLF clawback — finalFactor stays 1.
  const p = capitalAid({ tpd: 15, mix: { napier: 100 }, machineryCapexCr: 9.75 }, 79.5, 0.5);
  close(p.finalFactor, 1, 1e-9); close(p.centralReceived, 23.625, 1e-9);
  assert.equal(capitalAid({ tpd: 20, mix: { napier: 100 }, machineryCapexCr: 13 }, 106, 1).central, 30);
  assert.equal(capitalAid({ tpd: 15, mix: { pome: 60, napier: 40 }, machineryCapexCr: 9.75 }, 79.5, 1).central, 0);
  assert.equal(capitalAid({ tpd: 15, mix: { pome: 40, napier: 60 }, machineryCapexCr: 9.75 }, 79.5, 1).central, 23.625);
  close(capitalAid({ tpd: 15 }, 79.5, 1).machineryCapexCr, 7.95, 1e-9, 'machinery prior = share of EPC when not entered');
  assert.deepEqual(a.tranches.map(t => t.monthFromCod), [12]);
  assert.deepEqual(capitalAid({ tpd: 15, subsidyDelayMonths: 24 }, 79.5, 1).tranches.map(t => t.monthFromCod), [12]);
  assert.equal(a.deductBeforeRecovery, true);
});

test('A4: state incentive by state, cap and minimum size', () => {
  close(capitalAid({ tpd: 15, plantState: 'AP' }, 100, 1).stateAnnual, Math.min(0.2 * 100, 1.0 * 15) / 5, 1e-9);
  assert.equal(capitalAid({ tpd: 15, plantState: 'AP' }, 100, 1).stateAnnual, 3);
  assert.equal(capitalAid({ tpd: 8, plantState: 'AP' }, 100, 1).stateAnnual, 0);
  assert.equal(capitalAid({ tpd: 15, plantState: 'TG' }, 100, 1).stateAnnual, 0, 'TG has no published CBG incentive');
  assert.equal(capitalAid({ tpd: 15, plantState: 'AP', stateIncentiveOn: false }, 100, 1).stateAnnual, 0, 'AP toggle off');
  assert.equal(capitalAid({ tpd: 15 }, 100, 1).stateAnnual, 0, 'unknown state counts nothing');
});

test('A4: state credit enters the base margin; central aid deducted before recovery', () => {
  const A = evaluateSite({ scoringModel: '8.7', tpd: 15, deliveryMode: 'trunk', route: 'trunk' }, live, site(1.5));
  const I = { ...A.inputs, deliveryMode: 'trunk', route: 'trunk', routeCost: null };
  const C = economics(I, { computeBreakEven: false });
  assert.equal(I.plantState, 'AP');
  const eq = C.capitalAid.stateAnnual * 1e7 * crf(I.interestPct / 100, I.years) / crf(I.interestPct / 100, 5);
  close(C.stateCreditKg, eq / C.annualKg, 1e-9);
  const tg = economics({ ...I, plantState: 'TG' }), none = economics({ ...I, plantState: '' });
  close(C.marginKg - none.marginKg, C.stateCreditKg, 1e-6);
  assert.equal(tg.marginKg, none.marginKg, 'TG incentive is 0');
  const noAid = economics({ ...I, grantsCr: 0, manualOverrides: { ...I.manualOverrides, grantsCr: true } });
  assert.ok(C.aidCr > 0, 'central aid present');
  assert.ok(C.costs.capital <= noAid.costs.capital + 1e-9, 'aid deducted from recoverable capital');
  assert.ok(C.dscr > noAid.dscr && C.peakEquityCr < noAid.peakEquityCr && C.debtCr < noAid.debtCr);
  assert.ok(C.bridgeInterestCr >= 0);
  assert.deepEqual(C.aidSchedule.map(t => t.monthFromCod), [12]);
  const grant = economics({ ...I, grantsCr: 10, manualOverrides: { ...I.manualOverrides, grantsCr: true } });
  assert.equal(grant.aidCr, 10); assert.equal(grant.aidSource, 'entered grant');
});

test('GA residual changes nothing in score, range, gates, constraints or verdict', () => {
  const a = evaluateSite({ scoringModel: '8.5', tpd: 15 }, live, site(1.5, { ga: { code: '5.06', residual_tpd: 0 } })), b = evaluateSite({ scoringModel: '8.5', tpd: 15 }, live, site(1.5, { ga: { code: '5.06', residual_tpd: 100 } }));
  assert.equal(a.score.score, b.score.score);
  assert.deepEqual(a.score.range, b.score.range);
  assert.deepEqual(a.score.gates, b.score.gates);
  assert.deepEqual(a.decision.constraints, b.decision.constraints);
  assert.equal(a.decision.title, b.decision.title);
});

test('same pin before/after 7.3a: lower margin; saved 7.2 snapshots show reassess', () => {
  const A = evaluateSite({ scoringModel: '8.5', tpd: 15 }, live, site(1.5));
  const legacy = { ...A.inputs, priceMmbtu: 2110, energyMmbtuKg: 0.05237, plantCapexCr: 45, maintenanceLakhYr: 90, deliveryCreditKg: 0, plantState: '',
    manualOverrides: { ...A.inputs.manualOverrides, priceMmbtu: true, energyMmbtuKg: true, plantCapexCr: true, maintenanceLakhYr: true, deliveryCreditKg: true } };
  const before = routeEconomics(normaliseInputs(legacy)), after = routeEconomics(A.inputs);
  for (const mode of ['cascade', 'cgd', 'trunk']) {
    const b = before.find(r => r.mode === mode).marginKg, a = after.find(r => r.mode === mode).marginKg;
    assert.ok(a < b, `${mode}: ${a} < ${b}`);
  }
  const saved = { inputs: A.inputs, snapshot: { assessedAt: new Date().toISOString(), estimation: { version: 'screening-7.2' }, score: 77 } };
  assert.equal(savedAssessment(saved).status, 'Older model — reassess');
  assert.equal(savedAssessment({ ...saved, snapshot: { ...saved.snapshot, estimation: { version: ESTIMATION_VERSION } } }, Date.now(), { expectedVersion: ESTIMATION_VERSION }).status, 'Current screening snapshot');
});

test('sensitivity adds an "ACP not active" row at the synchronisation price', () => {
  const A = evaluateSite({ scoringModel: '8.5', tpd: 15 }, live, site(1.5), null, { withSensitivity: true });
  const row = A.sensitivity.rows.find(r => r.path === 'priceScheme');
  assert.ok(row, 'row present');
  close(row.low, 68.65, 0.1); close(row.high, 98.0, 0.1);
  assert.ok(row.marginLow < A.economics.marginKg - 15);
});
