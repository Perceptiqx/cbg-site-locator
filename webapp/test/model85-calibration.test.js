import test from 'node:test';
import assert from 'node:assert/strict';
import { SITE_SCORE_SCALES } from '../src/config/model-config.js';
import { scaleByPercentiles } from '../src/assessment-field.js';

test('site_score_scales has calibrated p10/p90 with pin count', () => {
  const S = SITE_SCORE_SCALES;
  assert.ok(S.deliveryGrossInrPerKg.p10 < S.deliveryGrossInrPerKg.p90);
  assert.ok(S.powerInrPerKg.p10 < S.powerInrPerKg.p90);
  assert.ok(S.calibration?.pins >= 40, `pins ${S.calibration?.pins}`);
  assert.ok(S.calibration?.asOf);
  assert.ok(S.excludedFactors?.includes('feedstockInrPerKg'));
  // Flat feedstock → known:false
  assert.equal(scaleByPercentiles(S.feedstockInrPerKg.p10, S.feedstockInrPerKg.p10, S.feedstockInrPerKg.p90).known, false);
  // Spanning delivery: p10 → 100, p90 → 0
  assert.ok(Math.abs(scaleByPercentiles(S.deliveryGrossInrPerKg.p10, S.deliveryGrossInrPerKg.p10, S.deliveryGrossInrPerKg.p90).value - 1) < 1e-9);
  assert.ok(Math.abs(scaleByPercentiles(S.deliveryGrossInrPerKg.p90, S.deliveryGrossInrPerKg.p10, S.deliveryGrossInrPerKg.p90).value - 0) < 1e-9);
});

test('calibration pin A (MLV-7) is top-decile on the synthetic grid', async () => {
  // Mirror calibrate-site-score.mjs dry-run claim used in IMPLEMENTATION_STATUS.
  const { evaluateSite } = await import('../src/assessment.js');
  const { attachNapierGrid } = await import('./golden/load-napier-grid.js');
  const wells = Array.from({ length: 6 }, (_, i) => ({
    name: `W${i}`, d: 1 + i * 2, lat: 16.883371, lon: 80.249547,
    latest: { depth: 8 + i, t: '2026-11-25' }, deepest: { depth: 12 + i }, dry_est: 10 + i,
    monthly: Array.from({ length: 8 }, () => ({ depth: 8 + i })), last_year: { depth: 7 + i }, age_days: 5,
  }));
  const live = {
    place: { state: 'Andhra Pradesh', district: 'NTR' },
    land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])) },
    gw: { stations: wells, category: { category: 'safe' } },
    osm: { roads: [{ d: 0.5, class: 'primary' }], lines: [{ d: 2, voltage_kv: 33, name: 'SS' }], substations: [{ d: 3, voltage_kv: 33, name: 'SS', kind: 'substation' }] },
    flood: { occurrencePct: 0, hand: 4, drainDistanceKm: 2 },
  };
  const analysis = {
    pt: [80.249547, 16.883371],
    tapoff: { d: 0.8, f: { properties: { status: 'planned', name: 'MLV-7', id: 'X' } } },
    cgs: { d: 35 }, cng: { d: 8 }, mother: { d: 15 }, cng50: 4,
    ga: { code: '5.06', residual_tpd: 27.83 },
    tapCluster: { plants: 1, tpd: 12, radiusKm: 25 },
    cascadeOutlets: Array.from({ length: 6 }, (_, i) => ({ d: 10 + i * 8, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
  };
  attachNapierGrid(live, analysis, { tpd: 15, days: 330, radius: 25 });
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, analysis, null, {});
  assert.ok(A.score.score >= 80, `pin A top-decile band, got ${A.score.score}`);
});
