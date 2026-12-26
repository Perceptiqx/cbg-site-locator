/**
 * Rerun 1,540 sample through habitationDistance + setbackGate (loader snapshot wired).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { habitationDistance, setbackGate } from '../src/habitation.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TRUTH = path.join(HERE, '../test/data/setback-sample-1540-truth.json');
const OUT = path.join(HERE, '../test/data/setback-sample-1540-gate-audit.json');

function gateStatusForLoad(r) {
  const live = { pt: [r.lon, r.lat], buildings: { setback: r.setback } };
  const pt = live.pt;
  const H = habitationDistance(pt, live);
  const gate = setbackGate(H, undefined, null, live);
  const loader = r.setback?.status ?? (r.pending ? 'pending' : 'pass');
  return { loader, gateStatus: gate.status, H };
}

async function main() {
  const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
  const tiles = await import(pathToFileURL(path.join(HERE, '../src/open-buildings-tiles.js')).href);
  const { resetOpenBuildingsTileCache, loadOpenBuildingsNear, loadBuildingsIndex } = tiles;

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.includes('/data/grids/buildings/')) {
      const rel = url.split('/data/grids/buildings/')[1].split('?')[0];
      const file = path.join(HERE, '../public/data/grids/buildings', rel);
      if (!fs.existsSync(file)) return new Response('{}', { status: 404 });
      return new Response(fs.readFileSync(file), { headers: { 'Content-Type': 'application/json' } });
    }
    return origFetch(input);
  };

  resetOpenBuildingsTileCache();
  await loadBuildingsIndex();

  const rows = [];
  let wrongPassLoader = 0;
  let wrongPassGate = 0;
  let loaderGateDiff = 0;
  let loneWithin250Review = 0;

  for (const row of truth.rows) {
    resetOpenBuildingsTileCache();
    const r = await loadOpenBuildingsNear([row.lon, row.lat], { maxKm: 2 });
    const { loader, gateStatus } = gateStatusForLoad({ ...row, ...r, setback: r.setback });
    const wrongL = row.hasBuildingWithin300m && loader === 'pass';
    const wrongG = row.hasBuildingWithin300m && gateStatus === 'pass';
    if (wrongL) wrongPassLoader++;
    if (wrongG) wrongPassGate++;
    if (loader !== gateStatus) loaderGateDiff++;

    const clusterM = r.setback?.clusterKm != null ? r.setback.clusterKm * 1000 : null;
    const anyM = r.setback?.anyKm != null ? r.setback.anyKm * 1000 : null;
    const loneAnyOnly = anyM != null && anyM < 250 && (clusterM == null || clusterM >= 250);
    if (loneAnyOnly && gateStatus === 'review') loneWithin250Review++;

    rows.push({
      id: row.id,
      has300: row.hasBuildingWithin300m,
      loader,
      gate: gateStatus,
      differ: loader !== gateStatus,
      wrongLoader: wrongL,
      wrongGate: wrongG,
      loneAnyOnly,
    });
  }

  globalThis.fetch = origFetch;

  const stats = {
    builtAt: new Date().toISOString(),
    sampleN: rows.length,
    wrongPassLoader,
    wrongPassGate,
    loaderGateDiff,
    loneAnyOnlyWithin250m: rows.filter((x) => x.loneAnyOnly).length,
    loneAnyOnlyGateReview: loneWithin250Review,
    loneAnyOnlyGateFail: rows.filter((x) => x.loneAnyOnly && x.gate === 'fail').length,
    loneAnyOnlyGateNotReview: rows.filter((x) => x.loneAnyOnly && x.gate !== 'review').length,
  };
  fs.writeFileSync(OUT, JSON.stringify({ ...stats, rows }, null, 2));
  console.log(JSON.stringify(stats, null, 2));
  if (wrongPassGate > 0) process.exit(2);
}

main().catch((e) => { console.error(e); process.exit(1); });