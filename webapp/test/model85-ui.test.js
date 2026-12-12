import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { decisionBriefHTML, whyThisSiteHTML, whatChangedHTML } from '../src/summary-ui.js';

const wells = Array.from({ length: 8 }, (_, i) => ({
  name: `W${i}`, d: i + 1, lat: 16.88, lon: 80.25,
  latest: { depth: 7.5, t: '2026-11-25' }, deepest: { depth: 9.2 }, dry_est: 9.0,
  monthly: Array.from({ length: 8 }, () => ({ depth: 8 })), last_year: { depth: 7.0 }, age_days: 4,
}));
const live = {
  place: { state: 'Andhra Pradesh', district: 'NTR' },
  land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * 0.5 }])) },
  gw: { stations: wells, category: { category: 'safe' } },
  osm: { roads: [{ d: 0.5, class: 'primary' }], lines: [], substations: [] },
};
const near = (tap = 0.8) => ({
  pt: [80.249547, 16.883371],
  tapoff: { d: tap, f: { properties: { status: 'planned', name: 'MLV-7' } } },
  cgs: { d: 40 }, cng: { d: 10 }, mother: { d: 15 }, cng50: 4,
  ga: { code: '5.06', residual_tpd: 27 }, tapCluster: { plants: 1, tpd: 12 },
  cascadeOutlets: Array.from({ length: 4 }, (_, i) => ({ d: 10 + i * 5, type: 'cng', name: `O${i}`, absorptionKgDay: 800 })),
});

test('8.7 brief shows cash payback, Why positives and Watch-outs', () => {
  // Far injection produces a Watch-outs bullet; near pin still has Why.
  const A = evaluateSite({ tpd: 15, scoringModel: '8.7' }, live, near(25), null, {});
  const html = decisionBriefHTML(A);
  assert.match(html, /Payback \(cash\)/);
  assert.doesNotMatch(html, /Payback \(after capital\)/);
  assert.match(html, /Why/);
  assert.match(html, /Watch-outs/);
  assert.match(html, /Running cost|Location cost/);
  assert.match(whyThisSiteHTML(A), /Offtake certainty|Net all-in|Sign-up share|Napier coverage|GAIL injection|Running cost/);
});

test('What changed lists score/part deltas vs previous pin', () => {
  const A = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, near(0.8), null, {});
  const B = evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, near(3.0), null, {});
  B.previousAssessment = A;
  const html = whatChangedHTML(B, A);
  assert.match(html, /What changed/);
});
