import test from 'node:test';
import assert from 'node:assert/strict';
import { analysisProgress } from '../src/analysis-progress.js';
import { scoreInputsReady } from '../src/lib/verdict-ready.js';
import { scoreSourceNote } from '../src/lib/source-trust.js';

function liveAllScoreOk() {
  return {
    place: {},
    land: {},
    osm: {},
    rain: {}, soil: {}, flood: {}, utilities: {}, industries: { origin: 'live' },
    napierGrid: { cells: [] },
    gwCategory: { category: 'Safe' },
    gw: { category: { category: 'Safe' } },
    gwWellsSnap: { fromSnapshot: true },
  };
}

test('scoreInputsReady with real analysisProgress: all tracked sources settled', () => {
  const progress = analysisProgress();
  const live = liveAllScoreOk();
  for (const id of ['place', 'land', 'gw', 'rain', 'flood', 'soil', 'osm', 'livestock', 'utilities', 'industries', 'routes']) {
    progress.settle(id, 'ready');
  }
  progress.calculated();
  assert.equal(scoreInputsReady({ progress: progress.snapshot(), live }), true);
});

test('scoreInputsReady: after score deadline, napier+osm enough even if place still loading', () => {
  const progress = analysisProgress();
  progress.start('place');
  const live = { napierGrid: { cells: [] }, osm: { roads: [] } };
  assert.equal(scoreInputsReady({ progress: progress.snapshot(), live, deadlinePassed: false }), false);
  assert.equal(scoreInputsReady({ progress: progress.snapshot(), live, deadlinePassed: true }), true);
});

test('scoreInputsReady: tracked source still loading blocks score', () => {
  const progress = analysisProgress();
  const live = liveAllScoreOk();
  progress.start('land');
  progress.settle('place', 'ready');
  progress.settle('osm', 'ready');
  assert.equal(scoreInputsReady({ progress: progress.snapshot(), live }), false);
});

test('scoreInputsReady: untracked score tasks use live only (buildings, napier, gwCategory, wells)', () => {
  const progress = analysisProgress();
  const live = liveAllScoreOk();
  for (const id of ['place', 'land', 'gw', 'rain', 'flood', 'soil', 'osm', 'livestock', 'utilities', 'industries', 'routes']) {
    progress.settle(id, 'ready');
  }
  progress.calculated();
  assert.equal(progress.snapshot().tasks.some((t) => t.id === 'buildings'), false);
  assert.equal(scoreInputsReady({ progress: progress.snapshot(), live }), true);
});

test('scoreInputsReady: gwCategory failed after retries — live err, no progress row', () => {
  const progress = analysisProgress();
  const live = {
    ...liveAllScoreOk(),
    gw: { category: null },
    gwCategory: undefined,
    err: { gwCategory: 'Source check timed out after 8 s' },
  };
  delete live.gwCategory;
  for (const id of ['place', 'land', 'gw', 'rain', 'flood', 'soil', 'osm', 'livestock', 'utilities', 'industries', 'routes']) {
    progress.settle(id, 'ready');
  }
  progress.calculated();
  assert.equal(scoreInputsReady({ progress: progress.snapshot(), live }), true);
  assert.match(scoreSourceNote(live), /Groundwater category unavailable/);
});