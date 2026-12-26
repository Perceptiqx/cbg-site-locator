/**
 * Root-cause the five raw-truth wrong passes against legacy contaminated counts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadAptgPolygon, tilesForBuildCoverage, tilesForCoverage, pointInGeometry, tileId,
} from './lib/aptg-coverage.mjs';
import { evaluateSetbackFromCounts } from './lib/setback-counts-eval.mjs';
import { loadCountsFromDir } from './lib/open-buildings-stream.mjs';
import { gridShapeForBounds } from '../shared/open-buildings-density.js';
import { bitmapTileBounds } from '../shared/open-buildings-bitmap.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TRUTH = path.join(HERE, '../test/data/setback-sample-1540-truth.json');
const LEGACY = path.resolve(HERE, '../.open-buildings-counts-legacy-contaminated');
const COUNTS = path.resolve(HERE, '../.open-buildings-counts');
const IDS = ['S202', 'S890', 'S910', 'S1002', 'S1365'];

function cellAt(countsDir, lon, lat) {
  const id = tileId(lon, lat);
  const { nx, ny } = gridShapeForBounds(bitmapTileBounds(id));
  const arr = loadCountsFromDir(countsDir, id, nx, ny);
  if (!arr) return { id, v: null };
  const b = bitmapTileBounds(id);
  const ix = Math.min(nx - 1, Math.max(0, Math.floor(((lon - b.west) / (b.east - b.west)) * nx)));
  const iy = Math.min(ny - 1, Math.max(0, Math.floor(((lat - b.south) / (b.north - b.south)) * ny)));
  return { id, ix, iy, v: arr[iy * nx + ix], tileSum: [...arr].reduce((a, c) => a + c, 0) };
}

const coverage = loadAptgPolygon(2);
const requiredOld = new Set(tilesForCoverage(coverage));
const requiredNew = new Set(tilesForBuildCoverage(coverage));
const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
const rows = truth.rows.filter((r) => IDS.includes(r.id));

for (const row of rows) {
  const b = row.building;
  const lon = b?.lon ?? row.lon;
  const lat = b?.lat ?? row.lat;
  const inMandal = coverage.geoms.some((g) => pointInGeometry(lon, lat, g));
  const tid = tileId(lon, lat);
  const countsDir = fs.existsSync(LEGACY) ? LEGACY : COUNTS;
  const ev = evaluateSetbackFromCounts(countsDir, row.lon, row.lat, requiredOld);
  const leg = fs.existsSync(LEGACY) ? cellAt(LEGACY, lon, lat) : null;
  const cur = cellAt(COUNTS, lon, lat);
  console.log(JSON.stringify({
    id: row.id,
    rawM: row.rawM,
    buildingInMandalPolygon: inMandal,
    buildingTile: tid,
    tileInRequiredOld: requiredOld.has(tid),
    tileInRequiredNew: requiredNew.has(tid),
    audit: { setback: ev.setback, clusterKm: ev.clusterKm, anyKm: ev.anyKm, missing: ev.missingCountsRequired },
    legacyCell: leg,
    mergedCell: cur,
    probableCauses: [
      !inMandal && 'BUG_B dropped by pointInGeometry in old stream',
      leg?.v === 0 && cur?.v === 0 && 'no count at building cell in legacy (drop or empty tile)',
      leg && leg.tileSum > 50 && 'legacy tile sum high (possible BUG_A double-count elsewhere on tile)',
    ].filter(Boolean),
  }, null, 2));
}