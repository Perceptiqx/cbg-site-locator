import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
import { evaluateSite } from '../src/assessment.js';
import { cascadeAllocation, transportPay, deliveryCredit } from '../src/delivery-model.js';
import { delivery } from '../src/engine.js';

const wells = Array.from({ length: 8 }, (_, i) => ({ name: `W${i}`, d: i + 1, lat: 17, lon: 80, latest: { depth: 8, t: '2026-11-25' }, last_year: { depth: 7.5 }, age_days: 4 }));
const live = { place: { state: 'Andhra Pradesh', district: 'NTR' }, land: { byRadius: Object.fromEntries([10, 15, 20, 25, 50].map(r => [r, { 40: Math.PI * r * r * .5 }])) }, gw: { stations: wells, category: { category: 'safe' } } };
const stations = (from, to, n) => Array.from({ length: n }, (_, i) => ({ d: from + (to - from) * i / (n - 1), type: 'cng', name: `S${i}`, operator: 'Test' }));
const run = (outlets, raw = {}) => evaluateSite({ tpd: 15, ...raw }, live, { pt: [80.2369, 16.8874], score: 80, cng: { d: outlets[0].d }, mother: { d: 60 }, cgs: { d: 60 }, tapoff: { d: 60 }, cng50: outlets.filter(o => o.d <= 50).length, cascadeOutlets: outlets, ga: { code: 'NOSNAP', residual_tpd: 13.92 } }, null, {});

test('transport payment is credited per outlet band', () => {
  const near = cascadeAllocation(stations(3, 15, 15), 15000);
  assert.equal(near.transportPayKg, 0, 'all outlets within 50 km road: nothing beyond the procurement price');
  const mixed = cascadeAllocation([{ d: 20, type: 'cng' }, { d: 30, type: 'cng' }, { d: 45, type: 'cng' }, { d: 60, type: 'cng' }], 4000, { detour: 1.35 });
  // road km: 27, 40.5, 60.75, 81 -> slabs 0, 0, 1.5, 2.5 at 1,000 kg/day each
  assert.deepEqual(mixed.bands.map(b => b.outlets), [2, 1, 1]);
  assert.ok(Math.abs(mixed.transportPayKg - (0 + 0 + 1.5 + 2.5) / 4) < 1e-9);
  assert.ok(Math.abs(mixed.bands.reduce((s, b) => s + b.share, 0) - 1) < 1e-9);
  assert.equal(mixed.rows[2].payKg, 1.5);
  assert.equal(transportPay(mixed.weightedKm), 1.5, 'one slab at the 52 km mean would pay 1.50 on all the gas; per band pays only the far stations');
  assert.ok(mixed.transportPayKg < 1.5);
});

test('deliveryCredit accepts the weighted payment and keeps the old slab otherwise', () => {
  assert.equal(deliveryCredit('cascade', 60), 8 + 1.5);
  assert.equal(deliveryCredit('cascade', 60, undefined, 0.5), 8.5);
  assert.equal(deliveryCredit('cgd', 60, undefined, 0.5), 2, 'pipeline routes ignore the transport override');
});

test('8.1 pays stations beyond 50 km; 7.3k keeps the single slab', () => {
  const outlets = stations(25, 45, 15);
  const old = run(outlets, { scoringModel: '7.3k' }), A = run(outlets, { scoringModel: '8.1' });
  assert.equal(old.inputs.cascadeTransportPayKg, null);
  assert.ok(Number.isFinite(A.inputs.cascadeTransportPayKg) && A.inputs.cascadeTransportPayKg > 0, 'some gas goes beyond 50 km road');
  assert.equal(transportPay(old.inputs.roadKm), 0, 'weighted distance is under 50 km');
  assert.equal(delivery(old.inputs).credit.cascade, 8, '7.3k credit is the compression payment only');
  const credit = delivery(A.inputs).credit;
  assert.ok(Math.abs(credit.cascade - (8 + A.inputs.cascadeTransportPayKg)) < 1e-9);
  assert.equal(A.inputs.cascadePlan.perOutletPay, true);
  assert.equal(old.inputs.cascadePlan.perOutletPay, false);
  if (A.inputs.deliveryMode === 'cascade') assert.ok(A.economics.marginKg > old.economics.marginKg, 'the extra payment lifts the cascade margin');
});

test('close stations: both models give the same cascade credit', () => {
  const outlets = stations(3, 15, 15);
  const old = run(outlets, { scoringModel: '7.3k' }), A = run(outlets, { scoringModel: '8.1' });
  assert.equal(delivery(old.inputs).credit.cascade, 8);
  assert.equal(delivery(A.inputs).credit.cascade, 8);
});

test('a manual road distance keeps the single slab at that distance', () => {
  const A = run(stations(25, 45, 15), { scoringModel: '8.1', roadKm: 70, manualOverrides: { roadKm: true } });
  assert.equal(A.inputs.cascadeTransportPayKg, null);
  assert.equal(delivery(A.inputs).credit.cascade, 8 + 1.5);
});

test('average haul cost per km is haul cost divided by weighted distance', () => {
  const near = run(stations(3, 15, 15)), far = run(stations(40, 90, 30));
  for (const A of [near, far]) {
    const D = delivery(A.inputs);
    assert.ok(D.cascadeHaulKg > 0);
    assert.ok(Math.abs(D.cascadeHaulKg / A.inputs.roadKm * A.inputs.roadKm - D.cascadeHaulKg) < 1e-9);
  }
  assert.ok(delivery(far.inputs).cascadeHaulKg > delivery(near.inputs).cascadeHaulKg, 'longer haul costs more per kg');
  assert.ok(delivery(far.inputs).cascadeHaulKg / far.inputs.roadKm < delivery(near.inputs).cascadeHaulKg / near.inputs.roadKm, 'the fixed fleet cost spreads over more km');
});

test('8.1: gas no nearby station can take is costed at the search limit, not next to the cluster', () => {
  const cluster = stations(0.5, 2, 8);
  const old = cascadeAllocation(cluster, 15000, { detour: 1.35 });
  const limit = cascadeAllocation(cluster, 15000, { detour: 1.35, shortfallMode: 'limit' });
  assert.ok(old.shortfallPct > 40, 'eight 1 TPD stations cannot take 15 TPD');
  assert.ok(old.weightedKm < 5, '7.3k behaviour unchanged: unabsorbed gas sits near the cluster');
  assert.ok(limit.weightedKm > 40, 'unabsorbed share is costed at the search limit');
  assert.equal(limit.bands.at(-1).kgDay > 0, true, 'shortfall volume sits in the 75+ km band');
});

test('8.1 shows what is kept from the payments after haul', () => {
  const A = run(stations(3, 15, 15), { scoringModel: '8.1', utilisationPct: 100 });
  const D = delivery(A.inputs);
  assert.ok(Math.abs((D.credit.cascade - D.cascadeHaulKg) - 5.17) < 0.05, 'a 3-15 km cluster keeps about ₹5.17 of the ₹8 after haul');
});
