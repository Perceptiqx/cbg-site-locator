import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { locationCostScale, tpdScaleBand, enforceMinSpan, scaleByPercentiles } from '../src/assessment-field.js';
import { SITE_SCORE_SCALES } from '../src/config/model-config.js';

const wells = Array.from({ length: 8 }, (_, i) => ({
  name: `W${i}`, d: i + 1, lat: 16.88, lon: 80.25,
  latest: { depth: 7.5, t: '2026-11-25' }, deepest: { depth: 9.2 }, dry_est: 9.0,
  monthly: Array.from({ length: 8 }, () => ({ depth: 8 })), last_year: { depth: 7.0 }, age_days: 4,
}));
const live = {
  place: { state: 'Andhra Pradesh', district: 'NTR' },
  land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])) },
  gw: { stations: wells, category: { category: 'safe' } },
  osm: { roads: [{ d: 0.5, class: 'primary' }], lines: [{ d: 1.2, voltage_kv: 33 }], substations: [{ d: 1.2, voltage_kv: 33 }] },
};
const near = {
  pt: [80.249547, 16.883371],
  tapoff: { d: 0.8, f: { properties: { status: 'planned', name: 'MLV-7' } } },
  cgs: { d: 40 }, cng: { d: 10 }, mother: { d: 15 }, cng50: 4,
  ga: { code: '5.06', residual_tpd: 27 },
  tapCluster: { plants: 1, tpd: 12 },
  cascadeOutlets: Array.from({ length: 4 }, (_, i) => ({ d: 10 + i * 5, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
};

test('TPD bands: ≤8 / 8–20 / >20; flat factors stay flat; minSpan on spanning keys', () => {
  assert.equal(tpdScaleBand(5), 'lte8');
  assert.equal(tpdScaleBand(8), 'lte8');
  assert.equal(tpdScaleBand(15), 'mid8to20');
  assert.equal(tpdScaleBand(25), 'gt20');
  const feed = locationCostScale(SITE_SCORE_SCALES, 'feedstockInrPerKg', 15);
  assert.equal(feed.flat, true);
  assert.equal(feed.p10, feed.p90);
  const tight = enforceMinSpan(30, 31, 6);
  assert.ok(Math.abs(tight.p90 - tight.p10) >= 6);
  const power = locationCostScale(SITE_SCORE_SCALES, 'powerInrPerKg', 15);
  assert.ok(power.p10 < power.p90);
  assert.ok(Math.abs(power.p90 - power.p10) >= (SITE_SCORE_SCALES.minSpan.powerInrPerKg || 0) - 1e-9);
  const fom = locationCostScale(SITE_SCORE_SCALES, 'fomCreditInrPerKg', 15);
  assert.equal(fom.flat, true);
});

test('same pin @ 5 TPD with negative margin must not outscore 15 TPD; NOT FEASIBLE banner', () => {
  const A15 = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, near, null, {});
  const weakLive = {
    ...live,
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.15 }])) },
    gw: { stations: wells, category: { category: 'semi_critical' } },
  };
  const A5 = evaluateSite({
    tpd: 5, scoringModel: '8.5', plantCapexCr: 120, utilisationPct: 55, napierRatio: 40,
  }, weakLive, {
    ...near,
    ga: { code: '5.06', residual_tpd: 2 },
    tapCluster: { plants: 0, tpd: 0 },
    cascadeOutlets: Array.from({ length: 2 }, (_, i) => ({ d: 40 + i * 10, type: 'cng', name: `O${i}`, absorptionKgDay: 400 })),
  }, null, {});
  const m5 = A5.basisEconomics?.marginKg ?? A5.economics?.marginKg;
  assert.ok(m5 < 0, `5 TPD margin negative, got ${m5}`);
  assert.equal(A5.score.parts.economics.factors._tpdBand, 'lte8');
  assert.ok(A5.score.score <= A15.score.score, `5 TPD ${A5.score.score} must not beat 15 TPD ${A15.score.score}`);
  assert.equal(A5.decision?.feasibility?.outcome, 'Not feasible');
});

test('scaleByPercentiles respects minSpan argument', () => {
  const s = scaleByPercentiles(33, 30, 31, { minSpan: 6 });
  // With span widened to 30–36, 33 is mid → ~0.5
  assert.ok(s.value > 0.4 && s.value < 0.6, `mid ${s.value}`);
});
