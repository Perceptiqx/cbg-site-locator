import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { savedAssessment } from '../src/saved-assessments.js';
import { ESTIMATION_VERSION } from '../src/estimation.js';
import { SCORE_MODEL_VERSION } from '../src/sitescore.js';
import { PRICE_SCHEMES } from '../src/config/model-config.js';

const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17 + i * .01, lon: 80 + i * .01, latest: { depth: 6 + i * .2, t: '2026-11-25' }, last_year: { depth: 5.5 + i * .2 }, age_days: 4 }));
const live = { place: { state: 'Andhra Pradesh', district: 'NTR' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * .6 }])) }, gw: { stations: wells, category: { category: 'safe', available_ham: 5000, draft_ham: 2500 } }, osm: { substations: [{ name: '33/11 kV SS', kind: 'substation', d: 2.1, voltages_kv: [33, 11] }], lines: [{ name: '11 kV feeder', kind: 'line', d: .8, voltage_kv: 11 }] }, flood: { occurrencePct: 0, maxOccurrence500m: 0, hand: 9, ok: true } };
const analysis = r => ({ pt: [80.243, 16.887], score: 80, cng: { d: 10 }, mother: { d: 15 }, cgs: { d: 18 }, tapoff: { d: 1.5 }, cng50: 4, ga: { code: '5.06', residual_tpd: r } });

test('7.3 audit: on the trunk route (no GA cap) GA residual 0 vs 100 has zero effect on score, gates, verdict, economics and investment case', () => {
  const a = evaluateSite({ scoringModel: '7.3l', tpd: 15 }, live, analysis(0), null, { withSensitivity: true }), b = evaluateSite({ scoringModel: '7.3l', tpd: 15 }, live, analysis(100), null, { withSensitivity: true });
  for (const k of ['score', 'range', 'unresolvedRange', 'gates', 'parts', 'caps']) assert.deepEqual(a.score[k], b.score[k], k);
  const { flags: fa, ...da } = a.decision, { flags: fb, ...db } = b.decision;
  assert.deepEqual(da, db);
  assert.equal(a.economics.marginKg, b.economics.marginKg); assert.equal(a.economics.downsideMargin, b.economics.downsideMargin);
  assert.deepEqual(a.investment.scenarios.base.equityNpvCr, b.investment.scenarios.base.equityNpvCr);
  assert.equal(a.investment.decision, b.investment.decision);
  assert.equal(fa.length, 1); assert.equal(fb.length, 0);
});

test('7.3 audit: a saved 7.2 site is flagged for reassessment and reopens cleanly on the 7.3 model', () => {
  assert.equal(SCORE_MODEL_VERSION, 'screening-8.5'); assert.equal(ESTIMATION_VERSION, 'screening-8.5');
  const inputs72 = { tpd: 15, estimationVersion: 'screening-7.2', priceMmbtu: 2110, energyMmbtuKg: 0.05237, deliveryMode: 'cascade', mix: { napier: 100 } };
  const site = { inputs: inputs72, snapshot: { assessedAt: new Date().toISOString(), estimation: { version: 'screening-7.2' }, score: 77, economics: { marginKg: 20 }, gates: [] } };
  const saved = savedAssessment(site);
  assert.equal(saved.status, 'Older model — reassess'); assert.equal(saved.rankable, false); assert.equal(saved.score, 77);
  const A = evaluateSite({ ...inputs72, scoringModel: '7.3l' }, live, analysis(13.92), null, { withSensitivity: true });
  assert.equal(A.estimate.version, 'screening-7.3l'); // scoringModel 7.3l → activeModelVersion
  assert.equal(A.inputs.priceScheme, 'acp_gobardhan'); assert.equal(A.inputs.energyMmbtuKg, PRICE_SCHEMES.acp_gobardhan.mmbtuPerKg);
  assert.equal(A.inputs.priceBasisCorrected, true);
  assert.ok(Number.isFinite(A.score.score)); assert.ok(A.investment.ok);
  // Model 8.3: Penuganchiprolu pin sits in the Munneru screening extent → flood fail/review, not pass.
  const flood = A.score.gates.find(g => g.kind === 'flood');
  assert.ok(flood && flood.status !== 'pass', `expected observed-flood screen, got ${flood?.status}`);
  assert.ok(flood.text.match(/observed|munneru|Flood/i));
});
