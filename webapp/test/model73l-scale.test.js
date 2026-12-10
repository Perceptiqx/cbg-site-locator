import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { SCORE_MODEL_VERSION } from '../src/sitescore.js';
import { ESTIMATION_VERSION } from '../src/estimation.js';
import { MODEL_85_VERSION } from '../src/config/scoring-mode.js';

const mk = (landFrac, depth, cng, tap, ga) => {
  const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17, lon: 80, latest: { depth, t: '2026-11-25' }, last_year: { depth: depth - 0.5 }, age_days: 4 }));
  const live = { place: { state: 'Andhra Pradesh', district: 'NTR' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * landFrac }])) }, gw: { stations: wells, category: { category: depth > 15 ? 'semi_critical' : 'safe' } } };
  return evaluateSite({ tpd: 15, scoringModel: '8.5' }, live, { pt: [80.2369, 16.8874], score: 80, cng: { d: cng }, mother: { d: 15 }, cgs: { d: cng }, tapoff: { d: tap }, cng50: 4, ga: { code: '5.06', residual_tpd: ga } }, null, { withSensitivity: false });
};
const parts = A => Object.fromEntries(Object.entries(A.score.parts).map(([k, p]) => [k, Math.round((p.v ?? p.value) * 100)]));

test('8.5 version constants are current', () => {
  assert.equal(SCORE_MODEL_VERSION, 'screening-8.8.1');
  assert.equal(ESTIMATION_VERSION, 'screening-8.8.1');
  assert.equal(MODEL_85_VERSION, '8.8.1');
});

test('8.5 scores spread across good, mid, weak and poor sites', () => {
  const good = mk(0.6, 6, 10, 0.7, 13.9).score.score;
  const mid = mk(0.25, 10, 30, 12, 8).score.score;
  const weak = mk(0.08, 18, 60, 30, 3).score.score;
  const poor = mk(0.03, 30, 120, 60, 1).score.score;
  assert.ok(good >= 55 && good < 90, `good site ${good}`);
  assert.ok(good - mid >= 8, `good and mid separated: ${good} vs ${mid}`);
  assert.ok(mid >= 40 && mid <= 85, `mid ${mid}`);
  assert.ok(weak <= 42 && weak >= poor, `weak/poor ${weak}/${poor}`);
});

test('8.5 Location cost and feedstock stay discriminating', () => {
  const mid = mk(0.25, 10, 30, 12, 8);
  const P = parts(mid);
  assert.ok(P.economics < 95 && P.economics > 25, `location cost ${P.economics}`);
  assert.ok(P.feedstock < 65 && P.feedstock > 15, `feedstock ${P.feedstock}`);
  const ideal = mk(0.8, 4, 5, 0.2, 20).score.score;
  const good = mk(0.6, 6, 10, 0.7, 13.9).score.score;
  assert.ok(ideal >= good, `ideal ${ideal} vs good ${good}`);
});
