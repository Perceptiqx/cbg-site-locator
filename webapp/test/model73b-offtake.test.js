import test from 'node:test';
import assert from 'node:assert/strict';
import { offtakeFactors } from '../src/sitescore.js';
import { normaliseInputs } from '../src/engine.js';

const factors = extra => offtakeFactors({
  scoringModel: '9.0',
  tpd: 15,
  analysis: { tapoff: { d: 2 }, cgs: { d: 50 }, ga: { residual_tpd: 30 }, tapCluster: { tpd: 0, plants: 0 } },
  estimates: { inputs: { cascadePlan: { outletsUsed: 6, weightedKm: 25, shortfallPct: 0 } } },
  ...extra,
}, { best: { mode: 'trunk' } });

test('offtake arrangement defaults to none and rejects unknown values', () => {
  assert.equal(normaliseInputs({}).offtakeArrangement, 'none');
  assert.equal(normaliseInputs({ offtakeArrangement: 'maybe' }).offtakeArrangement, 'none');
  assert.equal(normaliseInputs({ offtakeArrangement: 'firm' }).offtakeArrangement, 'firm');
});

test('9.0 offtake uses certainty, not a legacy buyer-quantity factor', () => {
  const F = factors();
  assert.deepEqual(F.map(f => f.label), ['Offtake certainty']);
  assert.equal(F.reduce((sum, f) => sum + f.weight, 0), 100);
  const certainty = F.find(f => f.label === 'Offtake certainty');
  assert.ok(certainty.value >= 0.8);
  assert.match(certainty.basis, /certainty|pipeline|cascade/i);
});

test('legacy buyer-arrangement inputs do not change the 9.0 certainty score', () => {
  const none = factors();
  const entered = factors({ offtakeCoverage: 0.8, offtakeArrangement: 'reasonable_endeavours' });
  assert.deepEqual(entered, none);
});
