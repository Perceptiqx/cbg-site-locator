/**
 * Statewide AP+TG Open Buildings v3 → 50 m occupancy bitmap (0.05° tiles).
 * Density: ≥10 buildings in 250 m window (5×5 cells), cross-tile. Counts kept outside repo.
 *
 * Usage: node scripts/build-open-buildings-bitmap.mjs [--dry-coverage] [--finalize-only]
 *        node scripts/build-open-buildings-bitmap.mjs --token=3a3  (one shard, fresh stream dir)
 *        node scripts/build-open-buildings-bitmap.mjs --evidence
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadAptgPolygon, tilesForBuildCoverage, tileBounds,
  MIN_CONFIDENCE, COVERAGE_SOURCE,
} from './lib/aptg-coverage.mjs';
import {
  DENSITY_CELL_M, DENSITY_WINDOW_M, DENSITY_MIN_BUILDINGS,
  anyBitsFromCounts, clusterBitsFromCounts, packBitsArray, gridShapeForBounds,
} from '../shared/open-buildings-density.js';
import {
  loadCountsFromDir, saveCountsToDir, mergeTokenDirs, streamTokenToDir,
  computeByteMatch, countsPathInDir, compareCountDirs,
} from './lib/open-buildings-stream.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const OUT = path.join(WEB, 'public/data/grids/buildings');
const COUNTS_DIR = path.resolve(WEB, '.open-buildings-counts');
const STREAM_ROOT = path.resolve(WEB, '.open-buildings-counts-stream');
const LEGACY_DIR = path.resolve(WEB, '.open-buildings-counts-legacy-contaminated');
const PROGRESS = path.join(COUNTS_DIR, '.bitmap-progress.json');
const REQUIRED_META = path.join(COUNTS_DIR, 'required-tile-meta.json');
const TOKEN_PROOF_BASENAME = 'token-proof.json';
const PREFIX = 'https://storage.googleapis.com/open-buildings-data/v3/points_s2_level_4_gzip/';

const S2_TOKENS = ['3a3', '3a5', '3bb', '3bd'];
const S2_TOKENS_UNAVAILABLE = ['3a7', '3bc', '3cb'];

function tokenProofPath(token) {
  return path.join(tokenStreamDir(token), TOKEN_PROOF_BASENAME);
}

function readTokenProof(token) {
  const p = tokenProofPath(token);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

/** Each parallel --token= run writes only its own token-proof.json (atomic). */
function writeTokenProof(token, proof) {
  const dest = tokenProofPath(token);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(proof, null, 2));
  fs.renameSync(tmp, dest);
}

function loadAggregatedProofs(requiredCount) {
  const tokenProof = {};
  for (const t of S2_TOKENS) {
    const pr = readTokenProof(t);
    if (pr) tokenProof[t] = pr;
  }
  return { tokenProof, requiredTileCount: requiredCount };
}

function loadProgress(requiredCount) {
  const count = requiredCount
    ?? (fs.existsSync(REQUIRED_META) ? JSON.parse(fs.readFileSync(REQUIRED_META, 'utf8')).requiredTileCount : null);
  return loadAggregatedProofs(count);
}

/** Single-process snapshot for humans/CI; never required for correctness. */
function saveProgressSummary(requiredCount) {
  fs.mkdirSync(COUNTS_DIR, { recursive: true });
  fs.writeFileSync(PROGRESS, JSON.stringify(loadAggregatedProofs(requiredCount), null, 2));
}

function saveRequiredMeta(requiredCount, bbox) {
  fs.mkdirSync(COUNTS_DIR, { recursive: true });
  fs.writeFileSync(REQUIRED_META, JSON.stringify({ requiredTileCount: requiredCount, bbox, at: new Date().toISOString() }, null, 2));
}

function tokenStreamDir(token) {
  return path.join(STREAM_ROOT, token);
}

function countsPath(id) {
  return countsPathInDir(COUNTS_DIR, id);
}

function loadCounts(id, nx, ny) {
  return loadCountsFromDir(COUNTS_DIR, id, nx, ny);
}

function saveCounts(id, arr) {
  saveCountsToDir(COUNTS_DIR, id, arr);
}

function makeLoader(requiredSet) {
  const cache = new Map();
  return (tid) => {
    if (!requiredSet.has(tid)) return new Uint16Array(0);
    if (cache.has(tid)) return cache.get(tid);
    const b = tileBounds(tid);
    const { nx, ny } = gridShapeForBounds(b);
    const arr = loadCounts(tid, nx, ny) || new Uint16Array(nx * ny);
    cache.set(tid, arr);
    return arr;
  };
}

async function headMeta(token) {
  const url = `${PREFIX}${token}_buildings.csv.gz`;
  const res = await fetch(url, { method: 'HEAD' });
  if (!res.ok) return { ok: false, status: res.status, url };
  const cl = res.headers.get('content-length');
  return {
    ok: true, url, contentLength: cl != null && cl !== '' ? Number(cl) : null,
  };
}

function tokenProven(prog, token, requiredCount) {
  const p = prog.tokenProof?.[token];
  return Boolean(p?.byteMatch && p.requiredTileCount === requiredCount && p.coverageSource === COVERAGE_SOURCE);
}

function allTokensProven(prog, requiredCount) {
  return S2_TOKENS.every((t) => tokenProven(prog, t, requiredCount));
}

async function streamToken(token, requiredSet, prog, coverage) {
  const meta = await headMeta(token);
  if (!meta.ok) throw new Error(`${token}: upstream missing (HEAD ${meta.status}) — not marking done`);
  const { url, contentLength } = meta;
  console.error(`Streaming ${token} (fresh) ${url}${contentLength != null ? ` Content-Length=${contentLength}` : ' Content-Length=MISSING'}`);
  const outDir = tokenStreamDir(token);
  const stats = await streamTokenToDir(token, url, contentLength, requiredSet, outDir, {
    bbox: coverage.bbox,
    logLabel: token,
  });
  const byteMatch = computeByteMatch(stats.compressedBytesRead, contentLength);
  const proof = {
    mode: 'fresh-shard',
    finishedAt: new Date().toISOString(),
    streamDir: outDir,
    ...stats,
    byteMatch,
    requiredTileCount: requiredSet.size,
    coverageBBox: coverage.bbox,
    coverageSource: COVERAGE_SOURCE,
  };
  console.error(`  ${token}: done rows=${stats.rowsRead} kept=${stats.kept} bytes=${stats.compressedBytesRead}/${contentLength ?? 'unknown'} match=${byteMatch}`);
  if (!byteMatch) {
    throw new Error(`${token}: byte proof failed (compressed=${stats.compressedBytesRead} contentLength=${contentLength})`);
  }
  writeTokenProof(token, proof);
  return proof;
}

function mergeAllShards(required, prog) {
  const dirs = S2_TOKENS.map((t) => tokenStreamDir(t));
  console.error(`Merging ${dirs.length} shard dirs → ${COUNTS_DIR}`);
  mergeTokenDirs(required, dirs, COUNTS_DIR);
}

function printEvidence(prog, requiredCount) {
  const rows = S2_TOKENS.map((token) => {
    const p = prog.tokenProof?.[token];
    return {
      token,
      proven: tokenProven(prog, token, requiredCount),
      rowsRead: p?.rowsRead ?? null,
      kept: p?.kept ?? null,
      compressedBytesRead: p?.compressedBytesRead ?? null,
      contentLength: p?.contentLength ?? null,
      byteMatch: p?.byteMatch ?? false,
      requiredTileCount: p?.requiredTileCount ?? null,
      coverageSource: p?.coverageSource ?? null,
      finishedAt: p?.finishedAt ?? null,
    };
  });
  console.log(JSON.stringify({
    requiredTileCount: requiredCount,
    allProven: allTokensProven(prog, requiredCount),
    tokens: rows,
    unavailable: S2_TOKENS_UNAVAILABLE.map((token) => ({ token, upstream: '404/unavailable per HEAD' })),
  }, null, 2));
}

function finalizeBitmap(required, requiredSet, prog) {
  const requiredCount = required.length;
  if (!allTokensProven(prog, requiredCount)) {
    throw new Error('Refusing finalize: not all S2 tokens have byte-matched proofs for current tile list');
  }
  mergeAllShards(required, prog);
  const loadCountsForTile = makeLoader(requiredSet);
  const index = {
    source: 'Google Open Buildings v3 points',
    format: 'bitmap50-dual-layer',
    tileDeg: 0.05,
    cellM: DENSITY_CELL_M,
    densityWindowM: DENSITY_WINDOW_M,
    densityMinBuildings: DENSITY_MIN_BUILDINGS,
    minConfidence: MIN_CONFIDENCE,
    countsPath: '.open-buildings-counts/ (gitignored, local/CI build cache)',
    coverageMarginKm: 2,
    coverage: 'Andhra Pradesh + Telangana mandals (geoBoundaries ADM3) + state gap fill',
    coverageSource: COVERAGE_SOURCE,
    requiredTileCount: requiredCount,
    tokenProof: prog.tokenProof,
    s2Tokens: S2_TOKENS,
    s2TokensUnavailable: S2_TOKENS_UNAVAILABLE,
    builtAt: new Date().toISOString(),
    tiles: [],
  };

  let habitationCells = 0; let empty = 0;

  for (const id of required) {
    const bounds = tileBounds(id);
    const shape = gridShapeForBounds(bounds);
    const raw = loadCounts(id, shape.nx, shape.ny);
    let rawTotal = 0;
    if (raw) for (let i = 0; i < raw.length; i++) rawTotal += raw[i];

    let status = 'empty';
    let anyCells = 0; let clusterCells = 0;
    const { nx, ny, bits: bitsAny } = anyBitsFromCounts(id, loadCountsForTile);
    const { bits: bitsCluster } = clusterBitsFromCounts(id, loadCountsForTile);
    for (let i = 0; i < bitsAny.length; i++) if (bitsAny[i]) anyCells++;
    for (let i = 0; i < bitsCluster.length; i++) if (bitsCluster[i]) clusterCells++;
    const file = `${id}.json`;
    if (rawTotal > 0 || anyCells > 0) {
      status = 'present';
      const bitsAnyB64 = anyCells ? packBitsArray(nx, ny, bitsAny) : null;
      const bitsClusterB64 = clusterCells ? packBitsArray(nx, ny, bitsCluster) : null;
      habitationCells += clusterCells;
      fs.writeFileSync(path.join(OUT, file), JSON.stringify({
        tileId: id, bounds, nx, ny, cellM: DENSITY_CELL_M, status: 'present',
        bitsAny: bitsAnyB64, bitsCluster: bitsClusterB64,
      }));
    } else {
      try { fs.unlinkSync(path.join(OUT, file)); } catch { /* */ }
      empty++;
    }
    index.tiles.push({
      id, status, nx: shape.nx, ny: shape.ny, rawBuildings: rawTotal,
      anyCells, habitationCells: clusterCells,
    });
  }

  index.stats = {
    required: required.length,
    present: index.tiles.filter((t) => t.status === 'present').length,
    empty,
    failed: 0,
    habitationCells,
  };

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 2));
  pruneStaleBuildingTiles(requiredSet);
  try { fs.unlinkSync(PROGRESS); } catch { /* */ }
  console.error(`Index: required=${required.length} present=${index.stats.present} empty=${empty}`);
}

/** T1.1: drop raw-footprint prefetch tiles; keep only dual-layer required JSON. */
export function pruneStaleBuildingTiles(requiredSet, outDir = OUT) {
  if (!fs.existsSync(outDir)) return { removed: 0 };
  let removed = 0;
  for (const f of fs.readdirSync(outDir)) {
    if (f === 'index.json') continue;
    if (!f.endsWith('.json')) continue;
    const id = f.replace(/\.json$/, '');
    const fp = path.join(outDir, f);
    if (!requiredSet.has(id)) {
      fs.unlinkSync(fp);
      removed++;
      continue;
    }
    try {
      const j = JSON.parse(fs.readFileSync(fp, 'utf8'));
      const dual = j.format === 'bitmap50-dual-layer' || (j.bitsAny != null || j.bitsCluster != null);
      const legacyPoint = j.count != null && !j.bitsAny && !j.bitsCluster;
      if (legacyPoint || (j.bits && !j.bitsCluster && !j.bitsAny && j.cellM !== DENSITY_CELL_M)) {
        fs.unlinkSync(fp);
        removed++;
      }
    } catch {
      fs.unlinkSync(fp);
      removed++;
    }
  }
  return { removed };
}

async function main() {
  const dry = process.argv.includes('--dry-coverage');
  const finalizeOnly = process.argv.includes('--finalize-only');
  const evidenceOnly = process.argv.includes('--evidence');
  const compareLegacy = process.argv.includes('--compare-legacy');
  const onlyToken = process.argv.find((a) => a.startsWith('--token='))?.split('=')[1];

  const coverage = loadAptgPolygon(2);
  const required = tilesForBuildCoverage(coverage);
  const requiredSet = new Set(required);
  const requiredCount = required.length;
  console.error(`Coverage tiles: ${requiredCount}, bbox`, coverage.bbox);

  if (dry) {
    console.log(JSON.stringify({ tiles: requiredCount, bbox: coverage.bbox, tokens: S2_TOKENS }, null, 2));
    return;
  }

  if (!process.argv.includes('--keep-legacy')) {
    fs.mkdirSync(LEGACY_DIR, { recursive: true });
    fs.mkdirSync(COUNTS_DIR, { recursive: true });
    for (const f of fs.readdirSync(COUNTS_DIR)) {
      if (f.endsWith('.counts.gz')) {
        const dest = path.join(LEGACY_DIR, f);
        if (!fs.existsSync(dest)) fs.renameSync(path.join(COUNTS_DIR, f), dest);
      }
    }
  }
  fs.mkdirSync(COUNTS_DIR, { recursive: true });
  fs.mkdirSync(STREAM_ROOT, { recursive: true });

  saveRequiredMeta(requiredCount, coverage.bbox);
  let prog = loadProgress(requiredCount);
  const syncLogs = process.argv.includes('--sync-proofs-from-logs');
  if (syncLogs) {
    const { syncTokenProofsFromLogs } = await import('./sync-token-proofs-from-logs.mjs');
    syncTokenProofsFromLogs({ requiredCount, coverage });
    prog = loadProgress(requiredCount);
  }
  const prevCount = prog.requiredTileCount;
  if (prevCount != null && prevCount !== requiredCount) {
    console.error(`Tile list changed (${prevCount} → ${requiredCount}); clearing shard proofs`);
    for (const t of S2_TOKENS) {
      try { fs.unlinkSync(tokenProofPath(t)); } catch { /* */ }
    }
    prog = loadProgress(requiredCount);
  }

  if (compareLegacy && fs.existsSync(LEGACY_DIR)) {
    const report = compareCountDirs(required, LEGACY_DIR, COUNTS_DIR);
    console.log(JSON.stringify({ legacyDir: LEGACY_DIR, mergedDir: COUNTS_DIR, ...report }, null, 2));
    return;
  }

  if (evidenceOnly) {
    printEvidence(prog, requiredCount);
    return;
  }

  if (finalizeOnly) {
    printEvidence(prog, requiredCount);
    finalizeBitmap(required, requiredSet, prog);
    return;
  }

  for (const t of S2_TOKENS_UNAVAILABLE) {
    const m = await headMeta(t);
    if (m.ok) console.error(`Warning: ${t} exists upstream but is listed unavailable`);
  }
  const tokensToRun = onlyToken ? [onlyToken] : S2_TOKENS;
  for (const t of tokensToRun) {
    if (!S2_TOKENS.includes(t)) throw new Error(`Unknown token ${t}`);
    const m = await headMeta(t);
    if (!m.ok) throw new Error(`Missing S2 token ${t}(${m.status})`);
  }

  for (const token of tokensToRun) {
    if (tokenProven(prog, token, requiredCount)) {
      console.error(`Skip proven token ${token}`);
      continue;
    }
    await streamToken(token, requiredSet, prog, coverage);
    prog = loadProgress(requiredCount);
  }

  if (!onlyToken) saveProgressSummary(requiredCount);

  if (allTokensProven(prog, requiredCount)) {
    mergeAllShards(required, prog);
    let settledEmpty = 0;
    for (const id of required) {
      if (fs.existsSync(countsPath(id))) continue;
      const shape = gridShapeForBounds(tileBounds(id));
      saveCounts(id, new Uint16Array(shape.nx * shape.ny));
      settledEmpty++;
    }
    if (settledEmpty) console.error(`Settled ${settledEmpty} required tiles as empty counts after merge.`);
  }

  printEvidence(prog, requiredCount);
  if (process.argv.includes('--finalize')) {
    finalizeBitmap(required, requiredSet, prog);
  } else if (allTokensProven(prog, requiredCount)) {
    console.error('All tokens proven; merged counts ready. Run --finalize-only to write bitmap.');
  } else {
    console.error('Shard stream incomplete; re-run per token or without --token= for remaining.');
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isCli) {
  main().catch((e) => { console.error(e); process.exit(1); });
}