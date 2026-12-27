#!/usr/bin/env node
/** Hypothetical power km: catalog road (Node) vs option straight (browser race) vs road everywhere. Not committed scoring. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateSite } from '../src/assessment.js';
import { loadFixture } from '../test/golden/load-fixture.js';
import { evaluateGoldenWithApiReplay } from '../test/helpers/golden-eval-api-replay.mjs';
import { powerFactors85 } from '../src/sitescore.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData } from '../src/gw-category.js';
import { CONNECTION_COSTS as K } from '../src/config/utility-rules.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
setSubstationsCatalog(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8')));
setSS(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8')));
setGwCategoryData(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8')),
  JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8')),
);

const GOLDEN = JSON.parse(fs.readFileSync(path.join(HERE, '../test/golden/fixtures/index.json'), 'utf8')).pins;
const CITIES = [
  { id: 'guntur-centre', lat: 16.3067, lon: 80.4365 },
  { id: 'vijayawada-centre', lat: 16.5062, lon: 80.648 },
  { id: 'warangal-centre', lat: 17.9784, lon: 79.5941 },
  { id: 'tirupati-centre', lat: 13.6288, lon: 79.4192 },
];
const HOLDOUTS = [
  { id: 'H01', lat: 15.912, lon: 79.62 }, { id: 'H03', lat: 18.95, lon: 78.1 },
  { id: 'H04', lat: 17.55, lon: 81.2 }, { id: 'H05', lat: 16.1, lon: 77.9 },
  { id: 'H06', lat: 19.2, lon: 79.8 }, { id: 'H07', lat: 13.1, lon: 78.6 },
  { id: 'H08', lat: 17.208, lon: 79.017 }, { id: 'H09', lat: 15.4, lon: 80.1 },
  { id: 'H10', lat: 14.224, lon: 79.37 }, { id: 'H11', lat: 17.90395, lon: 80.132822 },
];

const FIXTURE_IDS = new Set(fs.readdirSync(path.join(HERE, '../test/golden/fixtures')).filter((f) => f.endsWith('.json') && f !== 'index.json').map((f) => f.replace('.json', '')));

async function evalPin(id) {
  const replayPath = path.join(HERE, `../test/golden/fixtures/api-replay/${id}.json`);
  if (fs.existsSync(replayPath)) {
    const { A } = await evaluateGoldenWithApiReplay(id);
    return A;
  }
  if (!FIXTURE_IDS.has(id)) return null;
  const fix = loadFixture(id);
  const live = { ...fix.live };
  return evaluateSite(
    { tpd: 15, scoringModel: '9.3.1', pinLandClass: live.landcoverAtPin?.class },
    live,
    fix.analysis,
    null,
    {},
  );
}

function rescorePower(A, leadKm) {
  const X = { ...A.estimate, power: { ...A.estimate.power, lead: { ...A.estimate.power.lead, d: leadKm } } };
  const pf = powerFactors85(A.inputs, X);
  const parts = { ...A.score.parts };
  const pc = pf.reduce((s, f) => s + (f.value ?? 0) * f.weight / 100, 0);
  parts.power = { ...parts.power, v: pc };
  const weights = A.score.weights;
  let sum = 0, w = 0;
  for (const k of Object.keys(weights)) {
    if (parts[k]?.v != null) { sum += parts[k].v * weights[k]; w += weights[k]; }
  }
  const score = w ? Math.round((sum / w) * 100) : null;
  return { power100: Math.round(pc * 100), score, blockStrong: leadKm == null || leadKm > 15 };
}

async function row(id) {
  let A;
  try {
    A = await evalPin(id === 'guntur-centre' ? 'Guntur_centre' : id);
  } catch (e) {
    return { id, error: e.message };
  }
  if (!A?.estimate?.power) return { id, error: A ? 'missing power estimate' : 'no fixture' };
  const est = A.estimate.power;
  const roadKm = est?.catalogLead?.roadKm ?? est?.option?.routeKm ?? A.inputs.connectionKm;
  const straightKm = est?.option?.straightKm ?? est?.catalogLead?.straightKm;
  const browserKm = est?.option && est?.catalogLead ? straightKm : roadKm;
  const nodeKm = est?.catalogLead ? roadKm : straightKm;
  const baseline = { power: Math.round((A.score.parts.power?.v ?? 0) * 100), score: A.score.score, verdict: A.decision?.feasibility?.outcome || A.decision?.title };
  const browserSim = rescorePower(A, browserKm);
  const roadOnly = rescorePower(A, roadKm);
  return {
    id,
    roadKm: roadKm?.toFixed?.(2),
    straightKm: straightKm?.toFixed?.(2),
    nodeLeadKm: nodeKm?.toFixed?.(2),
    browserLeadKm: browserKm?.toFixed?.(2),
    baseline,
    browserStraightSim: browserSim,
    roadKmEverywhere: roadOnly,
    strongBlockedRoad: roadKm > 15,
  };
}

const all = [
  ...GOLDEN.map((p) => ({ id: p.id, lat: p.lat, lon: p.lon })),
  ...CITIES,
  ...HOLDOUTS,
];
const out = [];
for (const p of all) out.push(await row(p.id));
console.log(JSON.stringify({ routeFactor: K.routeFactor, rows: out }, null, 2));