import test from 'node:test';
import assert from 'node:assert/strict';
import { cascadeAllocation, cascadeRadiusLadder, outletFreeCapacity, CASCADE_COMPETITION } from '../src/delivery-model.js';

const pin = [80.24, 16.89];
const outlets = (n = 20) => Array.from({ length: n }, (_, i) => {
  const d = 3 + i * 2;
  // Place outlets due east of the pin (~111 km per degree lon at this lat ≈ 106 km)
  const lon = pin[0] + d / 105;
  return { d, type: 'cng', name: `S${i}`, operator: 'Megha', lon, lat: pin[1] };
});

test('cascade_competition constants come from the library', () => {
  assert.equal(CASCADE_COMPETITION.competitorRadiusKm, 75);
  assert.equal(CASCADE_COMPETITION.split, 'inverseDistance');
  assert.equal(CASCADE_COMPETITION.includeUnderConstruction, true);
  assert.deepEqual(CASCADE_COMPETITION.ladderKm, [15, 25, 50, 75]);
});

test('no competitors → same result as today', () => {
  const list = outlets(15);
  const plain = cascadeAllocation(list, 15000, { detour: 1.35 });
  const withEmpty = cascadeAllocation(list, 15000, { detour: 1.35, competition: { plants: [], pin } });
  assert.equal(plain.outletsUsed, withEmpty.outletsUsed);
  assert.ok(Math.abs(plain.weightedKm - withEmpty.weightedKm) < 1e-9);
  assert.equal(withEmpty.competitorsConsidered, 0);
});

test('one competitor sharing the nearest 5 outlets → weightedKm rises and outletsUsed rises', () => {
  const list = outlets(20);
  // Competitor sitting on the pin: reaches every nearby outlet first / shares by inverse distance.
  const plants = [{ id: 'P1', name: 'Rival', tpd: 10, status: 'Operational', lon: pin[0], lat: pin[1] }];
  const none = cascadeAllocation(list, 15000, { detour: 1.35 });
  const withComp = cascadeAllocation(list, 15000, {
    detour: 1.35,
    competition: { plants, pin, utilisation: 1, cfg: { ...CASCADE_COMPETITION, split: 'inverseDistance' } },
  });
  assert.ok(withComp.competitorsConsidered >= 1);
  assert.ok(withComp.outletsUsed > none.outletsUsed, `outletsUsed ${withComp.outletsUsed} vs ${none.outletsUsed}`);
  assert.ok(withComp.weightedKm > none.weightedKm, `weightedKm ${withComp.weightedKm} vs ${none.weightedKm}`);
  assert.ok(withComp.weightedKmNoCompetition != null && Math.abs(withComp.weightedKmNoCompetition - none.weightedKm) < 1e-6);
});

test('both split modes allocate free capacity', () => {
  const o = { d: 5, type: 'cng', name: 'A', operator: 'BGL', lon: pin[0] + 0.05, lat: pin[1] };
  const plants = [{ id: 'P1', name: 'Rival', tpd: 12, status: 'under_construction', lon: pin[0] + 0.02, lat: pin[1] }];
  const inv = outletFreeCapacity(o, 1000, {
    plants, pin, detour: 1.35, utilisation: 1,
    cfg: { ...CASCADE_COMPETITION, split: 'inverseDistance' },
  });
  const near = outletFreeCapacity(o, 1000, {
    plants, pin, detour: 1.35, utilisation: 1,
    cfg: { ...CASCADE_COMPETITION, split: 'nearest' },
  });
  assert.ok(inv.freeKgDay > 0 && inv.freeKgDay < 1000);
  assert.ok(near.freeKgDay >= 0 && near.freeKgDay <= 1000);
  assert.notEqual(inv.freeKgDay, near.freeKgDay);
  // Planned plants excluded when includeUnderConstruction is false
  const noUc = outletFreeCapacity(o, 1000, {
    plants, pin, detour: 1.35, utilisation: 1,
    cfg: { ...CASCADE_COMPETITION, includeUnderConstruction: false },
  });
  assert.equal(noUc.freeKgDay, 1000);
});

test('radius ladder rows add up and note 0–50 km haul borne by producer', () => {
  const list = outlets(30);
  const plants = [{ id: 'P1', name: 'Rival', tpd: 8, status: 'Operational', lon: pin[0], lat: pin[1] }];
  const ladder = cascadeRadiusLadder(list, 15000, {
    detour: 1.35,
    competition: { plants, pin, utilisation: 1 },
  });
  assert.equal(ladder.length, 4);
  assert.deepEqual(ladder.map(r => r.radiusKm), [15, 25, 50, 75]);
  for (let i = 1; i < ladder.length; i++) {
    assert.ok(ladder[i].stationsReached >= ladder[i - 1].stationsReached);
    assert.ok(ladder[i].freeCapacityKgDay >= ladder[i - 1].freeCapacityKgDay - 1e-6);
  }
  assert.ok(ladder.every(r => r.radiusKm <= 50 ? /haul cost is borne/i.test(r.note || '') : true));
  assert.ok(ladder[0].shareCovered <= ladder[3].shareCovered + 1e-9);
});

test('outlet without operator is labelled eligibility unverified', () => {
  const o = { d: 4, type: 'cng', name: 'X', lon: pin[0] + 0.04, lat: pin[1] };
  const r = outletFreeCapacity(o, 1000, { plants: [], pin });
  assert.equal(r.eligibility, 'unverified');
  const s = outletFreeCapacity({ ...o, operator: 'Megha' }, 1000, { plants: [], pin });
  assert.equal(s.eligibility, 'synchro');
});
