import test from 'node:test';
import assert from 'node:assert/strict';
import { economicsFactors, offtakeFactors, feedstockFactors85, powerFactors85, siteScore, SCORE_MODEL_VERSION, PART_NAMES } from '../src/sitescore.js';
import { ESTIMATION_VERSION } from '../src/estimation.js';
import { MODEL_85_VERSION, DEFAULT_SCORING_MODEL, normaliseScoringModel, activeModelVersion } from '../src/config/scoring-mode.js';
import { evaluateSite } from '../src/assessment.js';
import { SITE_SCORE_WEIGHTS } from '../src/config/model-config.js';

const wells = Array.from({ length: 8 }, (_, i) => ({
  name: `W${i}`, d: i + 1, lat: 16.88, lon: 80.25,
  latest: { depth: 7.5, t: '2026-11-25' }, deepest: { depth: 9.2 }, dry_est: 9.0,
  monthly: Array.from({ length: 8 }, () => ({ depth: 8 })),
  last_year: { depth: 7.0 }, age_days: 4,
}));
const live = {
  place: { state: 'Andhra Pradesh', district: 'NTR' },
  land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])) },
  gw: { stations: wells, category: { category: 'safe' } },
};
const nearAnalysis = (tap = 0.8) => ({
  pt: [80.249547, 16.883371], score: 80,
  cng: { d: 9.6 }, mother: { d: 15 }, cgs: { d: 40 },
  tapoff: { d: tap, f: { properties: { status: 'planned', name: 'MLV-7', id: 'MLV-7' } } },
  cng50: 4, ga: { code: '5.06', residual_tpd: 27.83 },
  tapCluster: { radiusKm: 25, plants: 1, tpd: 12 },
  cascadeOutlets: Array.from({ length: 6 }, (_, i) => ({ d: 10 + i * 5, type: 'cng', name: `O${i}`, operator: 'Megha', absorptionKgDay: 800 })),
});

test('8.5 model version aliases and part names', () => {
  assert.equal(SCORE_MODEL_VERSION, 'screening-8.8.1');
  assert.equal(ESTIMATION_VERSION, 'screening-8.8.1');
  assert.equal(MODEL_85_VERSION, '8.8.1');
  assert.equal(DEFAULT_SCORING_MODEL, '8.8.1');
  assert.equal(normaliseScoringModel('8.4'), '8.8.1');
  assert.equal(activeModelVersion('8.1'), '8.8.1');
  assert.equal(PART_NAMES.economics, 'Location cost');
  assert.equal(SITE_SCORE_WEIGHTS.economics, 30);
});

test('8.5 Location cost: five ₹/kg factors, no margin factors', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, nearAnalysis(0.8), null, {});
  const factors = A.score.parts.economics.factors;
  assert.equal(factors.length, 5);
  assert.ok(factors.every(f => /₹\/kg|FOM credit/i.test(f.label) || /feedstock|Delivery|Power|Site works|FOM/i.test(f.label)));
  assert.ok(!factors.some(f => /margin/i.test(f.label)));
  const labels = factors.map(f => f.label);
  assert.ok(labels.some(l => /feedstock/i.test(l)));
  assert.ok(labels.some(l => /Delivery/i.test(l)));
  assert.ok(labels.some(l => /Power/i.test(l)));
  assert.ok(labels.some(l => /Site works/i.test(l)));
  assert.ok(labels.some(l => /FOM/i.test(l)));
});

test('8.5 offtake: three factors; status does not change distance score', () => {
  for (const status of ['planned', 'commissioned', 'under construction', 'unknown']) {
    const factors = offtakeFactors({
      scoringModel: '8.5', tpd: 15,
      analysis: {
        tapoff: { d: 0.8, f: { properties: { status } } },
        cgs: { d: 50 },
        tapCluster: { plants: 1, tpd: 12 },
        ga: { code: '5.06', residual_tpd: 27.83 },
      },
      estimates: { inputs: { cascadePlan: { outletsUsed: 4, weightedKm: 40, shortfallPct: 0 } } },
    }, { best: { mode: 'trunk' } });
    assert.equal(factors.length, 3, status);
    assert.deepEqual(factors.map(f => f.label), ['Injection distance', 'Route feasible', 'Capacity headroom']);
    const inj = factors.find(f => f.label === 'Injection distance');
    assert.ok(inj.value >= 0.99, `${status} inj ${inj.value}`);
  }
});

test('8.5 offtake: no injection → distance uses cascade weighted km', () => {
  const factors = offtakeFactors({
    scoringModel: '8.5', tpd: 15,
    analysis: { tapoff: { d: 60 }, cgs: { d: 80 }, tapCluster: { plants: 0, tpd: 0 }, ga: { residual_tpd: 5 } },
    estimates: { inputs: { cascadePlan: { outletsUsed: 8, weightedKm: 25, shortfallPct: 0 } } },
  }, { best: { mode: 'cascade' } });
  assert.equal(factors.length, 3);
  const inj = factors.find(f => f.label === 'Injection distance');
  assert.match(inj.basis, /cascade/i);
  assert.ok(inj.value > 0.7, `cascade 25 km score ${inj.value}`);
});

test('8.5 feedstock factors: coverage / irrigation / yield / haul / competition', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, nearAnalysis(0.8), null, {});
  const labels = A.score.parts.feedstock.factors.map(f => f.label);
  assert.ok(labels.some(l => /coverage/i.test(l)));
  assert.ok(labels.some(l => /Irrigation/i.test(l)));
  assert.ok(labels.some(l => /yield/i.test(l)));
  assert.ok(labels.some(l => /haul/i.test(l)));
  assert.ok(labels.some(l => /Competition/i.test(l)));
  assert.ok(!labels.some(l => /₹\/t|affordability/i.test(l)), 'delivered ₹/t must not be in feedstock part');
});

test('8.5 power: route km + voltage suitability', () => {
  const pf = powerFactors85({ tpd: 15, contractedKva: 1950 }, {
    power: { lead: { d: 2, name: 'SS', voltageKv: 33 }, status: 'modelled' },
  });
  assert.equal(pf.length, 2);
  assert.ok(pf[0].value > 0.8, `2 km score ${pf[0].value}`);
  assert.equal(pf[1].value, 1);
});

test('8.5 pin A near MLV-7 scores and stays FEASIBLE WITH CONDITIONS or better', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, nearAnalysis(0.8), null, {});
  assert.ok(Number.isFinite(A.score.score), 'score finite');
  assert.ok(A.score.score >= 40 && A.score.score <= 95, `score ${A.score.score}`);
  assert.ok(['FEASIBLE', 'FEASIBLE WITH CONDITIONS'].includes(A.decision.feasibility.outcome), A.decision.feasibility.outcome);
  assert.equal(A.score.modelVersion, '8.8.1');
});

test('8.5 TPD change recalculates location cost', () => {
  const a = evaluateSite({ tpd: 10, scoringModel: '8.5' }, live, nearAnalysis(0.8), null, {});
  const b = evaluateSite({ tpd: 20, scoringModel: '8.5' }, live, nearAnalysis(0.8), null, {});
  const feedA = a.score.parts.economics.factors.find(f => /feedstock/i.test(f.label));
  const feedB = b.score.parts.economics.factors.find(f => /feedstock/i.test(f.label));
  // Coverage and haul shift with TPD → feedstock ₹/kg and/or score move.
  assert.ok(a.score.score !== b.score.score || feedA.value !== feedB.value || a.estimate.procurement.selected.coverage !== b.estimate.procurement.selected.coverage);
});
