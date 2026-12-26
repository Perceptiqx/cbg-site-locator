/**
 * Post-finalize: rerun 1,540 sample using app loader (committed index + JSON tiles).
 * Run after finalize from repo root: node scripts/run-setback-1540-bitmap-audit.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TRUTH = path.join(HERE, '../test/data/setback-sample-1540-truth.json');
const OUT = path.join(HERE, '../test/data/setback-sample-1540-bitmap-audit.json');

async function main() {
  const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
  const tiles = await import(pathToFileURL(path.join(HERE, '../src/open-buildings-tiles.js')).href);
  const { resetOpenBuildingsTileCache, loadOpenBuildingsNear, loadBuildingsIndex } = tiles;

  const indexPath = path.join(HERE, '../public/data/grids/buildings/index.json');
  if (!fs.existsSync(indexPath)) {
    console.error('Missing committed buildings index — finalize bitmap first');
    process.exit(1);
  }

  const origFetch = globalThis.fetch;
  const base = pathToFileURL(path.join(HERE, '../public/')) + '/';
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
  let wrongPass = 0;
  for (const row of truth.rows) {
    resetOpenBuildingsTileCache();
    const r = await loadOpenBuildingsNear([row.lon, row.lat], { maxKm: 2 });
    const setback = r.setback?.status || (r.pending ? 'pending' : 'pass');
    const wrong = row.hasBuildingWithin300m && setback === 'pass';
    if (wrong) wrongPass++;
    rows.push({
      id: row.id,
      has300: row.hasBuildingWithin300m,
      rawM: row.rawM,
      setback,
      pending: !!r.pending,
      coverageComplete: r.setback?.coverageComplete,
      wrong,
    });
  }
  globalThis.fetch = origFetch;
  const stats = {
    builtAt: new Date().toISOString(),
    evaluator: 'loadOpenBuildingsNear (committed bitmap)',
    sampleN: rows.length,
    wrongPass,
    pending: rows.filter((r) => r.setback === 'pending').length,
    pendingWith300m: rows.filter((r) => r.setback === 'pending' && r.has300).length,
  };
  fs.writeFileSync(OUT, JSON.stringify({ ...stats, rows }, null, 2));
  console.log(JSON.stringify(stats, null, 2));
  if (wrongPass > 0) process.exit(2);
}

main().catch((e) => { console.error(e); process.exit(1); });