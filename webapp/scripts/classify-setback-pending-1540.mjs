/**
 * Explain pending pins in the 1,540 setback audit (app-aligned tile window).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAptgPolygon, tilesForCoverage } from './lib/aptg-coverage.mjs';
import { evaluateSetbackFromCounts } from './lib/setback-counts-eval.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COUNTS = path.resolve(HERE, '../.open-buildings-counts');
const PROGRESS = path.join(COUNTS, '.bitmap-progress.json');
const SAMPLE = path.join(HERE, '../test/data/setback-sample-1540.json');
const OUT = path.join(HERE, 'data/setback-pending-causes-1540.json');

const S2_TOKENS = ['3a3', '3a5', '3bb', '3bd'];

function loadProgress() {
  if (!fs.existsSync(PROGRESS)) return { tokenProof: {} };
  return JSON.parse(fs.readFileSync(PROGRESS, 'utf8'));
}

function main() {
  const { points } = JSON.parse(fs.readFileSync(SAMPLE, 'utf8'));
  const coverage = loadAptgPolygon(2);
  const requiredList = tilesForCoverage(coverage);
  const requiredSet = new Set(requiredList);
  const prog = loadProgress();

  const byteProven = S2_TOKENS.every((t) => Boolean(prog.tokenProof?.[t]?.byteMatch && prog.tokenProof[t].requiredTileCount === requiredList.length));
  const buckets = {
    missing_counts_required_tile: 0,
    s2_stream_not_byte_proven: 0,
    window_tile_outside_required_set: 0,
    occupancy_search_pending_cross_tile: 0,
    other: 0,
  };
  const examples = {};
  const tileHits = new Map();
  let pendingTotal = 0;
  let pendingWith300 = 0;
  let pinsWithMissingRequired = 0;

  for (const p of points) {
    const ev = evaluateSetbackFromCounts(COUNTS, p.lon, p.lat, requiredSet, { tokensByteProven: byteProven });
    if (ev.setback !== 'pending') continue;
    pendingTotal++;
    const truth300 = null; // filled below if audit merged
    void truth300;
    if (ev.cause && buckets[ev.cause] !== undefined) buckets[ev.cause]++;
    else buckets.other++;
    if (!examples[ev.cause || 'other']) examples[ev.cause || 'other'] = { id: p.id, ...ev };
    if (ev.missingCountsRequired?.length) {
      pinsWithMissingRequired++;
      for (const t of ev.missingCountsRequired) tileHits.set(t, (tileHits.get(t) || 0) + 1);
    }
  }

  const truth = JSON.parse(fs.readFileSync(path.join(HERE, '../test/data/setback-sample-1540-truth.json'), 'utf8'));
  const tMap = new Map(truth.rows.map((r) => [r.id, r.hasBuildingWithin300m]));
  for (const p of points) {
    const ev = evaluateSetbackFromCounts(COUNTS, p.lon, p.lat, requiredSet, { tokensByteProven: byteProven });
    if (ev.setback === 'pending' && tMap.get(p.id)) pendingWith300++;
  }

  const missingFiles = requiredList.filter((id) => !fs.existsSync(path.join(COUNTS, `${id}.counts.gz`)));
  const tokenProof = Object.fromEntries(S2_TOKENS.map((t) => {
    const pr = prog.tokenProof?.[t];
    return [t, Boolean(pr?.byteMatch && pr.requiredTileCount === requiredList.length)];
  }));

  const out = {
    builtAt: new Date().toISOString(),
    evaluator: 'tileIdsWithinKm(2km) + required mandal+2km tile set',
    pendingPins: pendingTotal,
    pendingWithRaw300m: pendingWith300,
    pendingPctOfSample: +(100 * pendingTotal / points.length).toFixed(1),
    tileCoverage: {
      withCounts: requiredList.length - missingFiles.length,
      required: requiredList.length,
      pct: +((1000 * (requiredList.length - missingFiles.length) / requiredList.length) / 10).toFixed(1),
      missingCountsFiles: missingFiles.length,
    },
    noteOnStream: 'Missing required .counts.gz files stay pending until re-stream marks each tile empty (byte-proven) or populated.',
    tokenByteProven: tokenProof,
    pinsWithAnyMissingRequiredTile: pinsWithMissingRequired,
    causeBuckets: buckets,
    examples,
    topMissingTilesByPendingPins: [...tileHits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
      .map(([id, n]) => ({ id, pendingPins: n })),
  };

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}

main();