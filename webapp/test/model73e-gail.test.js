import test from 'node:test';
import assert from 'node:assert/strict';
import { GLOBALS, GAIL_OFFTAKE } from '../src/config/model-config.js';
import { gailRoute, offtakeCfg } from '../src/sitescore.js';

const routes = (m = {}) => ['cascade', 'cgd', 'trunk'].map(mode => ({ mode, marginKg: m[mode] ?? 10, leadMonths: mode === 'cascade' ? 0 : 12 }));
const R = m => ({ best: routes(m)[0], routes: routes(m) });
const site = (tap, cgs) => ({ scoringModel: '8.5', tpd: 15, analysis: { tapoff: fin(tap) ? { d: tap } : null, cgs: fin(cgs) ? { d: cgs } : null } });
const fin = Number.isFinite;

test('GAIL offtake constants live in the library with provenance', () => {
  const g = GLOBALS.gail_offtake;
  for (const k of ['source', 'unit', 'confidence', 'status']) assert.ok(g[k], k);
  assert.deepEqual(GAIL_OFFTAKE.routePreference, ['trunk', 'cgd', 'cascade']);
  for (const m of ['trunk', 'cgd', 'cascade']) assert.equal(GAIL_OFFTAKE.credit[m], 1);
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

const withGa = (I, gaOptions) => ({ ...I, tpd: 15, analysis: { ...I.analysis, gaOptions } });

test('8.5 GAIL route credit is uncapped by GA residual on every route', () => {
  for (const [tap, cgs, mode] of [[3, 5, 'trunk'], [30, 5, 'cgd'], [30, 50, 'cascade']]) {
    for (const residual_tpd of [0, 5, 100]) {
      const route = gailRoute(withGa(site(tap, cgs), [{ code: '9.68', own: true, residual_tpd }]), R());
      assert.equal(route.mode, mode);
      assert.equal(route.credit, 1);
      assert.equal(route.ga, null);
    }
  }
});

test('8.5 offtake configuration has no GA-capped routes', () => {
  assert.deepEqual(offtakeCfg(site(30, 5)).capByGaResidual, []);
});
