#!/usr/bin/env node
/** Diff evaluateSite() score/margin: fixture analysis vs browser-like analyse(+gaFromPlace). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadFixture } from '../test/golden/load-fixture.js';
import { buildIndex, analyse, gaFromPlace } from '../src/analysis.js';
import { evaluateSite } from '../src/assessment.js';
import { snapshotAssessment } from '../test/helpers/golden-parity-expect.js';
import { evaluateGoldenWithApiReplay } from '../test/helpers/golden-eval-api-replay.mjs';

const id = process.argv[2] || 'Kondapalli';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const PUBLIC = path.join(WEB, 'public/data');

function loadLayer(name) {
  const p = path.join(PUBLIC, `${name}.geojson`);
  if (!fs.existsSync(p)) return { type: 'FeatureCollection', features: [] };
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function loadApp() {
  const ga = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'ga.json'), 'utf8'));
  const states = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'states.geojson'), 'utf8')).features || [];
  const raw = {
    ipsv: loadLayer('ipsv'),
    cng: loadLayer('cng'),
    cgs: loadLayer('cgs'),
    mother: loadLayer('mother'),
    plants: loadLayer('plants'),
  };
  return { raw, states, ga };
}

function evalOnce(live, analysis, label) {
  const fix = loadFixture(id);
  const A = evaluateSite(
    { tpd: 15, scoringModel: '9.3.1', pinLandClass: live.landcoverAtPin?.class },
    live,
    analysis,
    null,
    {},
  );
  const snap = snapshotAssessment(A);
  return {
    label,
    score: snap.score,
    marginKg: snap.marginKg,
    routeMode: snap.routeMode,
    parts100: snap.parts100,
    ga: analysis?.ga?.code,
    tapoffD: analysis?.tapoff?.d,
    cgsD: analysis?.cgs?.d,
    ipsvD: analysis?.ipsvNoTap?.d,
  };
}

function diffAnalysis(a, b) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  const out = {};
  for (const k of keys) {
    const va = a?.[k];
    const vb = b?.[k];
    if (JSON.stringify(va) !== JSON.stringify(vb)) {
      if (k === 'cascadeOutlets' || k === 'cascadePlants' || k === 'cng25') continue;
      if (typeof va === 'object' && va && typeof vb === 'object' && vb) {
        if (va.d !== vb.d || va.code !== vb.code) out[k] = { fixture: slim(va), live: slim(vb) };
      } else {
        out[k] = { fixture: va, live: vb };
      }
    }
  }
  return out;
}

function slim(x) {
  if (x?.d != null && x?.f) return { d: x.d, name: x.f?.properties?.name, ga: x.f?.properties?.ga };
  if (x?.code) return { code: x.code, how: x.how, residual: x.residual_tpd };
  return x;
}

async function main() {
  const { snapshot: apiReplaySnapshot } = await evaluateGoldenWithApiReplay(id);
  const fix = loadFixture(id);
  const replay = JSON.parse(fs.readFileSync(path.join(WEB, `test/golden/fixtures/api-replay/${id}.json`), 'utf8'));
  const place = replay.entries.find((e) => e.k.includes('/api/place?lat=') && !e.k.includes('mandal'))?.body
    || fix.live.place;

  buildIndex(loadApp());
  const pt = [fix.lon, fix.lat];
  const a0 = analyse(pt);
  const g = gaFromPlace(place, pt);
  const a1 = g ? analyse(pt, g.code, g.how) : a0;

  const liveBag = { ...fix.live };
  const r = replay.entries.find((e) => e.k === 'POST /api/routes')?.body;
  if (r?.routes?.length) liveBag.routes = r;

  const rows = [
    evalOnce(liveBag, fix.analysis, 'replayBag+fix.analysis (golden-eval)'),
    evalOnce(liveBag, a0, 'replayBag+analyse() no GA override'),
    evalOnce(liveBag, a1, 'replayBag+analyse(gaFromPlace)'),
  ];

  console.log(JSON.stringify({
    id,
    apiReplaySnapshot,
    evalVariants: rows,
    analysisDiff_fixture_vs_gaFromPlace: diffAnalysis(fix.analysis, a1),
    placeDistrict: place?.district,
    gaFromPlace: g,
  }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});