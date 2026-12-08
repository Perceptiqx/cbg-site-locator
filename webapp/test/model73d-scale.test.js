import test from 'node:test';
import assert from 'node:assert/strict';
import { GLOBALS } from '../src/config/model-config.js';
import { ECONOMICS_SCALE, economicsFactors } from '../src/sitescore.js';

const route = (r, priceKg = 95) => economicsFactors({ priceKg, scoringModel: '7.3l' }, { best: { mode: 'cascade', ...r }, routes: [], basis: 'test' });
const val = (F, label) => F.find(f => f.label.startsWith(label)).value;

test('7.3d economics benchmarks come from the library with provenance', () => {
  const e = GLOBALS.economics_scale;
  assert.deepEqual(ECONOMICS_SCALE, e.value);
  for (const k of ['source', 'unit', 'confidence', 'status']) assert.ok(e[k], k);
  for (const [good, bad] of Object.values(e.value)) assert.notEqual(good, bad);
});

test('7.3d benchmarks: linear between the library endpoints', () => {
  const [mg, mb] = ECONOMICS_SCALE.margin, [dg, db] = ECONOMICS_SCALE.downside, [cg, cb] = ECONOMICS_SCALE.capital;
  const F = route({ marginKg: 95 * (mg + mb) / 2, downsideMargin: 95 * (dg + db) / 2, capitalKg: (cg + cb) / 2 });
  assert.ok(Math.abs(val(F, 'Base margin') - 0.5) < 1e-9);
  assert.ok(Math.abs(val(F, 'Downside margin') - 0.5) < 1e-9);
  assert.ok(Math.abs(val(F, 'Plant and connection') - 0.5) < 1e-9);
  const top = route({ marginKg: 95 * mg, downsideMargin: 95 * dg, capitalKg: cg }), floor = route({ marginKg: 0, downsideMargin: 95 * db, capitalKg: cb });
  for (const l of ['Base margin', 'Downside margin', 'Plant and connection']) {
    assert.equal(val(top, l), 1);
    assert.ok(Math.abs(val(floor, l)) < 1e-12, l);
  }
});

test('7.3d: an achievable 7.3-cost-base route is not pinned to zero by stale benchmarks', () => {
  // Model 8.3 Phase 4 scales: margin 28%→5%, downside −14%→−42% of price. Strong vs ordinary still separates.
  const price = 95;
  const F = route({ marginKg: price * 0.28, downsideMargin: price * -0.14, capitalKg: 22.9 }, price);
  assert.ok(val(F, 'Plant and connection') > 0.5);
  assert.ok(val(F, 'Downside margin') > 0.9);
  assert.ok(val(F, 'Base margin') > 0.9);
  const M = route({ marginKg: price * 0.12, downsideMargin: price * -0.35, capitalKg: 22.9 }, price);
  assert.ok(val(M, 'Base margin') < val(F, 'Base margin') - 0.1 && val(M, 'Downside margin') < val(F, 'Downside margin') - 0.1);
});
