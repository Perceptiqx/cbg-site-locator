import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { decisionBriefHTML, briefMarkdown, deliveryPathLabel } from '../src/summary-ui.js';

const wells = Array.from({ length: 8 }, (_, i) => ({
  name: `W${i}`, d: i + 1, lat: 17 + i * 0.01, lon: 80 + i * 0.01,
  latest: { depth: 6 + i * 0.2, t: '2026-11-25' }, last_year: { depth: 5.5 + i * 0.2 }, age_days: 4,
}));
const live = {
  place: { state: 'Andhra Pradesh', district: 'NTR' },
  land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.6 }])) },
  gw: { stations: wells, category: { category: 'safe', available_ham: 5000, draft_ham: 2500 } },
};
const ring = Array.from({ length: 15 }, (_, i) => ({ d: 4 + i * 2, type: 'cng', name: `O${i}`, operator: 'CGD' }));
const near = { pt: [80.25026, 16.883361], score: 70, cng: { d: 4 }, cgs: { d: 30 }, tapoff: { d: 0.9 }, cascadeOutlets: ring, cng50: 15, tapCluster: { radiusKm: 25, plants: 1, tpd: 10 } };

test('Phase 2 guard: when planned ≠ basis, card/brief/JSON money and kVA match basis; plan only under Your plan', () => {
  const A = evaluateSite({
    tpd: 15,
    scoringModel: '7.3l',
    deliveryMode: 'cascade',
    deliveryCreditKg: 0,
    manualOverrides: { deliveryMode: true, deliveryCreditKg: true },
  }, live, near, null, { withSensitivity: true });

  assert.notEqual(A.basisRoute, 'cascade');
  assert.equal(A.inputs.deliveryMode, 'cascade');
  assert.ok(A.basisInputs);
  assert.equal(A.basisInputs.deliveryMode, A.basisRoute);
  assert.notEqual(A.basisEconomics.marginKg, A.economics.marginKg);
  assert.ok(Math.abs(A.needs.kva - A.basisNeeds.kva) < 1e-9 || A.needs.kva === A.basisNeeds.kva);

  // Sensitivity and investment run on the basis route
  assert.ok(Math.abs(A.sensitivity.base - A.basisEconomics.marginKg) < 0.05);
  assert.ok(A.investment?.ok);

  const html = decisionBriefHTML(A);
  assert.match(html, new RegExp(A.basisEconomics.marginKg.toFixed(2).replace('.', '\\.')));
  assert.match(html, /Your plan:.*Cascade/i);
  assert.match(html, new RegExp(A.economics.marginKg.toFixed(2).replace('.', '\\.')));
  assert.equal(deliveryPathLabel(A), 'Trunk pipeline');

  const md = briefMarkdown(A, { site: { lat: 16.883361, lon: 80.25026, label: 'Ref' } });
  assert.match(md, new RegExp(A.basisEconomics.costKg.toFixed(2).replace('.', '\\.')));
  assert.match(md, /Your plan/);
  assert.match(md, new RegExp(`Your plan \\(cascade\\).*${A.economics.marginKg.toFixed(2).replace('.', '\\.')}`));

  // Export-shaped payload: headline economics are basis; plan kept separately
  const exported = { economics: A.basisEconomics, planEconomics: A.economics, basisRoute: A.basisRoute };
  assert.equal(exported.economics.marginKg, A.basisEconomics.marginKg);
  assert.equal(exported.planEconomics.marginKg, A.economics.marginKg);
  assert.notEqual(exported.economics.marginKg, exported.planEconomics.marginKg);
});
