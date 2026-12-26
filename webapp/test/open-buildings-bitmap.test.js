/**
 * T1.1 / 8.6 Open Buildings density bitmap setback bands.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DENSITY_MIN_BUILDINGS, densityBitsFromCounts, packBitsArray, windowSumAtCell, gridShapeForBounds,
} from '../shared/open-buildings-density.js';
import {
  nearestOccupiedCellKm, openBuildingsSetbackStatus, cellCenter, bitmapTileBounds,
} from '../shared/open-buildings-bitmap.js';
import { setbackGate } from '../src/habitation.js';
import { assessBuildingsCoverage } from '../src/open-buildings-tiles.js';

function tileWithCounts(id, setFn) {
  const bounds = bitmapTileBounds(id);
  const { nx, ny } = gridShapeForBounds(bounds);
  const arr = new Uint16Array(nx * ny);
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const v = setFn(ix, iy, nx, ny);
      if (v) arr[iy * nx + ix] = v;
    }
  }
  const store = new Map([[id, arr]]);
  const load = (tid) => store.get(tid) || new Uint16Array(nx * ny);
  const { bits } = densityBitsFromCounts(id, load);
  const bitsB64 = packBitsArray(nx, ny, bits);
  return { id, bounds, nx, ny, status: 'present', bits: bitsB64, store, load };
}

test('isolated single building at ~100 m → pass (no habitation cell)', () => {
  const id = '2000_2000';
  const t = tileWithCounts(id, (ix, iy, nx, ny) => (ix === Math.floor(nx / 2) + 5 && iy === Math.floor(ny / 2) ? 1 : 0));
  const pin = cellCenter(t.bounds, t.nx, t.ny, Math.floor(t.ny / 2) * t.nx + Math.floor(t.nx / 2));
  const dist = nearestOccupiedCellKm(pin, [t]);
  assert.equal(dist.pending, false);
  assert.equal(dist.km, null);
  assert.equal(openBuildingsSetbackStatus(dist.km, { pending: false, coverageComplete: true }), 'pass');
});

test('openBuildingsSetbackStatus: default pending; null km pending without coverageComplete', () => {
  assert.equal(openBuildingsSetbackStatus(null, {}), 'pending');
  assert.equal(openBuildingsSetbackStatus(null, { pending: false }), 'pending');
  assert.equal(openBuildingsSetbackStatus(null, { pending: false, coverageComplete: true }), 'pass');
});

test('openBuildingsSetbackStatus: explicit pending beats null pass', () => {
  assert.equal(openBuildingsSetbackStatus(null, { pending: true, coverageComplete: true }), 'pending');
});

test('openBuildingsSetbackStatus: measured distance when coverage complete', () => {
  assert.equal(openBuildingsSetbackStatus(0.08, { pending: false, coverageComplete: true }), 'fail');
  assert.equal(openBuildingsSetbackStatus(0.3, { pending: false, coverageComplete: true }), 'review');
  assert.equal(openBuildingsSetbackStatus(0.4, { pending: false, coverageComplete: true }), 'pass');
});

test('assessBuildingsCoverage: missing index entry → not complete', () => {
  const ids = ['1_1', '1_2'];
  const status = new Map([['1_1', 'empty']]);
  const tiles = [{ id: '1_1', status: 'empty', nx: 0, ny: 0 }];
  assert.equal(assessBuildingsCoverage(ids, status, tiles), false);
  assert.equal(openBuildingsSetbackStatus(null, { pending: false, coverageComplete: false }), 'pending');
});

test('assessBuildingsCoverage: failed index status → pending', () => {
  const ids = ['1_1'];
  const status = new Map([['1_1', 'failed']]);
  const tiles = [{ id: '1_1', status: 'failed', nx: 0, ny: 0 }];
  assert.equal(assessBuildingsCoverage(ids, status, tiles), false);
});

test('assessBuildingsCoverage: fetch/parse failure tile → pending', () => {
  const ids = ['1_1', '1_2'];
  const status = new Map([['1_1', 'present'], ['1_2', 'present']]);
  const tiles = [
    { id: '1_1', status: 'present', nx: 2, ny: 2, bits: 'AA==' },
    { id: '1_2', status: 'failed', nx: 0, ny: 0, parseError: true },
  ];
  assert.equal(assessBuildingsCoverage(ids, status, tiles), false);
});

test('assessBuildingsCoverage: all empty → complete null pass', () => {
  const ids = ['1_1', '1_2'];
  const status = new Map([['1_1', 'empty'], ['1_2', 'empty']]);
  const tiles = [
    { id: '1_1', status: 'empty', nx: 0, ny: 0 },
    { id: '1_2', status: 'empty', nx: 0, ny: 0 },
  ];
  assert.equal(assessBuildingsCoverage(ids, status, tiles), true);
  assert.equal(openBuildingsSetbackStatus(null, { pending: false, coverageComplete: true }), 'pass');
});

test('assessBuildingsCoverage: present tile missing bits → pending', () => {
  const ids = ['1_1'];
  const status = new Map([['1_1', 'present']]);
  const tiles = [{ id: '1_1', status: 'present', nx: 2, ny: 2 }];
  assert.equal(assessBuildingsCoverage(ids, status, tiles), false);
});

test('cluster of 10+ buildings at ~100 m → fail', () => {
  const id = '2000_2000';
  const t = tileWithCounts(id, (ix, iy, nx, ny) => {
    const cx = Math.floor(nx / 2); const cy = Math.floor(ny / 2);
    if (Math.abs(ix - cx) <= 1 && Math.abs(iy - cy) <= 1) return 2;
    return 0;
  });
  const cx = Math.floor(t.nx / 2); const cy = Math.floor(t.ny / 2);
  assert.ok(windowSumAtCell(id, cx, cy, t.load) >= DENSITY_MIN_BUILDINGS);
  const pin = cellCenter(t.bounds, t.nx, t.ny, (cy - 2) * t.nx + cx);
  const tiles = [{ id, bounds: t.bounds, nx: t.nx, ny: t.ny, status: 'present', bits: t.bits }];
  const { km, pending } = nearestOccupiedCellKm(pin, tiles);
  assert.equal(pending, false);
  assert.ok(km != null && km * 1000 < 250, `got ${km * 1000}m`);
  assert.equal(setbackGate({ km, basis: 'open_buildings' }, undefined, null, {}).status, 'fail');
});

test('cluster split across tile border → fail', () => {
  const idA = '2000_2000';
  const idB = '2001_2000';
  const boundsA = bitmapTileBounds(idA);
  const boundsB = bitmapTileBounds(idB);
  const { nx, ny } = gridShapeForBounds(boundsA);
  const arrA = new Uint16Array(nx * ny);
  const arrB = new Uint16Array(nx * ny);
  for (let k = 0; k < 5; k++) arrA[(Math.floor(ny / 2) + k) * nx + (nx - 1)] = 2;
  for (let k = 0; k < 5; k++) arrB[Math.floor(ny / 2) * nx + k] = 2;
  const store = new Map([[idA, arrA], [idB, arrB]]);
  const load = (tid) => store.get(tid) || new Uint16Array(nx * ny);
  const { bits: bitsA } = densityBitsFromCounts(idA, load);
  const { bits: bitsB } = densityBitsFromCounts(idB, load);
  const pin = [(boundsA.east + boundsB.west) / 2, (boundsA.south + boundsA.north) / 2];
  const tiles = [
    { id: idA, bounds: boundsA, nx, ny, status: 'present', bits: packBitsArray(nx, ny, bitsA) },
    { id: idB, bounds: boundsB, nx, ny, status: 'present', bits: packBitsArray(nx, ny, bitsB) },
  ];
  const { km, pending } = nearestOccupiedCellKm(pin, tiles);
  assert.equal(pending, false);
  assert.ok(km != null && km * 1000 < 250, `expected fail distance, got ${km * 1000}m`);
});

test('50 m pass band (>350 m) clears CPCB 300 m line', () => {
  const id = '2000_2000';
  const t = tileWithCounts(id, (ix, iy, nx, ny) => {
    const cx = 12; const cy = 12;
    if (Math.abs(ix - cx) <= 1 && Math.abs(iy - cy) <= 1) return 3;
    return 0;
  });
  const cx = 12; const cy = 12;
  const cluster = cellCenter(t.bounds, t.nx, t.ny, cy * t.nx + cx);
  const pin = [cluster[0] + 0.004, cluster[1]];
  const tiles = [{ id, bounds: t.bounds, nx: t.nx, ny: t.ny, status: 'present', bits: t.bits }];
  const { km, pending } = nearestOccupiedCellKm(pin, tiles);
  assert.equal(pending, false);
  assert.ok(km * 1000 > 350);
  assert.ok(km >= 0.3);
  assert.equal(openBuildingsSetbackStatus(km, { pending }), 'pass');
});