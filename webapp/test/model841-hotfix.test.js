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

test('8.4.1 interim fraction = interimDays / (days × years); 15 mo / 15 yr ≈ 0.083', () => {
  const days = 330, years = 15, mo = 15;
  const interimDays = Math.round(days * (mo / 12));
  const f = interimFraction({ interimDays, days, years });
  assert.ok(Math.abs(f - interimDays / (days * years)) < 1e-12);
  assert.ok(Math.abs(f - 0.08333) < 0.002, `fraction ${f}`);
  assert.ok(f < 0.2, 'must not use min(1, interimDays/days) ≈ 1');
});

test('8.4.1 interim margin within ₹1/kg of trunk at the MLV-7 pin', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.4' }, live, nearAnalysis(0.8), null, {});
  assert.equal(A.inputs.deliveryMode, 'interim');
  const routes = Object.fromEntries((A.score.strategy?.routes || []).map(r => [r.mode, r]));
  assert.ok(routes.interim && routes.trunk, 'interim and trunk routes present');
  const f = routes.interim.interimFraction ?? interimFraction(A.inputs);
  assert.ok(f > 0.05 && f < 0.12, `interimFraction ${f}`);
  assert.ok(Math.abs(routes.interim.marginKg - routes.trunk.marginKg) <= 1.0,
    `interim ${routes.interim.marginKg} vs trunk ${routes.trunk.marginKg}`);
});

test('8.4.1/8.5 offtake: 0.8 km tap-off any status → ≈99 distance (no status penalty)', () => {
  for (const status of ['planned', 'commissioned', 'under construction', 'unknown']) {
    const factors = offtakeFactors({
      scoringModel: '8.5', tpd: 15,
      analysis: {
        tapoff: { d: 0.8, f: { properties: { status } } },
        cgs: { d: 50 },
        tapCluster: { plants: 1, tpd: 12 },
        ga: { residual_tpd: 27 },
      },
      estimates: { inputs: { cascadePlan: { outletsUsed: 4, weightedKm: 82, shortfallPct: 0 } } },
    }, { best: { mode: 'interim' } });
    assert.equal(factors.length, 4, status);
    const inj = factors.find(f => f.label === 'Injection distance');
    assert.equal(inj.weight, 60, status);
    assert.ok(inj.value >= 0.99, `${status} offtake ${inj.value}`);
  }
});

test('8.4.1/8.5 offtake: no injection in reach → cascade km on injection-distance factor', () => {
  const factors = offtakeFactors({
    scoringModel: '8.5', tpd: 15,
    analysis: { tapoff: { d: 60 }, cgs: { d: 80 }, tapCluster: { plants: 0, tpd: 0 }, ga: { residual_tpd: 5 } },
    estimates: { inputs: { cascadePlan: { outletsUsed: 8, weightedKm: 15, shortfallPct: 0 } } },
  }, { best: { mode: 'cascade' } });
  assert.equal(factors.length, 4);
  const inj = factors.find(f => f.label === 'Injection distance');
  assert.equal(inj.weight, 60);
  assert.ok(inj.value >= 0.99, `15 km cascade → ${inj.value}`);
  assert.match(inj.basis, /cascade/i);
});

test('8.4.1 downside scale [0.15, −0.10] retained for verdict (Location cost no longer scores margins)', () => {
  assert.deepEqual(ECONOMICS_SCALE.downside, [0.15, -0.10]);
  assert.ok(!GLOBALS.economics_scale.calibration_note, '8.3 sync-cap recalibration note removed');
  const price = 100;
  // Legacy 7.3l still exposes Downside margin in economicsFactors for scale checks.
  const down = share => economicsFactors(
    { priceKg: price, scoringModel: '7.3l' },
    { best: { mode: 'trunk', marginKg: 20, downsideMargin: price * share } },
  ).find(f => f.label === 'Downside margin').value;
  assert.ok(down(-0.05) * 100 < 30, `−5% → ${Math.round(down(-0.05) * 100)}`);
  assert.ok(Math.abs(down(0.04) * 100 - 56) < 1.5, `+4% → ${Math.round(down(0.04) * 100)}`);
});

test('8.4.1 card: injection km · status to confirm; water dryDepth; hide Your plan when = basis', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.4' }, live, nearAnalysis(0.8), null, {});
  const metrics = firstScreenMetricsHTML(A);
  assert.match(metrics, /0\.8 km · status to confirm/);
  assert.match(metrics, /Water depth[\s\S]*9\.2 m|9\.0 m|7\.5 m/);
  const html = decisionBriefHTML(A);
  assert.equal(A.inputs.deliveryMode, A.basisRoute);
  assert.doesNotMatch(html, /Your plan:/i);
});

test('8.4.1 plain-language feasibility verdict with Why / Next checks / key numbers', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.4' }, live, nearAnalysis(0.8), null, {});
  const FV = A.decision.feasibility;
  assert.ok(FV, 'feasibility block');
  assert.ok(['FEASIBLE', 'FEASIBLE WITH CONDITIONS', 'NOT FEASIBLE'].includes(FV.outcome), FV.outcome);
  assert.ok(FV.why.length >= 1 && FV.why.length <= 5);
  assert.ok(FV.nextChecks.some(t => /PIL\/GAIL/i.test(t)));
  assert.ok(Number.isFinite(FV.keyNumbers.profitBase));
  const html = decisionBriefHTML(A);
  assert.match(html, /Feasibility/);
  assert.match(html, /<h4>Why<\/h4>/);
  assert.match(html, /<h4>Next checks<\/h4>/);
  assert.match(html, /Full detail/);
  assert.doesNotMatch(html, /\bHAND\b/);
  assert.doesNotMatch(html, /\bRSS\b/);
});

test('8.4.1 brief power uses costed workbook kWh/kg; no Napier yield sensitivity', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.4' }, live, nearAnalysis(0.8), null, { withSensitivity: true });
  assert.ok(!A.sensitivity.rows.some(r => r.path === 'napierYield'));
  const md = briefMarkdown(A, { site: { lat: 16.883371, lon: 80.249547, label: 'test' } });
  assert.match(md, /Costed [\d.]+ kWh\/kg \(workbook basis\)/);
  assert.doesNotMatch(md, /Napier yield/);
  assert.match(md, /### Why|## Decision/);
  assert.match(md, /Confirm tap-off status/);
});
