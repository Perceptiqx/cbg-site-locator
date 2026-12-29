/**
 * T1.2 dual-layer Open Buildings density setback.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DENSITY_MIN_BUILDINGS, clusterBitsFromCounts, anyBitsFromCounts, packBitsArray, windowSumAtCell, gridShapeForBounds,
} from '../shared/open-buildings-density.js';
import {
  nearestOccupiedCellKm, openBuildingsSetbackFromLayers, openBuildingsSetbackStatus,
  cellCenter, bitmapTileBounds,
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
  const { bits: bitsCluster } = clusterBitsFromCounts(id, load);
  const { bits: bitsAny } = anyBitsFromCounts(id, load);
  return {
    id, bounds, nx, ny, status: 'present',
    bitsCluster: packBitsArray(nx, ny, bitsCluster),
    bitsAny: packBitsArray(nx, ny, bitsAny),
    bits: packBitsArray(nx, ny, bitsCluster),
    store, load,
  };
}

function tilesFrom(t) {
  return [{ id: t.id, bounds: t.bounds, nx: t.nx, ny: t.ny, status: 'present', bitsAny: t.bitsAny, bitsCluster: t.bitsCluster }];
}

test('isolated single building at ~100 m → review (never pass)', () => {
  const id = '2000_2000';
  const t = tileWithCounts(id, (ix, iy, nx, ny) => (ix === Math.floor(nx / 2) + 5 && iy === Math.floor(ny / 2) ? 1 : 0));
  const pin = cellCenter(t.bounds, t.nx, t.ny, Math.floor(t.ny / 2) * t.nx + Math.floor(t.nx / 2));
  const tiles = tilesFrom(t);
  const cluster = nearestOccupiedCellKm(pin, tiles, { layer: 'cluster' });
  const any = nearestOccupiedCellKm(pin, tiles, { layer: 'any' });
  assert.equal(cluster.km, null);
  assert.ok(any.km != null && any.km * 1000 < 350);
  const r = openBuildingsSetbackFromLayers(cluster.km, any.km, { pending: false, coverageComplete: true });
  assert.equal(r.status, 'review');
  assert.notEqual(r.status, 'pass');
});

test('openBuildingsSetbackFromLayers: coverage complete empty → pass', () => {
  const r = openBuildingsSetbackFromLayers(null, null, { pending: false, coverageComplete: true });
  assert.equal(r.status, 'pass');
});

test('openBuildingsSetbackFromLayers: incomplete with distant building → pending', () => {
  const r = openBuildingsSetbackFromLayers(null, 0.4, { pending: false, coverageComplete: false });
  assert.equal(r.status, 'pending');
});

test('openBuildingsSetbackFromLayers: cluster <250 m fails despite incomplete coverage', () => {
  const r = openBuildingsSetbackFromLayers(0.025, null, { pending: true, coverageComplete: false });
  assert.equal(r.status, 'fail');
  assert.equal(r.pending, false);
});

test('openBuildingsSetbackStatus legacy: null pending without coverageComplete', () => {
  assert.equal(openBuildingsSetbackStatus(null, {}), 'pending');
});

test('assessBuildingsCoverage: required tile missing from index → not complete', () => {
  const ids = ['1_1', '1_2'];
  const status = new Map([['1_1', 'empty']]);
  const tiles = [{ id: '1_1', status: 'empty', nx: 0, ny: 0 }];
  const requiredSet = new Set(['1_1', '1_2']);
  assert.equal(assessBuildingsCoverage(ids, status, tiles, { requiredSet }), false);
  assert.equal(assessBuildingsCoverage(ids, status, tiles), false);
});

test('assessBuildingsCoverage: window tile outside required AP/TG extent → ignored', () => {
  const ids = ['1_1', '1_2'];
  const status = new Map([['1_1', 'empty']]);
  const tiles = [{ id: '1_1', status: 'empty', nx: 0, ny: 0 }];
  const requiredSet = new Set(['1_1']);
  assert.equal(assessBuildingsCoverage(ids, status, tiles, { requiredSet }), true);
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
  const tiles = tilesFrom(t);
  const cluster = nearestOccupiedCellKm(pin, tiles, { layer: 'cluster' });
  assert.ok(cluster.km != null && cluster.km * 1000 < 250);
  const r = openBuildingsSetbackFromLayers(cluster.km, null, { pending: false, coverageComplete: true });
  assert.equal(r.status, 'fail');
  assert.equal(setbackGate({ km: cluster.km, basis: 'open_buildings' }, undefined, null, {}).status, 'fail');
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
  const { bits: bitsClusterA } = clusterBitsFromCounts(idA, load);
  const { bits: bitsClusterB } = clusterBitsFromCounts(idB, load);
  const { bits: bitsAnyA } = anyBitsFromCounts(idA, load);
  const { bits: bitsAnyB } = anyBitsFromCounts(idB, load);
  const pin = [(boundsA.east + boundsB.west) / 2, (boundsA.south + boundsA.north) / 2];
  const tiles = [
    { id: idA, bounds: boundsA, nx, ny, status: 'present', bitsCluster: packBitsArray(nx, ny, bitsClusterA), bitsAny: packBitsArray(nx, ny, bitsAnyA) },
    { id: idB, bounds: boundsB, nx, ny, status: 'present', bitsCluster: packBitsArray(nx, ny, bitsClusterB), bitsAny: packBitsArray(nx, ny, bitsAnyB) },
  ];
  const { km } = nearestOccupiedCellKm(pin, tiles, { layer: 'cluster' });
  assert.ok(km != null && km * 1000 < 250);
});