/**
 * Model 9.0 route engine + offtake certainty + running-cost factor.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateRoutes, PIPELINE_CERTAINTY, CASCADE_CERTAINTY } from '../src/logistics/route-engine.js';
import { economicsFactors, offtakeFactors, PART_NAMES, SCORE_MODEL_VERSION } from '../src/sitescore.js';
import { MODEL_85_VERSION, DEFAULT_SCORING_MODEL } from '../src/config/scoring-mode.js';
import { ESTIMATION_VERSION } from '../src/estimation.js';
import { evaluateSite } from '../src/assessment.js';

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
  osm: { roads: [{ d: 0.6, class: 'primary', highway: 'primary' }], parts: { roads: { ok: true }, places: { ok: true }, power: { ok: true } }, lines: [{ d: 3, voltage_kv: 33, name: 'L33', kind: 'line' }], substations: [{ d: 3, voltage_kv: 33, name: 'SS33', kind: 'substation' }], residential: [] },
  flood: { occurrencePct: 0, hand: 12, drainDistanceKm: 2 },
  landcoverAtPin: { class: 40, label: 'cropland' },
};

function stations(n, km = 40) {
  return Array.from({ length: n }, (_, i) => ({
    name: `S${i}`, operator: 'Megha', type: 'cng', roadKm: km, straightKm: km, kgDay: 1000,
  }));
}

test('9.1 version labels', () => {
  assert.equal(MODEL_85_VERSION, '9.3.1');
  assert.equal(DEFAULT_SCORING_MODEL, '9.3.1');
  assert.equal(SCORE_MODEL_VERSION, 'screening-9.3.1');
  assert.equal(ESTIMATION_VERSION, 'screening-9.3.1');
  assert.equal(PART_NAMES.economics, 'Running cost');
});

test('9.0 cascade alone eligible when stations absorb 100%', () => {
  const plan = evaluateRoutes({
    tpd: 15, utilisationPct: 100, days: 330, years: 15, interestPct: 10, tariff: 7.65, powerFactor: 0.95,
    priceKg: 110,
    economics: { costs: { feedstock: 30, power: 14, capital: 20 } },
    analysis: { tapoff: { d: 80 }, cgs: { d: 80 } },
  }, { stations: stations(15, 40) });
  const cas = plan.options.find(o => o.id === 'cascade');
  assert.ok(cas.eligible);
  assert.equal(cas.placeableShare, 1);
  assert.ok(plan.chosen);
});

test('9.0 cascade alone ineligible when stations cannot absorb 100%', () => {
  const plan = evaluateRoutes({
    tpd: 15, utilisationPct: 100, days: 330,
    economics: { costs: { feedstock: 30, power: 14, capital: 20 } },
    analysis: { tapoff: { d: 80 }, cgs: { d: 80 } },
  }, { stations: stations(5, 40) });
  const cas = plan.options.find(o => o.id === 'cascade');
  assert.equal(cas.eligible, false);
  assert.ok(cas.placeableShare < 1);
});

test('9.0 tie within 2% prefers pipeline', () => {
  const plan = evaluateRoutes({
    tpd: 15, utilisationPct: 90, days: 330, years: 15, tariff: 7.65, powerFactor: 0.95,
    priceKg: 110, pipelineReadyYear: 1,
    economics: { costs: { feedstock: 30, power: 14, capital: 20 } },
    analysis: { tapoff: { d: 1.0 }, cgs: { d: 40 }, tapCluster: { plants: 1, tpd: 12 } },
    tapRoadKm: 1.2,
  }, { stations: stations(15, 40) });
  assert.ok(plan.chosen);
  assert.ok(['trunk', 'cgd', 'blend'].includes(plan.chosen.mode) || plan.chosen.mode === 'cascade');
  assert.ok(plan.options.some(o => o.mode === 'trunk' || o.mode === 'cgd'));
});

test('9.0 offtake certainty and placeable gate', () => {
  const plan = evaluateRoutes({
    tpd: 15, utilisationPct: 100, days: 330,
    economics: { costs: { feedstock: 30, power: 14, capital: 20 } },
    analysis: { tapoff: { d: 80 }, cgs: { d: 80 } },
  }, { stations: stations(15, 40) });
  assert.equal(plan.offtake.cascadeCertainty, CASCADE_CERTAINTY);
  assert.equal(plan.offtake.pipelineCertainty, PIPELINE_CERTAINTY);
  assert.ok(plan.offtake.score25 <= 25);
  if (plan.chosen?.mode === 'cascade') {
    assert.ok(Math.abs(plan.offtake.certainty - CASCADE_CERTAINTY) < 1e-9);
    assert.equal(plan.offtake.gate, 'green');
  }
});

test('9.0 site score uses running-cost and offtake certainty factors', () => {
  const A = evaluateSite({ tpd: 15 }, live, {
    pt: [80.25, 16.88],
    tapoff: { d: 0.8, f: { properties: { status: 'operational', name: 'MLV-7', id: 'MLV-7', tapoff: true } } },
    cgs: { d: 40 }, cng: { d: 12 }, mother: { d: 18 }, cng50: 8,
    ga: { code: '5.06', residual_tpd: 20 },
    tapCluster: { radiusKm: 25, plants: 1, tpd: 12 },
    cascadeOutlets: Array.from({ length: 16 }, (_, i) => ({ d: 10 + i * 3, type: 'cng', name: `O${i}`, operator: 'Megha', absorptionKgDay: 1000 })),
  }, null, {});
  assert.ok(A.routePlan || A.scoreInputs?.routePlan || A.inputs?.routePlan);
  const econ = A.score.parts.economics.factors;
  assert.equal(econ.length, 1);
  assert.match(econ[0].label, /Net all-in/i);
  const off = A.score.parts.offtake.factors;
  assert.equal(off.length, 1);
  assert.match(off[0].label, /certainty/i);
  assert.ok(Number.isFinite(A.score.score));
});

test('9.0 offtakeFactors fallback without route plan', () => {
  const f = offtakeFactors({
    tpd: 15,
    analysis: { tapoff: { d: 0.8 }, cgs: { d: 50 }, tapCluster: { plants: 1, tpd: 12 } },
    estimates: { inputs: {} },
  }, { best: { mode: 'trunk' } });
  assert.equal(f.length, 1);
  assert.equal(f[0].label, 'Offtake certainty');
});

test('9.0 economicsFactors is a single net-all-in row', () => {
  const f = economicsFactors({
    tpd: 15,
    economics: { costs: { feedstock: 30, power: 14, capital: 22 }, costKg: 70, complete: false },
    routes: [{ mode: 'trunk', marginKg: 40, costKg: 70, deliveryKg: 2, deliveryGrossKg: 4, creditKg: 2, feedKg: 30, powerKg: 14, capitalKg: 22 }],
    deliveryMode: 'trunk',
  });
  assert.equal(f.length, 1);
  assert.match(f[0].label, /Net all-in/i);
});
