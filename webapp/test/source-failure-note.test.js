import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceFailureNote, failedEngineSources } from '../src/lib/source-trust.js';
import { moneyInputsFinal, scoreInputsReady } from '../src/lib/verdict-ready.js';
import { briefMarkdown } from '../src/summary-ui.js';
import { bankPackHTML } from '../src/bank-pack.js';
import { analysisViewModel } from '../src/ui/view-model.js';
import { loadFixture } from './golden/load-fixture.js';
import { evaluateSite } from '../src/assessment.js';

test('sourceFailureNote lists all failed engine sources with hints', () => {
  const live = {
    err: { gwCategory: 'x', routes: 'y', industries: 'z' },
    place: {}, land: {}, osm: {}, napierGrid: {}, gwCategory: { category: 'Safe' },
    gwWellsSnap: { fromSnapshot: true },
  };
  assert.equal(failedEngineSources(live).length, 3);
  const note = sourceFailureNote(live);
  assert.match(note, /Groundwater category/);
  assert.match(note, /Road routes/);
  assert.match(note, /Industries/);
  assert.match(note, /planning midpoint/);
  assert.match(note, /straight-line/);
});

test('moneyInputsFinal when only money sources failed', () => {
  const live = {
    place: {}, land: {}, osm: {}, napierGrid: {}, gw: { category: { category: 'Safe' } },
    gwWellsSnap: { fromSnapshot: true },
    rain: { ok: true }, soil: {}, flood: {}, livestock: {}, utilities: {}, industries: { origin: 'live' }, routes: {},
    err: { rain: 'timeout' },
  };
  assert.equal(scoreInputsReady({ live }), true);
  assert.equal(moneyInputsFinal({ live }), true);
});

test('bank pack PDF html includes source gaps', () => {
  const fix = loadFixture('A');
  const live = { ...fix.live, err: { routes: 'fail' } };
  const A = evaluateSite(
    { tpd: 15, scoringModel: '9.3.1', pinLandClass: fix.live.landcoverAtPin?.class },
    live,
    fix.analysis,
    null,
    {},
  );
  const vm = analysisViewModel(A, { place: live.place, scoreReady: true, moneyFinal: true, live });
  const html = bankPackHTML(vm, A, { live });
  assert.match(html, /Source gaps:.*Road routes unavailable/);
});

test('briefMarkdown includes source gaps', () => {
  const fix = loadFixture('A');
  const live = { ...fix.live, err: { soil: 'fail' } };
  const A = evaluateSite(
    { tpd: 15, scoringModel: '9.3.1', pinLandClass: fix.live.landcoverAtPin?.class },
    live,
    fix.analysis,
    null,
    {},
  );
  const md = briefMarkdown(A, { site: { lat: 1, lon: 2 }, live });
  assert.match(md, /Source gaps:.*Soil unavailable/);
});