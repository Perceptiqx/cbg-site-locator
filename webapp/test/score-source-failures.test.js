import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreSourceNote, scoreSourceFailures } from '../src/lib/source-trust.js';
import { scoreInputsReady } from '../src/lib/verdict-ready.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { evaluateSite } from '../src/assessment.js';
import { loadFixture } from './golden/load-fixture.js';

test('scoreSourceNote names failed score sources; midpoint only when category missing', () => {
  const live = { err: { gwCategory: 'timeout' } };
  assert.deepEqual(scoreSourceFailures(live), ['Groundwater category']);
  assert.match(scoreSourceNote(live), /Groundwater category unavailable/);
  assert.match(scoreSourceNote(live), /planning midpoint/);
  const landOnly = { err: { land: 'fail' } };
  assert.match(scoreSourceNote(landOnly), /Land cover unavailable/);
  assert.doesNotMatch(scoreSourceNote(landOnly), /planning midpoint/);
});

test('final site score with gwCategory err uses water midpoint', () => {
  const fix = loadFixture('Kondapalli');
  const live = {
    ...fix.live,
    place: fix.live.place,
    land: fix.live.land,
    osm: fix.live.osm,
    napierGrid: fix.live.napierGrid || { cells: [] },
    rain: {}, soil: {}, flood: {}, utilities: {}, industries: { origin: 'live' },
    gwWellsSnap: { fromSnapshot: true, stations: [] },
    gw: { ...(fix.live.gw || {}), category: null },
    err: { gwCategory: 'Source check timed out after 8 s' },
  };
  assert.equal(scoreInputsReady({ live }), true);
  const A = evaluateSite(
    { tpd: 15, scoringModel: '9.3.1', pinLandClass: live.landcoverAtPin?.class },
    live,
    fix.analysis,
    null,
    {},
  );
  assert.equal(Math.round(A.score.parts.water.v * 100), 50);
  const vm = analysisViewModel(A, { place: live.place, live, scoreReady: true, moneyFinal: true });
  assert.ok(vm.decision.scoreSourceNote);
});