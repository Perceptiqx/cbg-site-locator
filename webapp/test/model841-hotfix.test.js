import test from 'node:test';
import assert from 'node:assert/strict';
import { interimFraction } from '../src/engine.js';
import { offtakeFactors, economicsFactors, ECONOMICS_SCALE } from '../src/sitescore.js';
import { evaluateSite } from '../src/assessment.js';
import { firstScreenMetricsHTML, decisionBriefHTML, briefMarkdown } from '../src/summary-ui.js';
import { GLOBALS } from '../src/config/model-config.js';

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
  cascadeOutlets: Array.from({ length: 6 }, (_, i) => ({ d: 10 + i * 5, type: 'cng', name: `O${i}`, operator: 'Megha', absorptionKgDay: 800 })),
});

test('8.7 interimDays stay 0 when tap is nearby', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.7' }, live, nearAnalysis(0.8), null, {});
  assert.equal(A.inputs.interimDays, 0);
  assert.equal(A.inputs.deliveryMode, 'trunk');
});

test('8.7 nearby tap uses trunk basis (no interim route)', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.7' }, live, nearAnalysis(0.8), null, {});
  assert.equal(A.inputs.deliveryMode, 'trunk');
  const routes = Object.fromEntries((A.score?.strategy?.routes || []).map(r => [r.mode, r]));
  assert.ok(routes.trunk, 'trunk route present');
  assert.ok(!routes.interim, 'interim route removed in 8.7');
});

test('9.0 offtake: 0.8 km tap-off any status → high certainty (no status penalty)', () => {
  for (const status of ['planned', 'commissioned', 'under construction', 'unknown']) {
    const factors = offtakeFactors({
      scoringModel: '9.0', tpd: 15,
      analysis: {
        tapoff: { d: 0.8, f: { properties: { status } } },
        cgs: { d: 50 },
        tapCluster: { plants: 1, tpd: 12 },
        ga: { residual_tpd: 27 },
      },
      estimates: { inputs: { cascadePlan: { outletsUsed: 4, weightedKm: 82, shortfallPct: 0 } } },
    }, { best: { mode: 'trunk' } });
    assert.equal(factors.length, 1, status);
    assert.deepEqual(factors.map(f => f.label), ['Offtake certainty']);
    const inj = factors.find(f => f.label === 'Offtake certainty');
    assert.equal(inj.weight, 100, status);
    assert.ok(inj.value >= 0.8, `${status} offtake ${inj.value}`);
  }
});

test('9.0 offtake: no injection in reach → cascade certainty 0.8', () => {
  const factors = offtakeFactors({
    scoringModel: '9.0', tpd: 15,
    analysis: { tapoff: { d: 60 }, cgs: { d: 80 }, tapCluster: { plants: 0, tpd: 0 }, ga: { residual_tpd: 5 } },
    estimates: { inputs: { cascadePlan: { outletsUsed: 8, weightedKm: 15, shortfallPct: 0 } } },
  }, { best: { mode: 'cascade' } });
  assert.equal(factors.length, 1);
  const inj = factors.find(f => f.label === 'Offtake certainty');
  assert.equal(inj.weight, 100);
  assert.ok(inj.value >= 0.7, `cascade certainty → ${inj.value}`);
  assert.match(inj.basis, /cascade|certainty/i);
});

test('9.0 keeps downside scale for verdict but Running cost excludes margins', () => {
  assert.deepEqual(ECONOMICS_SCALE.downside, [0.15, -0.10]);
  assert.ok(!GLOBALS.economics_scale.calibration_note, '8.3 sync-cap recalibration note removed');
  const F = economicsFactors(
    { scoringModel: '9.0', tpd: 15, days: 330, utilisationPct: 90, interestPct: 10, years: 15,
      economics: { costs: { feedstock: 28, power: 10, capital: 20 }, costKg: 60 } },
    { best: { mode: 'trunk', marginKg: 20, downsideMargin: -5, feedKg: 28, deliveryGrossKg: 2, powerKg: 10, capitalKg: 20, costKg: 60 } },
  );
  assert.equal(F.length, 1);
  assert.ok(!F.some(f => /margin/i.test(f.label)));
});

test('8.5 card: injection km · on; water dryDepth; hide Your plan when = basis', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, nearAnalysis(0.8), null, {});
  const metrics = firstScreenMetricsHTML(A);
  assert.match(metrics, /0\.8 km · on/);
  assert.match(metrics, /Water depth[\s\S]*9\.2 m|9\.0 m|7\.5 m/);
  const html = decisionBriefHTML(A);
  assert.equal(A.inputs.deliveryMode, A.basisRoute);
  assert.doesNotMatch(html, /Your plan:/i);
});

test('8.5 plain-language feasibility verdict with Why / Next checks / key numbers', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, nearAnalysis(0.8), null, {});
  const FV = A.decision.feasibility;
  assert.ok(FV, 'feasibility block');
  assert.ok(['Strong', 'Feasible with conditions', 'Possible but weak', 'Not recommended', 'Not feasible', 'FEASIBLE', 'FEASIBLE WITH CONDITIONS', 'NOT FEASIBLE', "CAN'T DECIDE YET"].includes(FV.outcome)
    || /^Not yet verified:/.test(FV.outcome), FV.outcome);
  assert.ok(FV.why.length >= 1 && FV.why.length <= 5);
  assert.ok(FV.nextChecks.some(t => /GAIL/i.test(t)));
  assert.ok(Number.isFinite(FV.keyNumbers.profitBase));
  const html = decisionBriefHTML(A);
  assert.match(html, /Feasibility/);
  assert.match(html, /<h4>Why<\/h4>/);
  assert.match(html, /<h4>Next checks<\/h4>/);
  assert.match(html, /Full detail/);
  assert.doesNotMatch(html, /\bHAND\b/);
  assert.doesNotMatch(html, /\bRSS\b/);
});

test('8.5 brief power uses costed workbook kWh/kg; no Napier yield sensitivity', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, nearAnalysis(0.8), null, { withSensitivity: true });
  assert.ok(!A.sensitivity.rows.some(r => r.path === 'napierYield'));
  const md = briefMarkdown(A, { site: { lat: 16.883371, lon: 80.249547, label: 'test' } });
  assert.match(md, /Costed [\d.]+ kWh\/kg \(workbook basis\)/);
  assert.doesNotMatch(md, /Napier yield/);
  assert.match(md, /### Why|## Decision/);
  assert.match(md, /Agree GAIL commercial terms/);
});
