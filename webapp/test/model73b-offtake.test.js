import test from 'node:test';
import assert from 'node:assert/strict';
import { offtakeFactors } from '../src/sitescore.js';
import { normaliseInputs } from '../src/engine.js';
import { REASONABLE_ENDEAVOURS_FACTOR, GAIL_OFFTAKE } from '../src/config/model-config.js';

const qty = (I) => offtakeFactors({ scoringModel: '7.3l', analysis: { score: 80 }, ...I }, { best: { mode: 'cascade' } }).find(f => f.label === 'GAIL offtake quantity');

test('offtake arrangement defaults to none and rejects unknown values', () => {
  assert.equal(normaliseInputs({}).offtakeArrangement, 'none');
  assert.equal(normaliseInputs({ offtakeArrangement: 'maybe' }).offtakeArrangement, 'none');
  assert.equal(normaliseInputs({ offtakeArrangement: 'firm' }).offtakeArrangement, 'firm');
});

test('no entered quantity defaults to GAIL offtake on the preferred route', () => {
  const f = qty({ offtakeCoverage: null, tpd: 15, analysis: { score: 80, ga: { code: '5.06', residual_tpd: 30 } } });
  assert.equal(f.value, GAIL_OFFTAKE.credit.cascade); assert.notEqual(f.known, false);
  assert.match(f.basis, /Tripartite Agreement with GAIL/);
});

test('reasonable endeavours credits 0.4 of the accepted share; firm credits all of it', () => {
  assert.equal(REASONABLE_ENDEAVOURS_FACTOR, 0.4);
  const none = qty({ offtakeCoverage: 0.8 }), re = qty({ offtakeCoverage: 0.8, offtakeArrangement: 'reasonable_endeavours' }), firm = qty({ offtakeCoverage: 0.8, offtakeArrangement: 'firm' });
  assert.equal(none.value, 0.8); assert.equal(firm.value, 0.8); assert.ok(Math.abs(re.value - 0.32) < 1e-9);
  assert.notEqual(re.known, false); assert.notEqual(firm.known, false);
  assert.match(firm.basis, /firm arrangement \(entered, unconfirmed\)/);
  assert.match(qty({ offtakeCoverage: 0.8, offtakeArrangement: 'firm', evidence: { offtake: true } }).basis, /\(confirmed\)/);
});
