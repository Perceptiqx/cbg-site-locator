import test from 'node:test';
import assert from 'node:assert/strict';
import { hardGateBlocksScore } from '../src/sitescore.js';

test('hardGateBlocksScore: pending setback hides score', () => {
  assert.equal(hardGateBlocksScore([{ kind: 'setback', status: 'pending' }]), true);
});

test('hardGateBlocksScore: failed landUse hides score', () => {
  assert.equal(hardGateBlocksScore([{ kind: 'landUse', status: 'fail', ok: false }]), true);
});

test('hardGateBlocksScore: pass gates allow score', () => {
  assert.equal(hardGateBlocksScore([{ kind: 'setback', status: 'pass' }, { kind: 'landUse', status: 'review' }]), false);
});