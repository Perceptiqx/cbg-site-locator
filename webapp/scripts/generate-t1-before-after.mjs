#!/usr/bin/env node
/** Emit 16-pin golden table (stdout JSON) for PR T1 before/after. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEBAPP = process.env.WEBAPP_ROOT ? path.resolve(process.env.WEBAPP_ROOT) : path.resolve(HERE, '..');
const ROOT = path.resolve(WEBAPP, '..');

const { evaluateSite } = await import(path.join(WEBAPP, 'src/assessment.js'));
const { setSubstationsCatalog } = await import(path.join(WEBAPP, 'src/power-substations.js'));
const { setSubstationsCatalog: setSS } = await import(path.join(WEBAPP, 'src/estimation.js'));
const { setGwCategoryData, gwCategoryAt } = await import(path.join(WEBAPP, 'src/gw-category.js'));
const { loadFixture } = await import(path.join(WEBAPP, 'test/golden/load-fixture.js'));
const PINS = JSON.parse(fs.readFileSync(path.join(WEBAPP, 'tests/golden/pins.json'), 'utf8')).pins;
const SS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/substations_ap_tg.geojson'), 'utf8'));
const GW = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/gw_category_ap_tg.json'), 'utf8'));
const MANDALS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/mandals_ap_tg.geojson'), 'utf8'));
setSubstationsCatalog(SS);
setSS(SS);
setGwCategoryData(GW, MANDALS);

function rowFor(id) {
  const fix = loadFixture(id);
  const live = { ...fix.live };
  const cat = gwCategoryAt(fix.lon, fix.lat, { live: live.gw?.category || null });
  if (cat) live.gw = { ...(live.gw || {}), category: cat };
  const A = evaluateSite(
    { tpd: 15, scoringModel: '9.3.1', pinLandClass: live.landcoverAtPin?.class },
    live,
    fix.analysis,
    null,
    {},
  );
  const C = A.basisEconomics || A.economics;
  const V = A.investment || {};
  const inv = V.scenarios?.base;
  const down = V.scenarios?.downside || C?.downside?.badYear || {};
  return {
    id,
    score: A.score?.score != null ? +A.score.score.toFixed(1) : null,
    verdict: A.decision?.feasibility?.outcome || A.decision?.investigate || A.decision?.title,
    margin: C?.marginKg != null ? +C.marginKg.toFixed(2) : null,
    baseCover: V.baseDebtCover ?? inv?.minDscr ?? inv?.minDscrPostRamp ?? null,
    badCover: V.badYearDebtCover ?? down.minDscrPostRamp ?? down.minDscr ?? null,
  };
}

const rows = PINS.map(p => rowFor(p.id));
console.log(JSON.stringify(rows, null, 2));