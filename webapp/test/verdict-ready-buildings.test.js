import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreInputsReady, stillLoadingLabels } from '../src/lib/verdict-ready.js';

test('scoreInputsReady: pending Open Buildings still settles score inputs', () => {
  const live = {
    gw: { category: { category: 'Safe' } },
    napierGrid: {},
    land: {},
    osm: {},
    place: {},
    gwWellsSnap: { fromSnapshot: true },
    buildings: { settled: true, ready: false, pending: true, setback: { status: 'pending' } },
  };
  assert.equal(scoreInputsReady({ live }), true);
  assert.deepEqual(stillLoadingLabels(null, live), []);
});

test('scoreInputsReady: gwCategory unavailable after retries still settles score inputs', () => {
  const live = {
    place: {}, land: {}, osm: {}, buildings: { settled: true },
    napierGrid: {}, gwWellsSnap: { fromSnapshot: true },
    err: { gwCategory: 'Source check timed out after 8 s' },
  };
  assert.equal(scoreInputsReady({ live }), true);
  assert.ok(stillLoadingLabels(null, live).length === 0);
});

test('scoreInputsReady: unsettled buildings block score', () => {
  const live = {
    gw: { category: { category: 'Safe' } },
    napierGrid: {},
    land: {},
    osm: {},
    place: {},
    gwWellsSnap: { fromSnapshot: true },
    buildings: { pending: true },
  };
  assert.equal(scoreInputsReady({ live }), false);
  assert.ok(stillLoadingLabels(null, live).includes('Open Buildings'));
});