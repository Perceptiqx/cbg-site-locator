import test from 'node:test';
import assert from 'node:assert/strict';
import { GLOBALS, GAIL_OFFTAKE } from '../src/config/model-config.js';
import { gailRoute, offtakeFactors } from '../src/sitescore.js';

const routes = (m = {}) => ['cascade', 'cgd', 'trunk'].map(mode => ({ mode, marginKg: m[mode] ?? 10, leadMonths: mode === 'cascade' ? 0 : 12 }));
const R = m => ({ best: routes(m)[0], routes: routes(m) });
const site = (tap, cgs) => ({ analysis: { tapoff: fin(tap) ? { d: tap } : null, cgs: fin(cgs) ? { d: cgs } : null } });
const fin = Number.isFinite;

test('GAIL offtake constants live in the library with provenance', () => {
  const g = GLOBALS.gail_offtake;
  for (const k of ['source', 'unit', 'confidence', 'status']) assert.ok(g[k], k);
  assert.deepEqual(GAIL_OFFTAKE.routePreference, ['trunk', 'cgd', 'cascade']);
  assert.equal(GAIL_OFFTAKE.credit.trunk, 1); assert.equal(GAIL_OFFTAKE.credit.cgd, 1);
});

test('preference: trunk, then CGD DC unit, then cascade', () => {
  assert.equal(gailRoute(site(3, 5), R()).mode, 'trunk');
  assert.equal(gailRoute(site(30, 5), R()).mode, 'cgd');
  assert.equal(gailRoute(site(30, 50), R()).mode, 'cascade');
  assert.equal(gailRoute(site(null, null), R()).mode, 'cascade');
});

test('a loss-making preferred route falls through to the next one', () => {
  assert.equal(gailRoute(site(3, 5), R({ trunk: -2 })).mode, 'cgd');
  assert.equal(gailRoute(site(3, 5), R({ trunk: -2, cgd: -1 })).mode, 'cascade');
  const none = gailRoute(site(3, 5), R({ trunk: -2, cgd: -1, cascade: -3 }));
  assert.equal(none.mode, 'cascade'); assert.equal(none.qualified, false);
});

test('offtake quantity: trunk and CGD credit 100%, cascade its library credit; entered quantity overrides', () => {
  const q = (I, r) => offtakeFactors(I, r).find(f => f.label === 'GAIL offtake quantity');
  assert.equal(q(site(3, 5), R()).value, 1);
  assert.equal(q(site(30, 5), R()).value, 1);
  assert.equal(q(site(30, 50), R()).value, GAIL_OFFTAKE.credit.cascade);
  assert.equal(q({ ...site(3, 5), offtakeCoverage: 0.6 }, R()).value, 0.6);
});

test('timing follows the GAIL route lead time', () => {
  const t = (I, r) => offtakeFactors(I, r).find(f => f.label.startsWith('Commissioning timing'));
  assert.equal(t(site(3, 5), R()).value, 0.75);
  assert.equal(t(site(30, 50), R()).value, 0.9);
});
