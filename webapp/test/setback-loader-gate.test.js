import test from 'node:test';
import assert from 'node:assert/strict';
import { openBuildingsSetbackFromLayers } from '../shared/open-buildings-bitmap.js';
import { habitationDistance, setbackGate } from '../src/habitation.js';
import { siteScore, decide } from '../src/sitescore.js';
import { HABITATION_SETBACK } from '../src/config/model-config.js';
import { assessBuildingsCoverage } from '../src/open-buildings-tiles.js';

const pt = [80.64, 16.51];

function liveWithObSnapshot(clusterKm, anyKm, { pending = false, coverageComplete = true } = {}) {
  const setback = openBuildingsSetbackFromLayers(clusterKm, anyKm, { pending, coverageComplete });
  return {
    buildings: {
      setback: {
        ...setback,
        clusterKm,
        anyKm,
        coverageComplete,
        text: setback.text,
      },
    },
  };
}

function gateThroughScore(live, extra = {}) {
  const H = habitationDistance(pt, live);
  const base = {
    analysis: { score: 80, pt },
    tpd: 15,
    needAcres: 1000,
    napierAble25: 5000,
    waterM3Day: 150,
    waterSupplyM3Day: 150,
    powerOptions: [{ d: 1, voltageKv: 33, suitable: true }],
    evidence: {},
    setbackKm: 1.5,
    habitation: H,
    buildings: live.buildings,
    osm: { parts: { places: { ok: true } }, roads: [{ d: 0.5, class: 'primary' }] },
    pinLandClass: 40,
    flood: { occurrencePct: 0, maxOccurrence500m: 0, hand: 9, drainSource: 'water', drainDistanceKm: 1.5 },
    ...extra,
  };
  const S = siteScore(base);
  const gate = S.gates.find((g) => g.kind === 'setback');
  const verdict = decide(S, base).feasibility?.outcome;
  return { H, gate, verdict, S };
}

test('loader path: lone any-layer 100 m → review at gate (not fail)', () => {
  const loader = openBuildingsSetbackFromLayers(null, 0.1, { pending: false, coverageComplete: true });
  assert.equal(loader.status, 'review');
  const live = liveWithObSnapshot(null, 0.1);
  const { gate, verdict } = gateThroughScore(live);
  assert.equal(gate.status, 'review');
  assert.notEqual(verdict, 'Not feasible');
});

test('loader path: coverage pending with building at 1 km → gate pending (not pass)', () => {
  const live = liveWithObSnapshot(1.0, null, { pending: true, coverageComplete: false });
  const loader = live.buildings.setback;
  assert.equal(loader.status, 'pending');
  const { gate } = gateThroughScore(live);
  assert.equal(gate.status, 'pending');
});

test('loader path: coverage complete, nothing within 2 km → gate pass (not pending)', () => {
  const live = liveWithObSnapshot(null, null, { pending: false, coverageComplete: true });
  const loader = live.buildings.setback;
  assert.equal(loader.status, 'pass');
  const { H, gate } = gateThroughScore(live);
  assert.equal(H.basis, 'open_buildings');
  assert.equal(gate.status, 'pass');
});

test('OSM building <300 m fails even when Open Buildings passes', () => {
  const live = liveWithObSnapshot(null, null, { pending: false, coverageComplete: true });
  const { gate } = gateThroughScore(live, {
    osm: {
      buildings: [{ d: 0.12, name: 'Shed' }],
      parts: { places: { ok: true } },
      roads: [{ d: 0.5, class: 'primary' }],
    },
  });
  assert.equal(gate.status, 'fail');
});

test('assessBuildingsCoverage: no required tile in window → not complete', () => {
  const requiredSet = new Set(['1000_1000']);
  const ids = ['2000_2000'];
  const statusMap = new Map([['2000_2000', 'empty']]);
  const tiles = [{ id: '2000_2000', status: 'empty', nx: 0, ny: 0 }];
  assert.equal(assessBuildingsCoverage(ids, statusMap, tiles, { requiredSet }), false);
});