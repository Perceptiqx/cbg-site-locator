import test from 'node:test';
import assert from 'node:assert/strict';
import { SITE_SCORE_SCALES } from '../src/config/model-config.js';
import { economicsFactors } from '../src/sitescore.js';

test('9.0 Running cost uses net-all-in p10/p90 scales', () => {
  for (const key of ['netAllInInrPerKg']) {
    assert.ok(SITE_SCORE_SCALES[key], key);
    assert.ok(Number.isFinite(SITE_SCORE_SCALES[key].p10));
    assert.ok(Number.isFinite(SITE_SCORE_SCALES[key].p90));
  }
  assert.ok(SITE_SCORE_SCALES.excludedFactors?.includes('feedstockInrPerKg'));
  assert.ok(SITE_SCORE_SCALES.excludedFactors?.includes('deliveryGrossInrPerKg'));
  assert.ok(SITE_SCORE_SCALES.excludedFactors?.includes('powerInrPerKg'));
});

test('9.0 Running cost has a single net-all-in factor', () => {
  const F = economicsFactors({
    tpd: 15,
    economics: { costs: { feedstock: 30, power: 14, capital: 22 }, costKg: 70 },
    routes: [{ mode: 'trunk', marginKg: 40, costKg: 70, deliveryKg: 2, deliveryGrossKg: 4, creditKg: 2, feedKg: 30, powerKg: 14, capitalKg: 22 }],
    deliveryMode: 'trunk',
  });
  assert.equal(F.length, 1);
  assert.match(F[0].label, /Net all-in/i);
});
