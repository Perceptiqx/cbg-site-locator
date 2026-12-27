/**
 * Crop mix must start after scoreInputsReady even without district (45 s cap);
 * early start when /api/place returns a district must not duplicate district loads.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withScoreFixtures } from './helpers/score-fetch-fixture.mjs';

let ui;
const data = new Map();

function setup() {
  ui.resetAptgMandalsCacheForTests();
  ui.resetGwCategoryForTests();
  ui.resetMandalTilesCacheForTests();
  ui.resetCropMixLoaderForTests();
  data.clear();
  globalThis.localStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
  globalThis.document = {
    activeElement: null,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {},
    querySelector() { return null; },
    getElementById() { return null; },
  };
  ui.app.map = { getSource() { return { setData() {} }; }, getLayer() { return false; } };
  ui.app.states = [];
  ui.app.ga = {};
  ui.app.raw = {};
  ui.app.cfg = {};
  ui.app.facets = {};
  ui.app.range = {};
  for (const id of ['plants', 'ipsv', 'cng', 'mother', 'cgs', 'sites']) {
    ui.app.raw[id] = { type: 'FeatureCollection', features: [] };
    ui.app.cfg[id] = { render: 'circle' };
  }
}

before(async () => {
  await build({
    logLevel: 'silent',
    cacheDir: 'test/.vite-cache-crop-mix-feas',
    build: { ssr: 'test/harness.js', outDir: 'test/.runtime-crop-mix-feas', emptyOutDir: true },
    ssr: { noExternal: true },
  });
  ui = await import('./.runtime-crop-mix-feas/harness.js');
});

after(async () => {
  await fs.rm(new URL('./.runtime-crop-mix-feas', import.meta.url), { recursive: true, force: true });
});

async function waitForScore(e, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (/data-feature="decision-gauge-score"/.test(e.innerHTML) && !/Checking live sources/.test(e.innerHTML)) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  assert.fail(`Timed out; decision=${e.innerHTML.slice(0, 500)}`);
}

let cropManifestHits = 0;

function cropMixFetch(base, hooks = {}) {
  return withScoreFixtures(async (url, opts) => {
    const u = String(url);
    // A score needs the local map and the grass grid; these cases are about the crop file only.
    if (u.includes('napier/index.json')) return Response.json({ version: 2, parents: [] });
    if (u.includes('/api/osm?')) return Response.json({ parts: { power: { ok: true }, places: { ok: true }, industry: { ok: true }, water: { ok: true }, roads: { ok: true } }, places: [], substations: [], industries: [], powerLines: [], water: [], roads: [], livestock: [] });
    if (u.includes('crop_mix/manifest.json')) {
      cropManifestHits++;
      return Response.json({
        districts: [{ key: 'tg_khammam', file: 'districts/tg_khammam.json', rows: 1, bytes: 10 }],
      });
    }
    if (u.includes('crop_mix/districts/tg_khammam.json')) {
      hooks.onDistrictFile?.();
      return Response.json({ rows: [{ mandal: 'Test', season: 'kharif', crop: 'paddy', acres: 100 }] });
    }
    if (u.includes('crop_mix/core.json')) {
      return Response.json({
        version: 'crop-mix-test',
        crops: ['paddy'],
        seasons: ['kharif'],
        sources: [],
        method: 'test',
        contractTargetAcres: 100,
        backupSharePct: 20,
        cropInputs: {},
      });
    }
    if (u.includes('crop_mix_ap_tg.json')) {
      return Response.json({
        version: 'legacy',
        rows: [{ mandal: 'Legacy', season: 'kharif', crop: 'paddy', acres: 50 }],
        contractTargetAcres: 100,
        backupSharePct: 20,
        cropInputs: {},
        sources: [],
        method: 'legacy',
      });
    }
    return base(url, opts);
  });
}

test('location failed: crop mix cap still allows score with source note path', async () => {
  setup();
  cropManifestHits = 0;
  globalThis.fetch = cropMixFetch(async (url) => {
    if (String(url).includes('/api/place?')) throw new Error('place offline');
    throw new Error('Fixture offline');
  });
  const e = { isConnected: true, innerHTML: '', addEventListener() {}, querySelector() { return null; } };
  ui.mountFeasibility(e, [80.2, 17.2], { analysis: { score: 80 } });
  try {
    await waitForScore(e);
    assert.doesNotMatch(e.innerHTML, /Checking live sources/);
    assert.ok(cropManifestHits >= 1, 'crop mix should load without district');
  } finally {
    e._dispose();
  }
});

test('location without district: score after crop mix fallback', async () => {
  setup();
  cropManifestHits = 0;
  globalThis.fetch = cropMixFetch(async (url) => {
    if (String(url).includes('/api/place?')) return Response.json({ state: 'Telangana', village: 'Unknown' });
    throw new Error('Fixture offline');
  });
  const e = { isConnected: true, innerHTML: '', addEventListener() {}, querySelector() { return null; } };
  ui.mountFeasibility(e, [80.21, 17.21], { analysis: { score: 80 } });
  try {
    await waitForScore(e);
    assert.doesNotMatch(e.innerHTML, /Checking live sources/);
    assert.ok(cropManifestHits >= 1);
  } finally {
    e._dispose();
  }
});

test('early district start: one district crop file load when place resolves quickly', async () => {
  setup();
  cropManifestHits = 0;
  let districtFileHits = 0;
  globalThis.fetch = cropMixFetch(async (url) => {
    if (String(url).includes('/api/place?')) return Response.json({ district: 'Khammam', state: 'Telangana' });
    throw new Error('Fixture offline');
  }, { onDistrictFile: () => { districtFileHits += 1; } });
  const e = { isConnected: true, innerHTML: '', addEventListener() {}, querySelector() { return null; } };
  ui.mountFeasibility(e, [80.22, 17.22], { analysis: { score: 80 } });
  try {
    await waitForScore(e);
    assert.equal(districtFileHits, 1, 'only one district crop_mix fetch');
    assert.doesNotMatch(e.innerHTML, /Checking live sources/);
  } finally {
    e._dispose();
  }
});