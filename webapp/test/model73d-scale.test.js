import test from 'node:test';
import assert from 'node:assert/strict';
import { SITE_SCORE_SCALES } from '../src/config/model-config.js';
import { economicsFactors } from '../src/sitescore.js';

const factors = r => economicsFactors({
  scoringModel: '8.5', tpd: 15, days: 330, utilisationPct: 90, interestPct: 10, years: 15,
  economics: { costs: { feedstock: r.feedKg, power: r.powerKg }, annualKg: 15 * 1000 * 330 * 0.9, digestate: { fomNetAnnual: 2e7 } },
  estimates: { inputs: { landCapexCr: 2, waterCapexLakh: 20, floodMitigation: false } },
}, { best: { mode: 'cascade', marginKg: 20, ...r }, routes: [], basis: 'test' });
const val = (F, label) => F.find(f => f.label.startsWith(label)).value;

test('8.5 Location cost uses calibrated p10/p90 scales (flat factors listed)', () => {
  for (const key of ['feedstockInrPerKg', 'deliveryGrossInrPerKg', 'powerInrPerKg', 'siteWorksInrPerKg', 'fomCreditInrPerKg']) {
    assert.ok(Number.isFinite(SITE_SCORE_SCALES[key].p10), key);
    assert.ok(Number.isFinite(SITE_SCORE_SCALES[key].p90), key);
  }
  assert.ok(SITE_SCORE_SCALES.deliveryGrossInrPerKg.p10 < SITE_SCORE_SCALES.deliveryGrossInrPerKg.p90);
  assert.ok(SITE_SCORE_SCALES.powerInrPerKg.p10 < SITE_SCORE_SCALES.powerInrPerKg.p90);
  assert.ok(SITE_SCORE_SCALES.excludedFactors?.includes('feedstockInrPerKg'));
});

test('8.5 Location cost has five factors; flat ones dropped (weight 0)', () => {
  const F = factors({ feedKg: 28, deliveryGrossKg: 2, powerKg: 10 });
  assert.deepEqual(F.map(f => f.label), ['Delivered feedstock ₹/kg', 'Delivery ₹/kg (gross)', 'Power ₹/kg', 'Site works ₹/kg', 'FOM credit ₹/kg']);
  assert.ok(F.filter(f => f.dropped).length >= 1);
  assert.equal(F.filter(f => !f.dropped).reduce((sum, f) => sum + f.weight, 0), 45); // delivery 30 + power 15
  assert.ok(!F.some(f => /margin/i.test(f.label)));
});

test('lower ₹/kg costs score higher under 8.5 (spanning factors)', () => {
  const low = factors({ feedKg: 25, deliveryGrossKg: 1, powerKg: 8 });
  const high = factors({ feedKg: 38, deliveryGrossKg: 5, powerKg: 16 });
  for (const label of ['Delivery', 'Power']) {
    assert.ok(val(low, label) > val(high, label), label);
  }
  assert.equal(low.find(f => f.label.startsWith('Delivered feedstock')).dropped, true);
});
