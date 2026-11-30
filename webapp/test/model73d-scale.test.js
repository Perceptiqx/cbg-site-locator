import test from 'node:test';
import assert from 'node:assert/strict';
import { GLOBALS } from '../src/config/model-config.js';
import { ECONOMICS_SCALE, economicsFactors } from '../src/sitescore.js';

const route = (r, priceKg = 95) => economicsFactors({ priceKg }, { best: { mode: 'cascade', ...r }, routes: [], basis: 'test' });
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
  for (const l of ['Base margin', 'Downside margin', 'Plant and connection']) { assert.equal(val(top, l), 1); assert.equal(val(floor, l), 0); }
});

test('7.3d: an achievable 7.3-cost-base route is not pinned to zero by stale benchmarks', () => {
  // Ideal-site values on the 7.3j cost base: margin ₹40.01 (41% of price), downside ₹12.68, capital ₹22.9.
  const F = route({ marginKg: 40.01, downsideMargin: 12.68, capitalKg: 22.9 });
  assert.ok(val(F, 'Plant and connection') > 0.6);
  assert.ok(val(F, 'Downside margin') > 0.8);
  assert.ok(val(F, 'Base margin') > 0.8);
  // An ordinary site does not saturate: margin 33%, downside 5% scores well below the ideal.
  const M = route({ marginKg: 31.4, downsideMargin: 5, capitalKg: 22.9 });
  assert.ok(val(M, 'Base margin') < val(F, 'Base margin') - 0.1 && val(M, 'Downside margin') < val(F, 'Downside margin') - 0.1);
});
