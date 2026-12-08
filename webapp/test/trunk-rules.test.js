import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };

import { trunkFeasibility, routeUsable } from '../src/sitescore.js';
import { delivery } from '../src/engine.js';
import { cgdConnectivityAid } from '../src/delivery-model.js';
import { GAIL_OFFTAKE, cfg } from '../src/config/model-config.js';

const G = cfg('gail_offtake');
const routes = [
  { mode: 'trunk', marginKg: 20, deliveryKg: -0.5 },
  { mode: 'cgd', marginKg: 15 },
  { mode: 'cascade', marginKg: 18 },
];

test('gail_offtake carries standalone trunk constants', () => {
  assert.equal(G.trunkStandaloneMinTpd, 10);
  assert.equal(G.trunkStandaloneAid, true);
  assert.deepEqual(G.injectionPointCapacityTpd, {});
  assert.equal(GAIL_OFFTAKE.trunkStandaloneAid, true);
});

test('15 TPD with a 1.4 km tap-off → trunk feasible, no partner', () => {
  const I = { tpd: 15, scoringModel: '8.2', analysis: { tapoff: { d: 1.4 }, tapCluster: { plants: 0, tpd: 0 } } };
  const TF = trunkFeasibility(I, G);
  assert.equal(TF.ok, true);
  assert.equal(TF.mode, 'standalone');
  assert.equal(routeUsable(I, { routes }, G, 'trunk'), true);
});

test('8 TPD alone → needs cluster partner', () => {
  const I = { tpd: 8, scoringModel: '8.2', analysis: { tapoff: { d: 1.4 }, tapCluster: { plants: 0, tpd: 0 } } };
  const TF = trunkFeasibility(I, G);
  assert.equal(TF.ok, false);
  assert.equal(TF.mode, 'needs_cluster_partner');
  assert.equal(routeUsable(I, { routes }, G, 'trunk'), false);
});

test('8 TPD + another 12 TPD plant at the same point → feasible as cluster', () => {
  const I = { tpd: 8, scoringModel: '8.2', analysis: { tapoff: { d: 1.4 }, tapCluster: { plants: 1, tpd: 12 } } };
  const TF = trunkFeasibility(I, G);
  assert.equal(TF.ok, true);
  assert.equal(TF.mode, 'cluster');
  assert.equal(TF.combined, 20);
  assert.equal(routeUsable(I, { routes }, G, 'trunk'), true);
});

test('exactly 10 TPD → cluster rule', () => {
  const alone = { tpd: 10, scoringModel: '8.2', analysis: { tapoff: { d: 1.4 }, tapCluster: { plants: 0, tpd: 0 } } };
  assert.equal(trunkFeasibility(alone, G).mode, 'needs_cluster_partner');
  assert.equal(routeUsable(alone, { routes }, G, 'trunk'), false);
  const withPartner = { tpd: 10, scoringModel: '8.2', analysis: { tapoff: { d: 1.4 }, tapCluster: { plants: 1, tpd: 12 } } };
  assert.equal(trunkFeasibility(withPartner, G).mode, 'cluster');
  assert.equal(routeUsable(withPartner, { routes }, G, 'trunk'), true);
});

test('aid flag on by default (8.4); aid math matches 50% / ₹50 lakh/km; off disables', () => {
  const base = { tpd: 15, deliveryMode: 'trunk', pipelineTarget: 'trunk', pipelineKm: 10, pipelineRateLakhKm: 100, injectionSkidLakh: 250, scoringModel: '8.4' };
  const pipeInr = 10 * 100 * 1e5;
  const aid = cgdConnectivityAid(10, pipeInr);
  assert.equal(aid, 50 * 1e5 * 10, '50 lakh/km steel norm cap');
  const on = delivery(base);
  assert.equal(on.pipelineAidInr, aid, 'trunkStandaloneAid defaults true under 8.4');
  assert.equal(on.pipelineCapital, pipeInr + 250 * 1e5 - aid);
  const prev = GAIL_OFFTAKE.trunkStandaloneAid;
  GAIL_OFFTAKE.trunkStandaloneAid = false;
  try {
    const off = delivery(base);
    assert.equal(off.pipelineAidInr, 0);
    assert.equal(off.pipelineCapital, pipeInr + 250 * 1e5);
  } finally {
    GAIL_OFFTAKE.trunkStandaloneAid = prev;
  }
});

test('7.3k ignores standalone/cluster trunk gate', () => {
  const I = { tpd: 8, scoringModel: '7.3k', analysis: { tapoff: { d: 1.4 }, tapCluster: { plants: 0, tpd: 0 } } };
  assert.equal(routeUsable(I, { routes }, G, 'trunk'), true);
});
