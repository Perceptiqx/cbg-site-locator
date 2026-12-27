#!/usr/bin/env node
/**
 * Compare (a) browser-like: substations catalog NOT loaded → option straight km in lead.d
 * vs (b) catalog loaded → catalog road km. No scoring code changes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateSite } from '../src/assessment.js';
import { loadFixture } from '../test/golden/load-fixture.js';
import { buildApiReplayLiveBag } from '../test/helpers/golden-eval-api-replay.mjs';
import { setSubstationsCatalog, resetSubstationsCatalogForTests } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData } from '../src/gw-category.js';
import { snapshotAssessment } from '../test/helpers/golden-parity-expect.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
setGwCategoryData(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8')),
  JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8')),
);

const GOLDEN = JSON.parse(fs.readFileSync(path.join(HERE, '../test/golden/fixtures/index.json'), 'utf8')).pins;
const CITIES = [
  { id: 'guntur-centre', fixtureId: 'Guntur_centre', lat: 16.3067, lon: 80.4365 },
  { id: 'vijayawada-centre', fixtureId: null, lat: 16.5062, lon: 80.648 },
  { id: 'warangal-centre', fixtureId: null, lat: 17.9784, lon: 79.5941 },
  { id: 'tirupati-centre', fixtureId: null, lat: 13.6288, lon: 79.4192 },
];
const HOLDOUTS = [
  { id: 'H01', lat: 15.912, lon: 79.62 }, { id: 'H03', lat: 18.95, lon: 78.1 },
  { id: 'H04', lat: 17.55, lon: 81.2 }, { id: 'H05', lat: 16.1, lon: 77.9 },
  { id: 'H06', lat: 19.2, lon: 79.8 }, { id: 'H07', lat: 13.1, lon: 78.6 },
  { id: 'H08', lat: 17.208, lon: 79.017 }, { id: 'H09', lat: 15.4, lon: 80.1 },
  { id: 'H10', lat: 14.224, lon: 79.37 }, { id: 'H11', lat: 17.90395, lon: 80.132822 },
];

const FIXTURE_IDS = new Set(
  fs.readdirSync(path.join(HERE, '../test/golden/fixtures'))
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .map((f) => f.replace('.json', '')),
);

const REPLAY_IDS = new Set(
  fs.existsSync(path.join(HERE, '../test/golden/fixtures/api-replay'))
    ? fs.readdirSync(path.join(HERE, '../test/golden/fixtures/api-replay')).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', ''))
    : [],
);

function setCatalogLoaded(loaded) {
  if (loaded) {
    setSubstationsCatalog(SS);
    setSS(SS);
  } else {
    resetSubstationsCatalogForTests();
    setSS(null);
  }
}

function partRow(A) {
  const snap = snapshotAssessment(A);
  const power100 = Math.round((A.score.parts.power?.v ?? 0) * 100);
  const powerUnknown = A.score.parts.power?.status === 'unknown' || A.estimate?.power?.blockStrong;
  const leadD = A.estimate?.power?.lead?.d;
  const catalogLead = A.estimate?.power?.catalogLead;
  return {
    power: power100,
    score: snap.score,
    verdict: snap.verdict || A.decision?.feasibility?.outcome || A.decision?.title,
    powerUnknown,
    leadKm: leadD != null ? +leadD.toFixed(2) : null,
    catalogLeadRoadKm: catalogLead?.roadKm ?? null,
    optionStraightKm: A.estimate?.power?.option?.straightKm ?? null,
  };
}

async function evaluateId(fixtureId, catalogLoaded) {
  if (catalogLoaded) setCatalogLoaded(true);
  if (REPLAY_IDS.has(fixtureId)) {
    const { live, analysis } = await buildApiReplayLiveBag(fixtureId);
    if (!catalogLoaded) setCatalogLoaded(false);
    const pinLandClass = live.landcoverAtPin?.class;
    return evaluateSite(
      { tpd: 15, scoringModel: '9.3.1', ...(Number.isFinite(pinLandClass) ? { pinLandClass } : {}) },
      live,
      analysis,
      null,
      {},
    );
  }
  if (!FIXTURE_IDS.has(fixtureId)) return null;
  if (!catalogLoaded) setCatalogLoaded(false);
  const fix = loadFixture(fixtureId);
  return evaluateSite(
    { tpd: 15, scoringModel: '9.3.1', pinLandClass: fix.live?.landcoverAtPin?.class },
    { ...fix.live },
    fix.analysis,
    null,
    {},
  );
}

async function compareRow(id, fixtureId) {
  const fid = fixtureId || (FIXTURE_IDS.has(id) ? id : null);
  if (!fid || (!REPLAY_IDS.has(fid) && !FIXTURE_IDS.has(fid))) {
    return { id, error: 'no fixture/replay' };
  }
  const browserLike = await evaluateId(fid, false);
  const catalogRoad = await evaluateId(fid, true);
  const a = partRow(browserLike);
  const b = partRow(catalogRoad);
  return {
    id,
    fixtureId: fid,
    browserCatalogNull: a,
    catalogRoadLoaded: b,
    powerUnknownInBrowserButMappedWithCatalog: a.powerUnknown && !b.powerUnknown && b.leadKm != null,
    deltaScore: (b.score ?? 0) - (a.score ?? 0),
    catalogRoadOver15km: b.leadKm != null && b.leadKm > 15,
  };
}

const all = [
  ...GOLDEN.map((p) => ({ id: p.id, fixtureId: p.id })),
  ...CITIES,
  ...HOLDOUTS.map((h) => ({ id: h.id, fixtureId: null })),
];
const rows = [];
for (const p of all) rows.push(await compareRow(p.id, p.fixtureId));
const tileProposal = {
  fullGeojsonMb: +(fs.statSync(path.join(ROOT, 'data/substations_ap_tg.geojson')).size / 1e6).toFixed(2),
  idea: 'Split ≥33 kV features into ~0.25° tiles under public/data/grids/substations/; nearest33kvSubstation loads 1–3 tiles by pin bbox (same pattern as mandals/buildings). Optional trim: drop unknown-voltage-only rows and properties not used in scoring.',
};
console.log(JSON.stringify({ tileProposal, rows }, null, 2));