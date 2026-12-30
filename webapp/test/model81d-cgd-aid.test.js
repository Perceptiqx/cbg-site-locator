import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
import { delivery } from '../src/engine.js';
import { cgdConnectivityAid } from '../src/delivery-model.js';

test('CGD connectivity aid: 50% of the pipe, steel norm cap Rs 50 lakh/km, max 75 km, skid excluded', () => {
  const lakh = 1e5;
  assert.equal(cgdConnectivityAid(10, 10 * 100 * lakh), 50 * lakh * 10, 'pipe at the planning rate: capped at 50 lakh/km');
  assert.equal(cgdConnectivityAid(10, 10 * 40 * lakh), 0.5 * 10 * 40 * lakh, 'pipe cheaper than the norm: half of the actual pipe');
  assert.equal(cgdConnectivityAid(100, 100 * 100 * lakh), 50 * lakh * 75, 'eligibility stops at 75 km');
  assert.equal(cgdConnectivityAid(0, 0), 0);
});

test('8.5 delivery aid lowers eligible CGD and standalone-trunk spur capital', () => {
  const base = { tpd: 15, deliveryMode: 'cgd', pipelineTarget: 'cgd', pipelineKm: 12, pipelineRateLakhKm: 100, injectionSkidLakh: 150 };
  const gross = 12 * 100 * 1e5 + 150 * 1e5;
  const A = delivery({ ...base, scoringModel: '8.5' });
  assert.equal(A.pipelineAidInr, 0.5 * 12 * 100 * 1e5);
  assert.equal(A.pipelineCapital, gross - A.pipelineAidInr);
  const trunk = delivery({ ...base, pipelineTarget: 'trunk', scoringModel: '8.5' });
  assert.ok(trunk.pipelineAidInr > 0, '8.5 applies spur support on standalone trunk');
});
