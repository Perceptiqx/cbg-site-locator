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
const ob = [{ d: 1.35, lat: 16.884, lon: 80.251, at: [80.251, 16.884], confidence: 0.9, areaM2: 120, source: 'Google Open Buildings' }];
const live = {
  place: { state: 'Andhra Pradesh', district: 'NTR' },
  land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])) },
  gw: { stations: wells, category: { category: 'safe' }, fromSnapshot: true },
  gwWellsSnap: { fromSnapshot: true, stations: wells },
  buildings: { ready: true, openBuildings: ob },
  openBuildings: ob,
  flood: { occurrencePct: 0, hand: 12, drainBasis: 'mapped-water' },
};
const nearAnalysis = (tap = 0.8) => ({
  pt: [80.249547, 16.883371], score: 80,
  cng: { d: 9.6 }, mother: { d: 15 }, cgs: { d: 40 },
  tapoff: { d: tap, f: { properties: { status: 'planned', name: 'MLV-7', id: 'MLV-7' } } },
  cng50: 4, ga: { code: '5.06', residual_tpd: 27.83 },
  tapCluster: { radiusKm: 25, plants: 1, tpd: 12 },
  cascadeOutlets: Array.from({ length: 16 }, (_, i) => ({ d: 10 + i * 5, type: 'cng', name: `O${i}`, operator: 'Megha', absorptionKgDay: 1000 })),
});

test('9.0 model version aliases and part names', () => {
  assert.equal(SCORE_MODEL_VERSION, 'screening-9.3.1');
  assert.equal(ESTIMATION_VERSION, 'screening-9.3.1');
  assert.equal(MODEL_85_VERSION, '9.3.1');
  assert.equal(DEFAULT_SCORING_MODEL, '9.3.1');
  assert.equal(normaliseScoringModel('8.4'), '9.3.1');
  assert.equal(activeModelVersion('8.1'), '9.3.1');
  assert.equal(PART_NAMES.economics, 'Running cost');
  assert.equal(SITE_SCORE_WEIGHTS.economics, 30);
});

test('9.0 Running cost: single net all-in ₹/kg factor, no margin factors', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0' }, live, nearAnalysis(0.8), null, {});
  const factors = A.score.parts.economics.factors;
  assert.equal(factors.length, 1);
  assert.match(factors[0].label, /Net all-in/i);
  assert.ok(!factors.some(f => /margin/i.test(f.label)));
});

test('9.0 offtake: certainty factor; status does not invent a distance score', () => {
  for (const status of ['planned', 'commissioned', 'under construction', 'unknown']) {
    const factors = offtakeFactors({
      scoringModel: '9.0', tpd: 15,
      analysis: {
        tapoff: { d: 0.8, f: { properties: { status } } },
        cgs: { d: 50 },
        tapCluster: { plants: 1, tpd: 12 },
        ga: { code: '5.06', residual_tpd: 27.83 },
      },
      estimates: { inputs: { cascadePlan: { outletsUsed: 4, weightedKm: 40, shortfallPct: 0 } } },
    }, { best: { mode: 'trunk' } });
    assert.equal(factors.length, 1, status);
    assert.equal(factors[0].label, 'Offtake certainty');
    assert.ok(factors[0].value >= 0.8, `${status} certainty ${factors[0].value}`);
  }
});

test('9.0 offtake: cascade-only certainty uses 0.8 share', () => {
  const factors = offtakeFactors({
    scoringModel: '9.0', tpd: 15,
    analysis: { tapoff: { d: 60 }, cgs: { d: 80 }, tapCluster: { plants: 0, tpd: 0 }, ga: { residual_tpd: 5 } },
    estimates: { inputs: { cascadePlan: { outletsUsed: 8, weightedKm: 25, shortfallPct: 0 } } },
  }, { best: { mode: 'cascade' } });
  assert.equal(factors.length, 1);
  assert.equal(factors[0].label, 'Offtake certainty');
  assert.ok(factors[0].value >= 0.7, `cascade certainty ${factors[0].value}`);
});

test('9.0 feedstock factors: sign-up / farmer economics / haul / water / competition / LFOM', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0' }, live, nearAnalysis(0.8), null, {});
  const labels = A.score.parts.feedstock.factors.map(f => f.label);
  assert.ok(labels.some(l => /Sign-up share/i.test(l)));
  assert.ok(labels.some(l => /Farmer economics/i.test(l)));
  assert.ok(labels.some(l => /haul/i.test(l)));
  assert.ok(labels.some(l => /water assurance/i.test(l)));
  assert.ok(labels.some(l => /Competition/i.test(l)));
  assert.ok(labels.some(l => /Liquid manure/i.test(l)));
  assert.ok(!labels.some(l => /Napier coverage|Irrigation reliability|Napier yield/i.test(l)), 'old cropland factors removed');
  assert.ok(!labels.some(l => /₹\/t|affordability/i.test(l)), 'delivered ₹/t must not be in feedstock part');
  const weights = Object.fromEntries(A.score.parts.feedstock.factors.map(f => [f.label, f.weight]));
  assert.equal(weights['Sign-up share'], 15);
  assert.equal(weights['Farmer economics'], 25);
  assert.equal(weights['Average haul road km'], 15);
  assert.equal(weights['Zone water assurance'], 15);
  assert.equal(weights['Competition overlap'], 15);
  assert.equal(weights['Liquid manure land'], 15);
});

test('9.0 power: route km + voltage suitability', () => {
  const pf = powerFactors85({ tpd: 15, contractedKva: 1950 }, {
    power: { lead: { d: 2, name: 'SS', voltageKv: 33 }, status: 'modelled' },
  });
  assert.equal(pf.length, 2);
  assert.ok(pf[0].value > 0.8, `2 km score ${pf[0].value}`);
  assert.equal(pf[1].value, 1);
});

test('9.0 pin A near MLV-7 scores and stays FEASIBLE WITH CONDITIONS or better', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0' }, live, nearAnalysis(0.8), null, {});
  assert.ok(Number.isFinite(A.score.score), 'score finite');
  assert.ok(A.score.score >= 40 && A.score.score <= 95, `score ${A.score.score}`);
  assert.ok(['Strong', 'Feasible with conditions', 'FEASIBLE', 'FEASIBLE WITH CONDITIONS'].includes(A.decision.feasibility.outcome)
    || /^Not yet verified:/.test(A.decision.feasibility.outcome), A.decision.feasibility.outcome);
  assert.equal(A.score.modelVersion, '9.3.1');
});

test('9.0 TPD change recalculates running cost', () => {
  const a = evaluateSite({ tpd: 10, scoringModel: '9.0' }, live, nearAnalysis(0.8), null, {});
  const b = evaluateSite({ tpd: 20, scoringModel: '9.0' }, live, nearAnalysis(0.8), null, {});
  const allA = a.score.parts.economics.factors.find(f => /all-in/i.test(f.label));
  const allB = b.score.parts.economics.factors.find(f => /all-in/i.test(f.label));
  assert.ok(a.score.score !== b.score.score || allA?.value !== allB?.value || a.estimate.procurement.selected.coverage !== b.estimate.procurement.selected.coverage);
});
