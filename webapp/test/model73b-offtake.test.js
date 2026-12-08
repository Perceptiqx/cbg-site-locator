import test from 'node:test';
import assert from 'node:assert/strict';
import { offtakeFactors } from '../src/sitescore.js';
import { normaliseInputs } from '../src/engine.js';

const factors = extra => offtakeFactors({
  scoringModel: '8.5',
  tpd: 15,
  analysis: { tapoff: { d: 2 }, cgs: { d: 50 }, ga: { residual_tpd: 30 }, tapCluster: { tpd: 0, plants: 0 } },
  estimates: { inputs: { cascadePlan: { outletsUsed: 6, weightedKm: 25, shortfallPct: 0 } } },
  ...extra,
}, { best: { mode: 'interim' } });

test('offtake arrangement defaults to none and rejects unknown values', () => {
  assert.equal(normaliseInputs({}).offtakeArrangement, 'none');
  assert.equal(normaliseInputs({ offtakeArrangement: 'maybe' }).offtakeArrangement, 'none');
  assert.equal(normaliseInputs({ offtakeArrangement: 'firm' }).offtakeArrangement, 'firm');
});

test('8.5 offtake uses four access factors, not a legacy buyer-quantity factor', () => {
  const F = factors();
  assert.deepEqual(F.map(f => f.label), ['Injection distance', 'Route feasible', 'Capacity headroom', 'Interim cascade depth']);
  assert.equal(F.reduce((sum, f) => sum + f.weight, 0), 100);
  const distance = F.find(f => f.label === 'Injection distance');
  assert.ok(distance.value > 0.95 && distance.value < 1);
  assert.match(distance.basis, /2\.0 km/);
});

test('legacy buyer-arrangement inputs do not change the 8.5 access score', () => {
  const none = factors();
  const entered = factors({ offtakeCoverage: 0.8, offtakeArrangement: 'reasonable_endeavours' });
  assert.deepEqual(entered, none);
});
