// screening-7.2: cost & margin part on the best route, pipeline access, cascade market depth and cluster potential.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite, routeEconomics } from '../src/assessment.js';
import { siteScore, economicsFactors, offtakeFactors, strategicRoute, gailRoute, constraints, SITE_WEIGHTS, LEGACY_WEIGHTS } from '../src/sitescore.js';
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
const noPay = { tpd: 15, scoringModel: '7.3l', deliveryCreditKg: 0, manualOverrides: { deliveryCreditKg: true } };

test('a site 1.5 km from the tap-off outscores the same site 10 km and 25 km away', () => {
  const near = evaluateSite(noPay, live, site(1.5)), mid = evaluateSite(noPay, live, site(10.3)), far = evaluateSite(noPay, live, site(25, 45));
  assert.equal(near.score.parts.feedstock.v, far.score.parts.feedstock.v, 'feedstock is identical');
  assert.ok(near.score.score > mid.score.score && mid.score.score > far.score.score);
  assert.ok(near.score.score - far.score.score >= 8, `near ${near.score.score} vs far ${far.score.score}`);
  assert.ok(near.score.parts.economics.v > mid.score.parts.economics.v);
  assert.ok(near.score.parts.offtake.v > mid.score.parts.offtake.v);
});

test('cost & margin uses the best of the three routes even when the plan is cascade', () => {
  const A = evaluateSite({ ...noPay, deliveryMode: 'cascade' }, live, site(1.5));
  const T = A.score.strategy, routes = routeEconomics(A.inputs);
  assert.equal(T.routes.length, 3);
  const best = routes.reduce((b, r) => r.marginKg > b.marginKg ? r : b);
  assert.equal(T.bestRoute, best.mode);
  assert.equal(T.selectedRoute, 'cascade');
  const trunk = routes.find(r => r.mode === 'trunk'), cascade = routes.find(r => r.mode === 'cascade');
  assert.ok(trunk.deliveryKg < cascade.deliveryKg, 'a 1.5 km spur is cheaper than trucking 15 TPD');
});

test('when planned route differs from best route, chip strip and economics constraints match basisRoute', () => {
  const A = evaluateSite({ ...noPay, deliveryMode: 'cascade' }, live, site(1.5));
  assert.notEqual(A.score.strategy.bestRoute, 'cascade');
  assert.equal(A.basisRoute, A.score.strategy.bestRoute);
  assert.equal(A.basisRoute, 'trunk');
  assert.ok(Math.abs(A.basisEconomics.marginKg - A.score.strategy.routes.find(r => r.mode === A.basisRoute).marginKg) < 0.05);
  assert.notEqual(A.basisEconomics.marginKg, A.economics.marginKg);
  assert.equal(deliveryPathMode(A), 'trunk');
  assert.equal(deliveryPathLabel(A), 'Trunk pipeline');
  const html = decisionBriefHTML(A);
  assert.match(html, /Delivery path<\/span><b>Trunk pipeline<\/b>/);
  assert.doesNotMatch(html, /Delivery path<\/span><b>Cascade<\/b>/);
  assert.doesNotMatch(html, /Delivery path<\/span><b>Interim/i);
  assert.match(html, new RegExp(A.basisEconomics.marginKg.toFixed(2).replace('.', '\\.')));
  assert.match(html, /Your plan:.*Cascade/i);
  assert.match(html, new RegExp(A.economics.marginKg.toFixed(2).replace('.', '\\.')));
  // Economics constraints use basis margins, not the plan-route cascade figure
  const blockers = constraints(A.score, A.scoreInputs);
  const econ = blockers.filter(c => c.kind === 'economics');
  for (const c of econ) {
    if (/Base margin/.test(c.text)) assert.match(c.text, new RegExp(Math.abs(A.basisEconomics.marginKg).toFixed(2)));
    if (/Downside margin/.test(c.text)) assert.match(c.text, new RegExp(Math.abs(A.basisEconomics.downsideMargin).toFixed(2)));
  }
  assert.match(A.decision.verify.find(v => v.k === 'economics').text, /Trunk pipeline/);
});

test('Delivery path shows Trunk pipeline when bestRoute is trunk (0.8 km tap-off), not Cascade', () => {
  const near = { pt: [80.249986, 16.883174], score: 70, cng: { d: 4 }, cgs: { d: 30 }, tapoff: { d: 0.8 }, cascadeOutlets: ring, cng50: 15, tapCluster: { radiusKm: 25, plants: 1, tpd: 10 } };
  const A = evaluateSite({ tpd: 15, scoringModel: '7.3l', deliveryMode: 'cascade', manualOverrides: { deliveryMode: true } }, live, near);
  assert.equal(A.score.strategy.bestRoute, 'trunk');
  assert.equal(A.basisRoute, 'trunk');
  assert.match(A.score.parts.economics.short, /Trunk pipeline/);
  assert.equal(deliveryPathLabel(A), 'Trunk pipeline');
  const html = decisionBriefHTML(A);
  assert.match(html, /Delivery path<\/span><b>Trunk pipeline<\/b>/);
  assert.doesNotMatch(html, /Delivery path<\/span><b>Cascade<\/b>/);
});

test('Model 8.2 interim score basis still shows Trunk pipeline on Delivery path when injection target is trunk', () => {
  const near = { pt: [80.249986, 16.883174], score: 70, cng: { d: 4 }, cgs: { d: 30 }, tapoff: { d: 0.8 }, cascadeOutlets: ring, cng50: 15, tapCluster: { radiusKm: 25, plants: 1, tpd: 10 } };
  const A = evaluateSite({ tpd: 15, scoringModel: '8.2' }, live, near);
  assert.equal(A.inputs.deliveryMode, 'interim');
  assert.equal(A.score.strategy.bestRoute, 'interim');
  assert.equal(A.inputs.pipelineTarget, 'trunk');
  assert.equal(deliveryPathMode(A), 'trunk');
  assert.equal(deliveryPathLabel(A), 'Trunk pipeline');
  const html = decisionBriefHTML(A);
  assert.match(html, /Delivery path<\/span><b>Trunk pipeline<\/b>/);
  assert.doesNotMatch(html, /Delivery path<\/span><b>Cascade<\/b>/);
  assert.doesNotMatch(html, /Delivery path<\/span><b>Interim/i);
  // Model 8.4.1: hide Your plan when it equals the score-basis route (both interim).
  assert.doesNotMatch(html, /Your plan:/i);
});

test('confirmed offtake fixes the score basis to the contracted route', () => {
  const routes = [{ mode: 'cascade', marginKg: 4 }, { mode: 'trunk', marginKg: 10 }, { mode: 'cgd', marginKg: 6 }], analysis = { tapoff: { d: 2 }, cgs: { d: 20 } };
  assert.equal(strategicRoute({ routes, analysis, deliveryMode: 'cascade', scoringModel: '7.3l' }).best.mode, 'trunk');
  assert.equal(strategicRoute({ routes, analysis, deliveryMode: 'cascade', scoringModel: '7.3l', evidence: { offtake: true } }).best.mode, 'cascade');
});

test('7.3k: the costed route is the GAIL route that earns the offtake credit, not the highest-margin route', () => {
  const routes = [{ mode: 'cascade', marginKg: 38 }, { mode: 'cgd', marginKg: 25 }, { mode: 'trunk', marginKg: 35 }];
  const near = { routes, analysis: { tapoff: { d: 0.8 }, cgs: { d: 30 } }, scoringModel: '7.3l' }, R = strategicRoute(near);
  assert.equal(R.best.mode, 'trunk', 'trunk within reach is preferred even though cascade shows a higher margin');
  assert.equal(R.highestMargin.mode, 'cascade');
  assert.equal(gailRoute(near, R).mode, R.best.mode, 'economics and offtake use the same route');
  const farTap = { routes, analysis: { tapoff: { d: 60 }, cgs: { d: 30 } }, scoringModel: '7.3l' };
  assert.equal(strategicRoute(farTap).best.mode, 'cgd', 'trunk out of reach: CGD within 40 km comes next');
  assert.equal(strategicRoute({ routes, analysis: { tapoff: { d: 60 }, cgs: { d: 90 } }, scoringModel: '7.3l' }).best.mode, 'cascade');
  assert.equal(strategicRoute({ routes: [{ mode: 'trunk', marginKg: -3 }, { mode: 'cascade', marginKg: 5 }], analysis: { tapoff: { d: 1 } }, scoringModel: '7.3l' }).best.mode, 'cascade', 'a loss-making trunk does not qualify');
});

test('each cost element is scored against a fixed ₹/kg benchmark', () => {
  const f = r => Object.fromEntries(economicsFactors({ priceKg: 100, scoringModel: '7.3l' }, { best: { mode: 'trunk', marginKg: 30, downsideMargin: 5, deliveryGrossKg: 1.3, deliveryKg: -0.7, creditKg: 2, feedKg: 35, powerKg: 8, capitalKg: 12, ...r } }).map(x => [x.label, x.value]));
  const a = f({}), b = f({ deliveryGrossKg: 4.3, deliveryKg: -3.7, creditKg: 8, marginKg: 20 });
  assert.ok(a['Delivery cost-to-serve'] - b['Delivery cost-to-serve'] > 0.25, 'gross delivery difference is visible on one scale');
  assert.ok(a['Delivery cost-to-serve'] >= 0.85 && a['Delivery cost-to-serve'] <= 0.92, `1.3 ₹/kg trunk gross ≈ 85–90, got ${a['Delivery cost-to-serve']}`);
  assert.ok(b['Delivery cost-to-serve'] >= 0.55 && b['Delivery cost-to-serve'] <= 0.70, `~15 km cascade gross ≈ 65, got ${b['Delivery cost-to-serve']}`);
  assert.ok(a['Base margin, best route'] > b['Base margin, best route']);
  // Feedstock ₹35/kg on the 7.3l scale [18, 38] → 0.15.
  assert.ok(Math.abs(a['Feedstock cost'] - 0.15) < 1e-9);
  const missing = economicsFactors({ priceKg: 100, scoringModel: '7.3l' }, { best: null });
  assert.ok(missing.every(x => x.known === false && x.value === 0.5));
});

test('Model 8.5 Location cost scores five ₹/kg factors (no margins)', () => {
  const f = economicsFactors({
    priceKg: 100, scoringModel: '8.5', tpd: 15, days: 330, utilisationPct: 90, interestPct: 10, years: 15,
    economics: { costs: { feedstock: 28, power: 12 }, annualKg: 15*1000*330*0.9, digestate: { fomNetAnnual: 4e7 } },
    estimates: { inputs: { landCapexCr: 2, waterCapexLakh: 20, floodMitigation: false } },
  }, { best: { mode: 'trunk', marginKg: 30, downsideMargin: 5, feedKg: 28, powerKg: 12, deliveryGrossKg: 1.5, deliveryKg: -0.5, creditKg: 2 } });
  assert.equal(f.length, 5);
  assert.ok(f.every(x => !/margin/i.test(x.label)));
  assert.equal(f.reduce((s, x) => s + x.weight, 0), 100);
});

test('delivery scores gross cost-to-serve; payments stay out of the delivery factor', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '7.3l', deliveryMode: 'cascade', manualOverrides: { deliveryMode: true } }, live, site(1.5));
  const trunk = A.score.strategy.routes.find(r => r.mode === 'trunk');
  const cascade = A.score.strategy.routes.find(r => r.mode === 'cascade');
  assert.ok(trunk.deliveryGrossKg > 0 && cascade.deliveryGrossKg > 0);
  assert.ok(trunk.deliveryGrossKg < cascade.deliveryGrossKg, 'short trunk spur is cheaper gross than cascade haul');
  assert.ok(cascade.creditKg > trunk.creditKg, 'cascade still earns larger payments');
  const tf = economicsFactors({ priceKg: A.score.strategy.priceKg, scoringModel: '7.3l' }, { best: trunk }).find(f => f.label === 'Delivery cost-to-serve');
  const cf = economicsFactors({ priceKg: A.score.strategy.priceKg, scoringModel: '7.3l' }, { best: cascade }).find(f => f.label === 'Delivery cost-to-serve');
  assert.ok(tf.value > cf.value, 'gross scale ranks trunk above cascade on delivery');
  assert.match(tf.basis, /gross/i);
});

test('offtake rewards pipeline access, cascade depth and cluster partners separately', () => {
  const base = { scoringModel: '7.3l', estimates: { inputs: { cascadePlan: { outletsUsed: 15, weightedKm: 20, shortfallPct: 0 } } }, tpd: 15 };
  const val = (A, plan) => Object.fromEntries(offtakeFactors({ ...base, ...(plan ? { estimates: { inputs: { cascadePlan: plan } } } : {}), analysis: A }, { best: { mode: 'cascade' } }).map(x => [x.label, x.value]));
  const near = val({ tapoff: { d: 1, f: { properties: { status: 'commissioned' } } }, cgs: { d: 50 }, tapCluster: { radiusKm: 25, plants: 1, tpd: 10 } });
  const far = val({ tapoff: { d: 30, f: { properties: { status: 'commissioned' } } }, cgs: { d: 50 }, tapCluster: { radiusKm: 25, plants: 0, tpd: 0 } });
  assert.equal(near['Pipeline injection access'], 1);
  assert.equal(far['Pipeline injection access'], 0);
  assert.equal(near['GAIL cluster potential'], 1);
  assert.equal(far['GAIL cluster potential'], 0);
  const thin = val({ tapoff: { d: 1 } }, { outletsUsed: 3, weightedKm: 60, shortfallPct: 70 });
  assert.ok(thin['Cascade market depth'] < near['Cascade market depth']);
});

test('Model 8.5 offtake has four factors; injection at 1 km scores 100 on distance', () => {
  const f = offtakeFactors({
    scoringModel: '8.5', tpd: 15,
    analysis: { tapoff: { d: 1, f: { properties: { status: 'commissioned' } } }, cgs: { d: 50 }, tapCluster: { plants: 1, tpd: 12 }, ga: { residual_tpd: 27 } },
    estimates: { inputs: { cascadePlan: { outletsUsed: 15, weightedKm: 20, shortfallPct: 0 } } },
  }, { best: { mode: 'interim' } });
  assert.deepEqual(f.map(x => x.label), ['Injection distance', 'Route feasible', 'Capacity headroom', 'Interim cascade depth']);
  assert.equal(f[0].weight, 60);
  assert.equal(f[0].value, 1);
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
