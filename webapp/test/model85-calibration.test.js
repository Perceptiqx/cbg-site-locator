import test from 'node:test';
import assert from 'node:assert/strict';
import { SITE_SCORE_SCALES } from '../src/config/model-config.js';
import { scaleByPercentiles } from '../src/assessment-field.js';

test('site_score_scales has calibrated p10/p90 with pin count', () => {
  const S = SITE_SCORE_SCALES;
  assert.ok(S.feedstockInrPerKg.p10 < S.feedstockInrPerKg.p90);
  assert.ok(S.deliveryGrossInrPerKg.p10 < S.deliveryGrossInrPerKg.p90);
  assert.ok(S.calibration?.pins >= 40, `pins ${S.calibration?.pins}`);
  assert.ok(S.calibration?.asOf);
  // p10 → 100, p90 → 0
  assert.ok(Math.abs(scaleByPercentiles(S.feedstockInrPerKg.p10, S.feedstockInrPerKg.p10, S.feedstockInrPerKg.p90).value - 1) < 1e-9);
  assert.ok(Math.abs(scaleByPercentiles(S.feedstockInrPerKg.p90, S.feedstockInrPerKg.p10, S.feedstockInrPerKg.p90).value - 0) < 1e-9);
});
