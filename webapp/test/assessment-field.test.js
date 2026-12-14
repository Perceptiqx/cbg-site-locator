import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessmentField, resolveFallbackChain, hasUsableValue, fieldPanelLabel,
  scaleByPercentiles, fieldAgeDays, SOURCE_STEPS,
} from '../src/assessment-field.js';
import { SITE_SCORE_WEIGHTS, SITE_SCORE_SCALES, LAND_USE_GATE, ROAD_ACCESS_GATE } from '../src/config/model-config.js';

test('assessmentField shape: value/unit/low/high/source/step/fetchedAt/url', () => {
  const f = assessmentField({
    value: 12.5, unit: 'km', low: 10, high: 15,
    source: 'OSM', step: 'live', fetchedAt: '2026-12-08T06:00:00Z', url: 'https://openstreetmap.org',
  });
  assert.equal(f.value, 12.5);
  assert.equal(f.unit, 'km');
  assert.equal(f.low, 10);
  assert.equal(f.high, 15);
  assert.equal(f.source, 'OSM');
  assert.equal(f.step, 'live');
  assert.equal(f.fetchedAt, new Date('2026-12-08T06:00:00Z').toISOString());
  assert.equal(f.url, 'https://openstreetmap.org');
  assert.ok(!f.estimated);
});

test('estimate step widens range and labels estimated; unknown stays null not 0', () => {
  const f = assessmentField({ value: 100, unit: 'INR/kg', step: 'estimate', source: 'District prior' });
  assert.equal(f.value, 100);
  assert.ok(f.low < 100 && f.high > 100);
  assert.equal(f.estimated, true);
  const miss = assessmentField({ step: 'estimate' });
  assert.equal(miss.value, null);
  assert.notEqual(miss.value, 0);
});

test('fallback chain: live → cache ≤30d → snapshot → estimate', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const live = resolveFallbackChain([
    { step: 'live', value: 1.2, source: 'API', fetchedAt: now },
    { step: 'cache', value: 9, fetchedAt: now },
  ], { unit: 'km', now });
  assert.equal(live.step, 'live');
  assert.equal(live.value, 1.2);

  const cache = resolveFallbackChain([
    { step: 'cache', value: 3.4, fetchedAt: now - 10 * 864e5, source: 'Last good' },
    { step: 'snapshot', value: 5, snapshotDate: '2026-11-01' },
  ], { unit: 'km', now });
  assert.equal(cache.step, 'cache');
  assert.equal(cache.value, 3.4);

  const staleCache = resolveFallbackChain([
    { step: 'cache', value: 3.4, fetchedAt: now - 45 * 864e5 },
    { step: 'snapshot', value: 5.5, snapshotDate: '2026-11-01', source: 'Committed snapshot' },
  ], { unit: 'km', now });
  assert.equal(staleCache.step, 'snapshot');
  assert.equal(staleCache.value, 5.5);

  const est = resolveFallbackChain([], {
    unit: 'km',
    now,
    estimateFn: () => ({ value: 12, low: 8, high: 18, source: 'Regional mean road km' }),
  });
  assert.equal(est.step, 'estimate');
  assert.equal(est.value, 12);
  assert.equal(est.estimated, true);
});

test('panel label never says No usable answer when a value exists', () => {
  assert.match(fieldPanelLabel(assessmentField({ value: 7, step: 'snapshot', fetchedAt: '2026-12-01' })), /snapshot/);
  assert.match(fieldPanelLabel(assessmentField({ value: 7, step: 'estimate' })), /estimated/);
  assert.ok(!/No usable answer/i.test(fieldPanelLabel(assessmentField({ value: 0, step: 'live' }))));
  assert.ok(hasUsableValue(assessmentField({ value: 0, step: 'live' })));
  assert.ok(!hasUsableValue(assessmentField({ value: null, step: 'estimate' })));
});

test('scaleByPercentiles: p10→100, p90→0; delivery has span; flat FOM is known:false', () => {
  const s = SITE_SCORE_SCALES;
  // Delivery retains a discriminating p10↔p90 span.
  assert.ok(s.deliveryGrossInrPerKg.p10 < s.deliveryGrossInrPerKg.p90);
  assert.ok(Math.abs(scaleByPercentiles(s.deliveryGrossInrPerKg.p10, s.deliveryGrossInrPerKg.p10, s.deliveryGrossInrPerKg.p90).value - 1) < 1e-9);
  assert.ok(Math.abs(scaleByPercentiles(s.deliveryGrossInrPerKg.p90, s.deliveryGrossInrPerKg.p10, s.deliveryGrossInrPerKg.p90).value - 0) < 1e-9);
  const mid = scaleByPercentiles(30, 24, 36).value;
  assert.ok(mid > 0.4 && mid < 0.6, `mid ${mid}`);
  // Flat calibration (p10 === p90) → known:false (dropped from Location-cost scoring).
  const flat = scaleByPercentiles(s.feedstockInrPerKg.p10, s.feedstockInrPerKg.p10, s.feedstockInrPerKg.p90);
  assert.equal(flat.known, false);
  assert.equal(s.fomCreditInrPerKg.p10, s.fomCreditInrPerKg.p90);
});

test('library site_score_weights / scales / gates present', () => {
  assert.equal(SITE_SCORE_WEIGHTS.economics, 30);
  assert.equal(SITE_SCORE_WEIGHTS.offtake, 25);
  assert.equal(SITE_SCORE_WEIGHTS.location_cost.netAllIn, 100);
  assert.ok(SITE_SCORE_SCALES.deliveryGrossInrPerKg.p10 < SITE_SCORE_SCALES.deliveryGrossInrPerKg.p90);
  assert.ok(SITE_SCORE_SCALES.excludedFactors?.includes('feedstockInrPerKg'));
  assert.ok(LAND_USE_GATE.failClasses.includes(80));
  assert.ok(LAND_USE_GATE.reviewClasses.includes(50));
  assert.equal(ROAD_ACCESS_GATE.allWeatherMaxKm, 2);
  assert.ok(SOURCE_STEPS.includes('live'));
  assert.ok(fieldAgeDays({ fetchedAt: new Date(Date.now() - 2 * 864e5).toISOString() }) < 3);
});
