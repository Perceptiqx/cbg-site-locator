/**
 * Snapshot score / margin / verdict / route / runner-up / power+water for the 15 audit pins.
 * Replays recorded fixtures (no live network).
 *
 * Usage:
 *   node scripts/audit-golden-snapshot.mjs [out.json] [--model 9.0]
 *   SCORING_MODEL=8.9 node scripts/audit-golden-snapshot.mjs test/golden/before-snapshot.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateSite } from '../src/assessment.js';
import { setSubstationsCatalog } from '../src/power-substations.js';
import { setSubstationsCatalog as setSS } from '../src/estimation.js';
import { setGwCategoryData, gwCategoryAt } from '../src/gw-category.js';
import { nearest33kvSubstation } from '../src/power-substations.js';
import { loadFixture } from '../test/golden/load-fixture.js';
import { powerSourceLabel, waterMatchLabel } from '../test/golden/load-fixture.js';
import '../test/load-crop-mix.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const WEB = path.resolve(HERE, '..');
const PINS = JSON.parse(fs.readFileSync(path.join(WEB, 'tests/golden/pins.json'), 'utf8')).pins;
const outArg = process.argv.find(a => a.endsWith('.json') && !a.startsWith('--'));
const outPath = outArg || path.join(WEB, 'test/golden/after-snapshot.json');
const modelArg = process.argv.includes('--model')
  ? process.argv[process.argv.indexOf('--model') + 1]
  : (process.env.SCORING_MODEL || '9.0');

const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
const GW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8'));
const MANDALS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8'));
setSubstationsCatalog(SS); setSS(SS); setGwCategoryData(GW, MANDALS);

const W = { economics: 30, offtake: 25, feedstock: 25, water: 12, power: 8 };
const partPts = (parts, key, weight) => {
  const p = parts?.[key];
  if (!p || p.v == null) return null;
  return Math.round(p.v * weight);
};

const rows = [];
for (const p of PINS) {
  const fix = loadFixture(p.id);
  const live = { ...fix.live };
  const cat = gwCategoryAt(p.lon, p.lat, { live: live.gw?.category || null });
  if (cat) live.gw = { ...(live.gw || {}), category: cat };
  const A = evaluateSite({ tpd: 15, scoringModel: modelArg, pinLandClass: live.landcoverAtPin?.class }, live, fix.analysis, null, {});
  const power = nearest33kvSubstation([p.lon, p.lat], { maxKm: 15 });
  const plan = A.scoreInputs?.routePlan || A.estimate?.inputs?.routePlan;
  const chosen = plan?.chosen;
  const runner = plan?.runnerUp;
  const score = A.score?.score ?? null;
  const margin = A.basisEconomics?.marginKg ?? A.economics?.marginKg ?? chosen?.marginKg ?? null;
  const verdict = A.decision?.feasibility?.outcome || A.decision?.title || null;
  const route = chosen?.mode || A.basisRoute || A.score?.strategy?.bestRoute || null;
  const cas = plan?.cascadeDetail?.alloc || plan?.options?.find?.(o => o.id === 'cascade');
  const gateFail = !!(A.score?.gates?.some(g => g.ok === false || g.status === 'fail')
    || /not feasible/i.test(verdict || ''));
  const landGate = A.score?.gates?.find(g => g.kind === 'landUse');
  const G = A.estimate?.napierGrid?.scoreInputs || {};
  const parts = A.score?.parts || {};
  const pts = {
    economics: partPts(parts, 'economics', W.economics),
    offtake: partPts(parts, 'offtake', W.offtake),
    feedstock: partPts(parts, 'feedstock', W.feedstock),
    water: partPts(parts, 'water', W.water),
    power: partPts(parts, 'power', W.power),
  };
  rows.push({
    id: p.id, lat: p.lat, lon: p.lon, label: p.label || p.id,
    score, marginKg: margin, verdict, route,
    runnerUp: runner?.mode || runner?.option || null,
    runnerUpGapKg: runner?.gapKg ?? null,
    cascadeStations: chosen?.cascadeStations ?? cas?.stationsUsed ?? null,
    cascadeTrucks: plan?.cascadeDetail?.fleet?.trucks ?? null,
    powerSource: powerSourceLabel(power, live.osm),
    waterMatch: waterMatchLabel(cat),
    powerResolved: !!power,
    waterResolved: !!cat?.category,
    gateFail,
    landUseStatus: landGate?.status || null,
    flipsIf: plan?.flipsIf || null,
    gridLoaded: G.gridLoaded === true,
    signUpShare: Number.isFinite(G.signUpShare) ? G.signUpShare : null,
    signUpShare10: Number.isFinite(G.signUpShare10) ? G.signUpShare10 : null,
    signUpShare25: Number.isFinite(G.signUpShare25) ? G.signUpShare25 : null,
    signUpBand: G.signUpBand || null,
    farmerEconRatio: Number.isFinite(A.estimate?.farmerEconomics?.zoneRatio) ? A.estimate.farmerEconomics.zoneRatio : null,
    partPts: pts,
  });
  console.log([
    p.id,
    score?.toFixed?.(1) ?? score,
    margin?.toFixed?.(2) ?? margin,
    verdict,
    route,
    runner?.mode || '—',
    runner?.gapKg != null ? runner.gapKg.toFixed(2) : '—',
    powerSourceLabel(power, live.osm),
    waterMatchLabel(cat),
    G.gridLoaded ? 'grid' : 'no-grid',
    Number.isFinite(G.signUpShare10) ? `${(G.signUpShare10 * 100).toFixed(1)}%` : '—',
    Number.isFinite(G.signUpShare25) ? `${(G.signUpShare25 * 100).toFixed(1)}%` : '—',
    Number.isFinite(A.estimate?.farmerEconomics?.zoneRatio) ? A.estimate.farmerEconomics.zoneRatio.toFixed(2) : '—',
    `e${pts.economics}/o${pts.offtake}/f${pts.feedstock}/w${pts.water}/p${pts.power}`,
  ].join('\t'));
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify({
  asOf: new Date().toISOString(),
  model: modelArg,
  note: 'Replayed from webapp/test/golden/fixtures — not live network',
  rows,
}, null, 2));
console.error('wrote', outPath, rows.length);
