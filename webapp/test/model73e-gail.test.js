import test from 'node:test';
import assert from 'node:assert/strict';
import { GLOBALS, GAIL_OFFTAKE } from '../src/config/model-config.js';
import { gailRoute, offtakeFactors } from '../src/sitescore.js';

const routes = (m = {}) => ['cascade', 'cgd', 'trunk'].map(mode => ({ mode, marginKg: m[mode] ?? 10, leadMonths: mode === 'cascade' ? 0 : 12 }));
const R = m => ({ best: routes(m)[0], routes: routes(m) });
const site = (tap, cgs) => ({ scoringModel: '7.3l', analysis: { tapoff: fin(tap) ? { d: tap } : null, cgs: fin(cgs) ? { d: cgs } : null } });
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

const q = (I, r) => offtakeFactors({ scoringModel: '7.3l', ...I }, r).find(f => f.label === 'GAIL offtake quantity');
const withGa = (I, gaOptions) => ({ ...I, tpd: 15, analysis: { ...I.analysis, gaOptions } });

test('trunk credits 100% whatever the GA residual', () => {
  for (const residual_tpd of [0, 5, 100]) assert.equal(q(withGa(site(3, 5), [{ code: '9.68', own: true, residual_tpd }]), R()).value, 1);
});

test('CGD and cascade credit = residual in own + adjacent GAs / request, capped at 100% (handbook 5.3.1)', () => {
  const own = { code: '9.68', own: true, residual_tpd: 5.38 }, adj = { code: '5.06', residual_tpd: 13.92 };
  assert.ok(Math.abs(q(withGa(site(30, 5), [own]), R()).value - 5.38 / 15) < 1e-9);
  assert.equal(q(withGa(site(30, 5), [own, adj]), R()).value, 1);
  assert.ok(Math.abs(q(withGa(site(30, 50), [own]), R()).value - 5.38 / 15) < 1e-9);
  assert.equal(q(withGa(site(30, 5), [{ ...own, residual_tpd: 0 }]), R()).value, 0);
  assert.match(q(withGa(site(30, 5), [own, adj]), R()).basis, /9\.68 own 5\.38 TPD, 5\.06 13\.92 TPD/);
});

test('unknown GA capacity on a CGD route stays unresolved, never full', () => {
  const f = q(withGa(site(30, 5), [{ code: 'x', own: true }]), R());
  assert.equal(f.value, 0.5); assert.equal(f.known, false);
  assert.equal(gailRoute(withGa(site(30, 5), []), R()).credit, null);
});

test('an entered quantity overrides the GAIL default', () => {
  assert.equal(q({ ...site(3, 5), offtakeCoverage: 0.6 }, R()).value, 0.6);
});

test('timing follows the GAIL route lead time', () => {
  const t = (I, r) => offtakeFactors({ scoringModel: '7.3l', ...I }, r).find(f => f.label.startsWith('Commissioning timing'));
  assert.equal(t(site(3, 5), R()).value, 0.75);
  assert.equal(t(site(30, 50), R()).value, 0.9);
});
