// screening-7.2: cost & margin part on the best route, pipeline access, cascade market depth and cluster potential.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite, routeEconomics } from '../src/assessment.js';
import { siteScore, economicsFactors, offtakeFactors, strategicRoute, gailRoute, SITE_WEIGHTS, LEGACY_WEIGHTS } from '../src/sitescore.js';
import { decisionBriefHTML, deliveryPathMode, deliveryPathLabel } from '../src/summary-ui.js';

const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17 + i * .01, lon: 80 + i * .01, latest: { depth: 6 + i * .2, t: '2026-11-25' }, last_year: { depth: 5.5 + i * .2 }, age_days: 4 }));
const live = { place: { state: 'Andhra Pradesh', district: 'NTR' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * .6 }])) }, gw: { stations: wells, category: { category: 'safe', available_ham: 5000, draft_ham: 2500 } } };
const outlets = ds => ds.map((d, i) => ({ d, type: 'cng', name: `O${i}`, operator: 'CGD' }));
const ring = outlets([4, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34]);
const site = (tap, cgs = 30, extra = {}) => ({ pt: [80.2, 16.9], score: 70, cng: { d: 4 }, cgs: { d: cgs }, tapoff: { d: tap }, cascadeOutlets: ring, cng50: 15, tapCluster: { radiusKm: 25, plants: 1, tpd: 10 }, ...extra });

test('weights keep offtake equal to feedstock and add to 100; manual mode keeps the legacy set', () => {
  assert.equal(SITE_WEIGHTS.offtake, SITE_WEIGHTS.feedstock);
  assert.equal(Object.values(SITE_WEIGHTS).reduce((a, b) => a + b, 0), 100);
  assert.equal(Object.values(LEGACY_WEIGHTS).reduce((a, b) => a + b, 0), 100);
});

// Physical route costs only: compression/transport payments (7.3a) are set to zero here and tested in model73a.test.js.
const noPay = { tpd: 15, scoringModel: '8.5', deliveryCreditKg: 0, manualOverrides: { deliveryCreditKg: true } };

test('sites within trunk reach keep trunk deliveryMode and a Model 9.0 route plan', () => {
  // Model 9.0: offtake certainty is flat when trunk is in reach; route engine may pick trunk or a trunk-legged blend.
  const near = evaluateSite(noPay, live, site(1.5)), far = evaluateSite(noPay, live, site(15));
  assert.equal(near.score.parts.feedstock.v, far.score.parts.feedstock.v, 'feedstock is identical');
  assert.equal(near.inputs.deliveryMode, 'trunk');
  assert.equal(far.inputs.deliveryMode, 'trunk');
  assert.ok(near.inputs.routePlan?.chosen || near.scoreInputs?.routePlan?.chosen);
  assert.ok(far.inputs.routePlan?.chosen || far.scoreInputs?.routePlan?.chosen);
  assert.ok(['trunk', 'cgd', 'blend', 'cascade'].includes(near.score.strategy.bestRoute));
});

test('8.7 uses trunk from COD when tap is nearby; forever routes remain', () => {
  const A = evaluateSite({ ...noPay, deliveryMode: 'cascade' }, live, site(1.5));
  const T = A.score.strategy, routes = routeEconomics(A.inputs);
  assert.equal(T.routes.length, 3);
  assert.deepEqual(T.routes.map(r => r.mode).sort(), ['cascade', 'cgd', 'trunk']);
  assert.equal(T.bestRoute, 'trunk');
  assert.equal(T.selectedRoute, 'trunk');
  const trunk = routes.find(r => r.mode === 'trunk'), cascade = routes.find(r => r.mode === 'cascade');
  assert.ok(trunk.deliveryKg < cascade.deliveryKg, 'a 1.5 km spur is cheaper than trucking 15 TPD');
});

test('phased score basis resolves to the trunk delivery path in the summary', () => {
  const A = evaluateSite({ ...noPay, deliveryMode: 'cascade' }, live, site(1.5));
  assert.equal(A.score.strategy.bestRoute, 'trunk');
  assert.equal(A.basisRoute, A.score.strategy.bestRoute);
  assert.equal(A.basisRoute, 'trunk');
  // 9.1: basis money follows the chosen option (often a trunk-legged blend), not pure trunk.
  const chosen = A.routes?.find(r => r.chosen);
  assert.ok(chosen, 'routes[] includes the chosen option');
  assert.ok(Math.abs(A.basisEconomics.marginKg - chosen.margin) < 0.05);
  assert.equal(A.basisEconomics.marginKg, A.economics.marginKg);
  assert.equal(deliveryPathMode(A), 'trunk');
  assert.equal(deliveryPathLabel(A), 'Trunk pipeline');
  const html = decisionBriefHTML(A);
  assert.match(html, /Delivery path<\/span><b>Trunk pipeline<\/b>/);
  assert.doesNotMatch(html, /Delivery path<\/span><b>Cascade<\/b>/);
  assert.doesNotMatch(html, /Delivery path<\/span><b>Interim/i);
  assert.match(html, new RegExp(A.basisEconomics.marginKg.toFixed(2).replace('.', '\\.')));
  assert.doesNotMatch(html, /Your plan:/i);
  assert.ok(A.decision.verify.find(v => v.k === 'economics'));
});

test('Delivery path at 0.8 km tap-off is trunk (or trunk-legged blend), not cascade-only', () => {
  const near = { pt: [80.249986, 16.883174], score: 70, cng: { d: 4 }, cgs: { d: 30 }, tapoff: { d: 0.8 }, cascadeOutlets: ring, cng50: 15, tapCluster: { radiusKm: 25, plants: 1, tpd: 10 } };
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0', deliveryMode: 'cascade', manualOverrides: { deliveryMode: true } }, live, near);
  assert.ok(['trunk', 'blend'].includes(A.score.strategy.bestRoute) || A.score.strategy.bestRoute === 'trunk');
  const path = deliveryPathMode(A);
  assert.ok(path === 'trunk' || path === 'blend', `path ${path}`);
  assert.doesNotMatch(deliveryPathLabel(A), /^Cascade$/);
  const html = decisionBriefHTML(A);
  assert.doesNotMatch(html, /Delivery path<\/span><b>Cascade<\/b>/);
});

test('Model 8.7 trunk score basis when injection target is trunk', () => {
  const near = { pt: [80.249986, 16.883174], score: 70, cng: { d: 4 }, cgs: { d: 30 }, tapoff: { d: 0.8 }, cascadeOutlets: ring, cng50: 15, tapCluster: { radiusKm: 25, plants: 1, tpd: 10 } };
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, near);
  assert.equal(A.inputs.deliveryMode, 'trunk');
  assert.equal(A.score.strategy.bestRoute, 'trunk');
  assert.equal(A.inputs.pipelineTarget, 'trunk');
  assert.equal(deliveryPathMode(A), 'trunk');
  assert.equal(deliveryPathLabel(A), 'Trunk pipeline');
  const html = decisionBriefHTML(A);
  assert.match(html, /Delivery path<\/span><b>Trunk pipeline<\/b>/);
  assert.doesNotMatch(html, /Delivery path<\/span><b>Cascade<\/b>/);
  assert.doesNotMatch(html, /Delivery path<\/span><b>Interim/i);
  assert.doesNotMatch(html, /Your plan:/i);
});

test('8.5 confirmed offtake fixes the score basis to the contracted route', () => {
  const routes = [{ mode: 'cascade', marginKg: 4 }, { mode: 'trunk', marginKg: 10 }, { mode: 'cgd', marginKg: 6 }], analysis = { tapoff: { d: 2 }, cgs: { d: 20 } };
  assert.equal(strategicRoute({ routes, analysis, tpd: 15, deliveryMode: 'cascade', scoringModel: '8.5' }).best.mode, 'trunk');
  assert.equal(strategicRoute({ routes, analysis, tpd: 15, deliveryMode: 'cascade', scoringModel: '8.5', evidence: { offtake: true } }).best.mode, 'cascade');
});

test('8.5 forever-route fallback follows GAIL preference and keeps highest-margin context', () => {
  const routes = [{ mode: 'cascade', marginKg: 38 }, { mode: 'cgd', marginKg: 25 }, { mode: 'trunk', marginKg: 35 }];
  const near = { routes, tpd: 15, analysis: { tapoff: { d: 0.8 }, cgs: { d: 30 } }, scoringModel: '8.5' }, R = strategicRoute(near);
  assert.equal(R.best.mode, 'trunk', 'trunk within reach is preferred even though cascade shows a higher margin');
  assert.equal(R.highestMargin.mode, 'cascade');
  assert.equal(gailRoute(near, R).mode, R.best.mode, 'economics and offtake use the same route');
  const farTap = { routes, tpd: 15, analysis: { tapoff: { d: 60 }, cgs: { d: 30 } }, scoringModel: '8.5' };
  assert.equal(strategicRoute(farTap).best.mode, 'cgd', 'trunk out of reach: CGD within 40 km comes next');
  assert.equal(strategicRoute({ routes, tpd: 15, analysis: { tapoff: { d: 60 }, cgs: { d: 90 } }, scoringModel: '8.5' }).best.mode, 'cascade');
  assert.equal(strategicRoute({ routes: [{ mode: 'trunk', marginKg: -3 }, { mode: 'cascade', marginKg: 5 }], tpd: 15, analysis: { tapoff: { d: 1 } }, scoringModel: '8.5' }).best.mode, 'cascade', 'a loss-making trunk does not qualify');
});

test('9.0 Running cost scores lower net all-in higher', () => {
  const low = economicsFactors(
    { scoringModel: '9.0', tpd: 15, economics: { costs: { feedstock: 28, power: 10, capital: 18 }, costKg: 55 } },
    { best: { mode: 'trunk', costKg: 55, feedKg: 28, powerKg: 10, capitalKg: 18, deliveryKg: -1 } },
  );
  const high = economicsFactors(
    { scoringModel: '9.0', tpd: 15, economics: { costs: { feedstock: 38, power: 16, capital: 28 }, costKg: 90 } },
    { best: { mode: 'cascade', costKg: 90, feedKg: 38, powerKg: 16, capitalKg: 28, deliveryKg: 8 } },
  );
  assert.equal(low.length, 1);
  assert.ok(low[0].value > high[0].value);
  const missing = economicsFactors({ scoringModel: '9.0' }, { best: null });
  assert.equal(missing[0].known, false);
  assert.equal(missing[0].value, 0.5);
});

test('Model 9.0 Running cost is a single net-all-in factor (no margins)', () => {
  const f = economicsFactors({
    priceKg: 100, scoringModel: '9.0', tpd: 15, days: 330, utilisationPct: 90, interestPct: 10, years: 15,
    economics: { costs: { feedstock: 28, power: 12, capital: 20 }, costKg: 60, annualKg: 15*1000*330*0.9 },
    estimates: { inputs: { landCapexCr: 2, waterCapexLakh: 20, floodMitigation: false } },
  }, { best: { mode: 'trunk', marginKg: 30, downsideMargin: 5, feedKg: 28, powerKg: 12, capitalKg: 20, deliveryGrossKg: 1.5, deliveryKg: -0.5, creditKg: 2, costKg: 60 } });
  assert.equal(f.length, 1);
  assert.ok(f.every(x => !/margin/i.test(x.label)));
  assert.equal(f[0].weight, 100);
});

test('route economics still expose gross delivery and GAIL credits', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '9.0', deliveryMode: 'cascade', manualOverrides: { deliveryMode: true } }, live, site(1.5));
  const trunk = A.score.strategy.routes.find(r => r.mode === 'trunk');
  const cascade = A.score.strategy.routes.find(r => r.mode === 'cascade');
  assert.ok(trunk.deliveryGrossKg > 0 && cascade.deliveryGrossKg > 0);
  assert.ok(cascade.creditKg > trunk.creditKg, 'cascade still earns larger payments');
});

test('9.0 offtake: pipeline in reach scores higher certainty than thin cascade', () => {
  const base = { scoringModel: '9.0', estimates: { inputs: { cascadePlan: { outletsUsed: 15, weightedKm: 20, shortfallPct: 0 } } }, tpd: 15 };
  const val = (A, plan) => Object.fromEntries(offtakeFactors({ ...base, ...(plan ? { estimates: { inputs: { cascadePlan: plan } } } : {}), analysis: A }, { best: { mode: A.tapoff?.d <= 20 ? 'trunk' : 'cascade' } }).map(x => [x.label, x.value]));
  const near = val({ tapoff: { d: 1, f: { properties: { status: 'commissioned' } } }, cgs: { d: 50 }, tapCluster: { radiusKm: 25, plants: 1, tpd: 10 } });
  const thin = val({ tapoff: { d: 60 }, cgs: { d: 80 } }, { outletsUsed: 3, weightedKm: 60, shortfallPct: 70 });
  assert.ok(near['Offtake certainty'] >= thin['Offtake certainty']);
});

test('Model 9.0 offtake has one certainty factor', () => {
  const f = offtakeFactors({
    scoringModel: '9.0', tpd: 15,
    analysis: { tapoff: { d: 1, f: { properties: { status: 'commissioned' } } }, cgs: { d: 50 }, tapCluster: { plants: 1, tpd: 12 }, ga: { residual_tpd: 27 } },
    estimates: { inputs: { cascadePlan: { outletsUsed: 15, weightedKm: 20, shortfallPct: 0 } } },
  }, { best: { mode: 'trunk' } });
  assert.deepEqual(f.map(x => x.label), ['Offtake certainty']);
  assert.equal(f[0].weight, 100);
  assert.ok(f[0].value >= 0.8);
});

test('GA residual still contributes nothing to the strategic score', () => {
  const a = evaluateSite({ tpd: 15 }, live, site(1.5, 30, { ga: { residual: 0 } })), b = evaluateSite({ tpd: 15 }, live, site(1.5, 30, { ga: { residual: 999 } }));
  assert.equal(a.score.score, b.score.score);
});

test('manual mode without estimates is unchanged', () => {
  const s = siteScore({ analysis: { score: 100 }, tpd: 15 });
  assert.equal(s.of, 4);
  assert.equal(s.weights, LEGACY_WEIGHTS);
});
