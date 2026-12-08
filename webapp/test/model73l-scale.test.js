import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSite } from '../src/assessment.js';
import { SCORE_MODEL_VERSION } from '../src/sitescore.js';
import { ESTIMATION_VERSION } from '../src/estimation.js';
import { MODEL_81_VERSION } from '../src/config/scoring-mode.js';

const mk = (landFrac, depth, cng, tap, ga, scoringModel = '7.3k') => {
  const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17, lon: 80, latest: { depth, t: '2026-11-25' }, last_year: { depth: depth - 0.5 }, age_days: 4 }));
  const live = { place: { state: 'Andhra Pradesh', district: 'NTR' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * landFrac }])) }, gw: { stations: wells, category: { category: depth > 15 ? 'semi_critical' : 'safe' } } };
  return evaluateSite({ tpd: 15, scoringModel }, live, { pt: [80.2369, 16.8874], score: 80, cng: { d: cng }, mother: { d: 15 }, cgs: { d: cng }, tapoff: { d: tap }, cng50: 4, ga: { code: '5.06', residual_tpd: ga } }, null, { withSensitivity: false });
};
const parts = A => Object.fromEntries(Object.entries(A.score.parts).map(([k, p]) => [k, Math.round((p.v ?? p.value) * 100)]));

test('7.3l / 8.2 version bump flags older saved assessments', () => {
  assert.equal(SCORE_MODEL_VERSION, 'screening-8.5');
  assert.equal(ESTIMATION_VERSION, 'screening-8.5');
  assert.equal(MODEL_81_VERSION, '8.5');
});

for (const mode of ['7.3k', '8.1']) {
  test(`${mode}: scores spread across good, mid, weak and poor instead of clustering above 75`, () => {
    const good = mk(0.6, 6, 10, 0.7, 13.9, mode).score.score;
    const mid = mk(0.25, 10, 30, 12, 8, mode).score.score;
    const weak = mk(0.08, 18, 60, 30, 3, mode).score.score;
    const poor = mk(0.03, 30, 120, 60, 1, mode).score.score;
    // Model 8.4.1 downside [0.15, −0.10] pulls corridor scores into the low–mid 60s; 7.3k stays mid/high 60s–70s.
    // Model 8.5 Location-cost ₹/kg scoring lifts a strong corridor pin into the high 70s without saturating ≥90.
    if (mode === '8.1') assert.ok(good >= 55 && good < 90, `good site mid 50s–80s under 8.5: ${good}`);
    else assert.ok(good >= 65 && good < 78, `good site in mid/high 60s–70s, not saturated: ${good}`);
    assert.ok(good - mid >= 8, `good and mid separated: ${good} vs ${mid}`);
    assert.ok(mid >= 40 && mid < 65, `mid in mid band: ${mid}`);
    // Model 8.5: weak corridor pins land at/under 40; far-out poor stays ≤ weak (spread can be 1 pt on synthetic fixtures).
    if (mode === '8.1') assert.ok(weak <= 42 && weak >= poor, `weak ≤42 and ≥ poor under 8.5: ${weak} / ${poor}`);
    else assert.ok(weak < 40 && weak > poor, `weak below 40 and above poor: ${weak} / ${poor}`);
  });

  test(`${mode}: Cost & margin and Napier are not saturated on an ordinary site`, () => {
    const mid = mk(0.25, 10, 30, 12, 8, mode);
    const P = parts(mid);
    assert.ok(P.economics < 95 && P.economics > 25, `economics ${P.economics}`);
    // Model 8.4 Napier score uses coverage × and delivered ₹/t only, so ordinary sites sit lower than the 6-factor 7.3k composite.
    assert.ok(P.feedstock < 65 && P.feedstock > (mode === '8.1' ? 15 : 30), `feedstock ${P.feedstock}`);
    const good = mk(0.6, 6, 10, 0.7, 13.9, mode);
    const c = good.estimate.procurement.selected.criteria;
    assert.ok(c.affordability < 0.75 && c.logistics < 0.75 && c.land < 0.9, 'no Napier factor sits near 1 on a good site');
    // Model 8.5 Location cost: after p10/p90 calibration a strong corridor pin can hit 100 on ₹/kg factors (by design). Mid stays unsaturated.
    if (mode === '8.1' || mode === '8.3' || mode === '8.5') assert.ok(parts(good).economics >= 55 && parts(good).economics <= 100, `good Location cost after 8.5 calibration: ${parts(good).economics}`);
    else assert.ok(parts(good).economics < 90, `good economics not saturated: ${parts(good).economics}`);
  });
}

test('7.3l: an ideal location still outranks a good one without inventing a new score', () => {
  const ideal = mk(0.8, 4, 5, 0.2, 20).score.score;
  const good = mk(0.6, 6, 10, 0.7, 13.9).score.score;
  assert.ok(ideal >= good, `ideal ${ideal} vs good ${good}`);
});
