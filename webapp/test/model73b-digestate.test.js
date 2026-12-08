import test from 'node:test';
import assert from 'node:assert/strict';
import { economics, digestateBalance, normaliseInputs, supplyPlan, delivery } from '../src/engine.js';
import { constraints } from '../src/sitescore.js';
import { DOWNSIDE, DISPOSAL_INR_T, FOM_MARKET, DIGESTATE_MASS, DOWNSIDE_TEXT } from '../src/config/model-config.js';

const base = { tpd: 15, scoringModel: '7.3l', planningEstimate: true, plantCapexCr: 97.5, labourLakhYr: 60, maintenanceLakhYr: 195, otherOpexLakhYr: 30, waterPriceM3: 20, powerFixedLakh: 50 };
const approx = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test('digestate mass uses per-feed factors and FOM demand uses the configured market', () => {
  assert.deepEqual([DIGESTATE_MASS.default, DIGESTATE_MASS.napier, DIGESTATE_MASS.cattle_dung], [0.6, 0.55, 0.8]);
  const I = normaliseInputs({ ...base, fomAgriAcres: 100000 }), F = supplyPlan(I), G = digestateBalance(I, F, 1);
  const expected = F.feeds.reduce((s, f) => s + f.netT * (DIGESTATE_MASS[f.id] ?? DIGESTATE_MASS.default), 0);
  approx(G.digestateT, expected);
  approx(G.potentialFomT, expected * FOM_MARKET.solidsRecovery);
  approx(G.fomDemandT, 100000 * FOM_MARKET.tPerAcreYr * FOM_MARKET.uptakeShare);
  approx(G.coverage, G.fomDemandT / G.potentialFomT);
});

test('unknown cropland leaves coverage unresolved with no disposal cost', () => {
  const C = economics({ ...base, fomAgriAcres: 0, manualOverrides: { fomAgriAcres: true } });
  assert.equal(C.digestate.coverage, null); assert.equal(C.costs.digestateDisposal, null);
});

test('coverage 0.5 adds the disposal cost to the base margin and a material constraint', () => {
  const I = normaliseInputs(base), F = supplyPlan(I), u = I.utilisationPct / 100;
  const pot = digestateBalance({ ...I, fomAgriAcres: 1 }, F, u).potentialFomT;
  const acres = 0.5 * pot / (FOM_MARKET.tPerAcreYr * FOM_MARKET.uptakeShare);
  const half = economics({ ...base, fomAgriAcres: acres }), full = economics({ ...base, fomAgriAcres: acres * 2.5 });
  approx(half.digestate.coverage, 0.5, 1e-9);
  approx(half.costs.digestateDisposal, 0.5 * pot * DISPOSAL_INR_T / half.annualKg, 1e-9);
  assert.equal(full.costs.digestateDisposal, null);
  // Half has disposal cost and half the FOM income of full; margin gap is not disposal alone.
  assert.ok(full.marginKg > half.marginKg);
  const c = constraints({ gates: [] }, { economics: half });
  assert.ok(c.some(x => x.kind === 'digestate' && x.severity === 'material'));
  assert.ok(!constraints({ gates: [] }, { economics: full }).some(x => x.kind === 'digestate' && x.severity === 'material'));
});

test('downside adds yield and pipeline-delay stress and is lower than the 7.3a formula', () => {
  for (const deliveryMode of ['cascade', 'trunk']) {
    const C = economics({ ...base, deliveryMode, fomAgriAcres: 1e6, roadKm: 150, cascadePayloadKg: 4000, pipelineKm: 5, truckKmRate: 40, pipelineRateLakhKm: 60, injectionSkidLakh: 300 });
    const k = C.downside.shockScale, old = C.downside.allowPriceKg * 0.9 - (C.costKg + C.costs.feedstock * 0.2 + C.costs.power * 0.2) - C.deliveryCreditKg;
    assert.ok(k > 0 && k < 1, 'RSS scale');
    assert.ok(C.downsideMargin > old, 'RSS combination is milder than stacking every shock at full size: ' + deliveryMode);
    assert.ok(C.downside.yieldPenaltyKg > 0);
    const netManure = (C.digestate?.fomNetAnnual || 0) / C.annualKg;
    approx(C.downsideMargin, C.downside.allowPriceKg * (1 + DOWNSIDE.price * k) + netManure - (C.costKg + C.costs.feedstock * DOWNSIDE.feed * k + C.costs.power * DOWNSIDE.power * k) - C.downside.creditKg - C.downside.yieldPenaltyKg * k - C.downside.lostCreditKg - C.downside.pipelineDelayKg, 1e-9);
  }
});

test('cascade is unaffected by the pipeline delay; pipeline pays the gross cascade gap for the delay months', () => {
  const route = { ...base, roadKm: 150, cascadePayloadKg: 4000, cascadeCycleHours: 8, pipelineKm: 5, truckKmRate: 40, pipelineRateLakhKm: 60, injectionSkidLakh: 300 };
  assert.equal(economics({ ...route, deliveryMode: 'cascade' }).downside.pipelineDelayKg, 0);
  const I = normaliseInputs({ ...route, deliveryMode: 'trunk' }), D = delivery(I), P = economics(I);
  const gap = (D.cascade + D.credit.cascade) - (D.pipeline + D.credit.pipeline);
  assert.ok(gap > 0);
  approx(P.downside.pipelineDelayKg, gap * DOWNSIDE.pipelineDelayMonths / 12 / I.years, 1e-9);
  assert.match(DOWNSIDE_TEXT, /load factor −10 pts, pipeline 6 months late/);
});
