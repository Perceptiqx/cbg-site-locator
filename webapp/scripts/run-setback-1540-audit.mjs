/**
 * Full 1,540 dual-layer counts audit (app tile window).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAptgPolygon, tilesForCoverage } from './lib/aptg-coverage.mjs';
import { evaluateSetbackFromCounts } from './lib/setback-counts-eval.mjs';

const S2_TOKENS = ['3a3', '3a5', '3bb', '3bd'];
const PROGRESS = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.open-buildings-counts'), '.bitmap-progress.json');

function tokensProven(prog, requiredCount) {
  return S2_TOKENS.every((t) => {
    const p = prog.tokenProof?.[t];
    return Boolean(p?.byteMatch && p.requiredTileCount === requiredCount);
  });
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COUNTS = path.resolve(HERE, '../.open-buildings-counts');
const TRUTH = path.join(HERE, '../test/data/setback-sample-1540-truth.json');
const OUT = path.join(HERE, '../test/data/setback-sample-1540-audit.json');

function main() {
  const truth = JSON.parse(fs.readFileSync(TRUTH, 'utf8'));
  const requiredList = tilesForCoverage(loadAptgPolygon(2));
  const requiredSet = new Set(requiredList);
  const prog = fs.existsSync(PROGRESS) ? JSON.parse(fs.readFileSync(PROGRESS, 'utf8')) : {};
  const byteProven = tokensProven(prog, requiredList.length);
  const stats = { fail: 0, review: 0, pass: 0, pending: 0, wrongPass: 0, rawWithin300m: 0, pendingWith300m: 0 };
  const causeWhilePending = {};
  const rows = [];
  for (const row of truth.rows) {
    const ev = evaluateSetbackFromCounts(COUNTS, row.lon, row.lat, requiredSet, { tokensByteProven: byteProven });
    const wrong = row.hasBuildingWithin300m && ev.setback === 'pass';
    if (row.hasBuildingWithin300m) stats.rawWithin300m++;
    if (ev.setback === 'pending' && row.hasBuildingWithin300m) stats.pendingWith300m++;
    if (wrong) stats.wrongPass++;
    stats[ev.setback] = (stats[ev.setback] || 0) + 1;
    if (ev.setback === 'pending' && ev.cause) causeWhilePending[ev.cause] = (causeWhilePending[ev.cause] || 0) + 1;
    rows.push({
      id: row.id,
      rawM: row.rawM == null ? null : Math.round(row.rawM * 10) / 10,
      has300: row.hasBuildingWithin300m,
      setback: ev.setback,
      cause: ev.cause,
      clusterKm: ev.clusterKm,
      anyKm: ev.anyKm,
      wrong,
    });
  }
  const out = {
    builtAt: new Date().toISOString(),
    evaluator: 'evaluateSetbackFromCounts (tileIdsWithinKm + mandal tile set)',
    ...stats,
    pendingCauses: causeWhilePending,
    rows,
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ sampleN: rows.length, ...stats, pendingCauses: causeWhilePending }, null, 2));
  if (stats.wrongPass > 0) process.exit(2);
}

main();