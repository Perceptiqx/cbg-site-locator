import test from 'node:test';
import assert from 'node:assert/strict';

// The settings store needs localStorage; Node has none.
const mem = new Map();
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
import { evaluateSite } from '../src/assessment.js';
import { gailRoute, routePortfolio } from '../src/sitescore.js';
import { normaliseRouteWeights, getRouteWeights, setRouteWeights } from '../src/config/scoring-mode.js';
import { GLOBALS, ROUTE_PORTFOLIO } from '../src/config/model-config.js';

const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17, lon: 80, latest: { depth: 8, t: '2026-11-25' }, last_year: { depth: 7.5 }, age_days: 4 }));
const live = { place: { state: 'Andhra Pradesh', district: 'NTR' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * .5 }])) }, gw: { stations: wells, category: { category: 'safe' } } };
const site = (tap, cgs, ga, raw = {}) => evaluateSite({ tpd: 15, ...raw }, live, { pt: [80.2369, 16.8874], score: 80, cng: { d: 4 }, mother: { d: 15 }, cgs: { d: cgs }, tapoff: { d: tap }, cng50: 4, ga: { code: '5.06', residual_tpd: ga }, cascadeOutlets: [{ d: 4, type: 'cng', name: 'A', operator: 'X' }, { d: 12, type: 'cng', name: 'B', operator: 'X' }, { d: 20, type: 'mother', name: 'M', operator: 'X' }] }, null, {});
const byMode = A => Object.fromEntries(A.score.strategy.routes.map(r => [r.mode, r]));

test('route_portfolio constant carries metadata and equal default weights', () => {
  const g = GLOBALS.route_portfolio;
  for (const k of ['value', 'unit', 'source', 'status', 'asOf']) assert.ok(g[k] != null, k);
  assert.deepEqual(ROUTE_PORTFOLIO.weights, { trunk: 1, cgd: 1, cascade: 1 });
  assert.equal(GLOBALS.compression_pay_inr_per_kg.value.cascade, 8, 'cascade compression payment is unchanged');
  assert.deepEqual(GLOBALS.gail_offtake.value.capByGaResidual81, [], '8.1 drops residual caps');
});

test('route weights normalise; all-zero or invalid fall back to equal', () => {
  const eq = normaliseRouteWeights(null);
  for (const m of ['trunk', 'cgd', 'cascade']) assert.ok(Math.abs(eq[m] - 1 / 3) < 1e-9);
  assert.deepEqual(normaliseRouteWeights({ trunk: 2, cgd: 1, cascade: 1 }), { trunk: .5, cgd: .25, cascade: .25 });
  assert.deepEqual(normaliseRouteWeights({ trunk: 0, cgd: 0, cascade: 0 }), normaliseRouteWeights(null));
  assert.deepEqual(normaliseRouteWeights({ trunk: -1, cgd: 'x', cascade: 3 }), { trunk: 0, cgd: 0, cascade: 1 });
  assert.equal(getRouteWeights(), null, 'no stored weights means the library default');
});

test('7.3k keeps the single GAIL route; 8.1 defaults to the phased interim path', () => {
  const old = site(0.8, 30, 13.92, { scoringModel: '7.3k' }), A = site(0.8, 30, 13.92, { scoringModel: '8.1' });
  assert.equal(old.score.strategy.bestRoute, 'trunk');
  assert.equal(old.score.strategy.portfolio, null);
  assert.equal(old.score.score, site(0.8, 30, 13.92, { scoringModel: '7.3k' }).score.score);
  assert.equal(A.score.strategy.bestRoute, 'interim');
  assert.equal(A.inputs.deliveryMode, 'interim');
  assert.ok(A.inputs.interimDays > 0, 'interim days filled from 6–12 month prior');
  assert.ok(byMode(A).interim, 'interim economics are on the route table');
  assert.equal(A.score.version ?? A.score.modelVersion, '8.4');
});

test('custom routeWeights still open the what-if portfolio under 8.1', () => {
  const T = site(0.8, 30, 13.92, { scoringModel: '8.1', deliveryMode: 'cascade', manualOverrides: { deliveryMode: true }, routeWeights: { trunk: 1, cgd: 0, cascade: 0 } }), m = byMode(T);
  assert.equal(T.score.strategy.bestRoute, 'portfolio');
  assert.ok(Math.abs(T.score.strategy.portfolio.baseMarginKg - m.trunk.marginKg) < 1e-9);
  assert.deepEqual(T.score.strategy.portfolio.members.map(x => x.mode), ['trunk']);
  const C = site(0.8, 30, 13.92, { scoringModel: '8.1', deliveryMode: 'cascade', manualOverrides: { deliveryMode: true }, routeWeights: { trunk: 0, cgd: 0, cascade: 1 } });
  assert.ok(Math.abs(C.score.strategy.portfolio.baseMarginKg - byMode(C).cascade.marginKg) < 1e-9);
});

test('infeasible forever-routes are left out of the what-if portfolio', () => {
  const C = site(60, 60, 13.92, { scoringModel: '8.1', deliveryMode: 'cascade', manualOverrides: { deliveryMode: true }, routeWeights: { trunk: 1, cgd: 1, cascade: 1 } });
  assert.deepEqual(C.score.strategy.portfolio.members.map(x => x.mode), ['cascade']);
  assert.ok(Math.abs(C.score.strategy.portfolio.baseMarginKg - byMode(C).cascade.marginKg) < 1e-9);
});

test('8.1 offtake credit is uncapped by GA residual; 7.3k still caps CGD/cascade', () => {
  const small81 = site(0.8, 30, 2, { scoringModel: '8.1' }), oldTrunk = site(0.8, 30, 2, { scoringModel: '7.3k' }), oldCgd = site(40, 3, 2, { scoringModel: '7.3k' });
  assert.equal(gailRoute(oldTrunk.scoreInputs, undefined).credit, 1, '7.3k trunk is uncapped');
  assert.ok(gailRoute(oldCgd.scoreInputs, { routes: oldCgd.scoreInputs.routes }).credit < 1, '7.3k CGD is capped');
  assert.equal(gailRoute(small81.scoreInputs, { routes: small81.scoreInputs.routes }).credit, 1, '8.1 phased path is uncapped');
  assert.equal(small81.score.parts.offtake.gail.credit, 1);
});

test('8.1 pipeline access uses the better of trunk and CGD by default', () => {
  const f81 = A => A.score.parts.offtake.factors.find(x => x.label === 'Nearest injection point').value;
  const f73 = A => A.score.parts.offtake.factors.find(x => x.label === 'Pipeline injection access').value;
  const lone = site(0.8, 30, 13.92, { scoringModel: '7.3k' }), mixed = site(0.8, 30, 13.92, { scoringModel: '8.1' });
  assert.ok(Math.abs(f81(mixed) - f73(lone)) < 1e-9, 'closest injection, not an equal-weight mean');
});

test('a confirmed delivery route still overrides the phased path', () => {
  const A = site(0.8, 30, 13.92, { scoringModel: '8.1', deliveryMode: 'trunk', evidence: { offtake: true } });
  assert.equal(A.score.strategy.bestRoute, 'trunk');
  assert.equal(A.score.strategy.portfolio, null);
});

test('routePortfolio returns null without route economics and settings persist weights', () => {
  assert.equal(routePortfolio({ analysis: {} }, { routes: [] }), null);
  assert.deepEqual(setRouteWeights({ trunk: 3, cgd: 1, cascade: 1 }), { trunk: 3, cgd: 1, cascade: 1 });
  assert.deepEqual(getRouteWeights(), { trunk: 3, cgd: 1, cascade: 1 });
  assert.equal(setRouteWeights({ trunk: 0, cgd: 0, cascade: 0 }), null);
  assert.equal(getRouteWeights(), null);
});
