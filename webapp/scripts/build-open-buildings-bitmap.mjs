/**
 * Statewide AP+TG Open Buildings v3 → 50 m occupancy bitmap (0.05° tiles).
 * Density: ≥10 buildings in 250 m window (5×5 cells), cross-tile. Counts kept outside repo.
 *
 * Usage: node scripts/build-open-buildings-bitmap.mjs [--dry-coverage] [--finalize-only]
 *        node scripts/build-open-buildings-bitmap.mjs --evidence  (print token proofs, no finalize)
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable, Transform } from 'node:stream';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  loadAptgPolygon, tilesForCoverage, tileBounds, tileId, pointInGeometry,
  TILE_DEG, MIN_CONFIDENCE, COVERAGE_SOURCE,
} from './lib/aptg-coverage.mjs';
import {
  DENSITY_CELL_M, DENSITY_WINDOW_M, DENSITY_MIN_BUILDINGS,
  anyBitsFromCounts, clusterBitsFromCounts, packBitsArray, gridShapeForBounds,
} from '../shared/open-buildings-density.js';

function cellIndex(bounds, lon, lat, shape) {
  if (lon < bounds.west || lon >= bounds.east || lat < bounds.south || lat >= bounds.north) return -1;
  const ix = Math.min(shape.nx - 1, Math.max(0, Math.floor(((lon - bounds.west) / (bounds.east - bounds.west)) * shape.nx)));
  const iy = Math.min(shape.ny - 1, Math.max(0, Math.floor(((lat - bounds.south) / (bounds.north - bounds.south)) * shape.ny)));
  return iy * shape.nx + ix;
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(HERE, '..');
const OUT = path.join(WEB, 'public/data/grids/buildings');
const COUNTS_DIR = path.resolve(WEB, '.open-buildings-counts');
const PROGRESS = path.join(COUNTS_DIR, '.bitmap-progress.json');
const PREFIX = 'https://storage.googleapis.com/open-buildings-data/v3/points_s2_level_4_gzip/';

// AP+TG mandals +2 km: only these L4 shards overlap (T1.2 item 5 audit).
const S2_TOKENS = ['3a3', '3a5', '3bb', '3bd'];
const S2_TOKENS_UNAVAILABLE = ['3a7', '3bc', '3cb'];

function loadProgress() {
  if (!fs.existsSync(PROGRESS)) {
    return { tokenProof: {}, touchedTiles: {}, requiredTileCount: null };
  }
  const p = JSON.parse(fs.readFileSync(PROGRESS, 'utf8'));
  p.tokenProof = p.tokenProof || {};
  p.touchedTiles = p.touchedTiles || {};
  return p;
}

function saveProgress(prog) {
  fs.mkdirSync(COUNTS_DIR, { recursive: true });
  fs.writeFileSync(PROGRESS, JSON.stringify(prog, null, 2));
}

function countsPath(id) {
  return path.join(COUNTS_DIR, `${id}.counts.gz`);
}

function loadCounts(id, nx, ny) {
  const p = countsPath(id);
  if (!fs.existsSync(p)) return null;
  const raw = zlib.gunzipSync(fs.readFileSync(p));
  const arr = new Uint16Array(nx * ny);
  for (let i = 0; i < Math.min(arr.length, raw.length / 2); i++) arr[i] = raw.readUInt16LE(i * 2);
  return arr;
}

function saveCounts(id, arr) {
  const buf = Buffer.alloc(arr.length * 2);
  for (let i = 0; i < arr.length; i++) buf.writeUInt16LE(arr[i], i * 2);
  fs.writeFileSync(countsPath(id), zlib.gzipSync(buf));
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

/**
 * Stream one S2 gzip CSV to completion; record byte proof before marking done.
 */
async function streamToken(token, coverage, requiredSet, prog, { mode = 'stream' } = {}) {
  const meta = await headMeta(token);
  if (!meta.ok) throw new Error(`${token}: upstream missing (HEAD ${meta.status}) — not marking done`);
  const url = meta.url;
  const contentLength = meta.contentLength;
  console.error(`Streaming ${token} (${mode}) ${url}${contentLength != null ? ` Content-Length=${contentLength}` : ''}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${token} HTTP ${res.status}`);
  let compressedBytes = 0;
  const countTransform = new Transform({
    transform(chunk, _enc, cb) {
      compressedBytes += chunk.length;
      cb(null, chunk);
    },
  });
  const nodeStream = Readable.fromWeb(res.body).pipe(countTransform).pipe(zlib.createGunzip());
  const rl = readline.createInterface({ input: nodeStream, crlfDelay: Infinity });
  let iLat = 0; let iLon = 1; let iConf = 3; let n = 0; let kept = 0;
  const tileCache = new Map();
  const requiredTileCount = requiredSet.size;
  for await (const line of rl) {
    if (!n++) {
      const h = line.split(',').map((s) => s.trim().toLowerCase());
      iLat = h.indexOf('latitude'); iLon = h.indexOf('longitude'); iConf = h.indexOf('confidence');
      continue;
    }
    const cols = line.split(',');
    const lat = +cols[iLat]; const lon = +cols[iLon]; const conf = +cols[iConf];
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(conf) || conf < MIN_CONFIDENCE) continue;
    const [minLon, minLat, maxLon, maxLat] = coverage.bbox;
    if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) continue;
    if (!coverage.geoms.some((g) => pointInGeometry(lon, lat, g))) continue;
    const id = tileId(lon, lat);
    if (!requiredSet.has(id)) continue;
    const bounds = tileBounds(id);
    const shape = gridShapeForBounds(bounds);
    let arr = tileCache.get(id);
    if (!arr) {
      arr = loadCounts(id, shape.nx, shape.ny) || new Uint16Array(shape.nx * shape.ny);
      tileCache.set(id, arr);
    }
    const idx = cellIndex(bounds, lon, lat, shape);
    if (idx < 0) continue;
    if (arr[idx] < 65535) arr[idx] += 1;
    kept++;
    if (kept % 500_000 === 0) console.error(`  ${token}: kept ${kept}`);
  }
  for (const [id, arr] of tileCache) {
    saveCounts(id, arr);
    prog.touchedTiles[id] = (prog.touchedTiles[id] || 0) + 1;
  }
  const rowsRead = Math.max(0, n - 1);
  const byteMatch = contentLength == null || compressedBytes === contentLength;
  const proof = {
    mode,
    finishedAt: new Date().toISOString(),
    rowsRead,
    kept,
    compressedBytesRead: compressedBytes,
    contentLength,
    byteMatch,
    requiredTileCount,
    coverageBBox: coverage.bbox,
    coverageSource: COVERAGE_SOURCE,
  };
  console.error(`  ${token}: done rows=${rowsRead} kept=${kept} bytes=${compressedBytes}/${contentLength ?? 'unknown'} match=${byteMatch}`);
  if (!byteMatch) {
    throw new Error(`${token}: incomplete stream (${compressedBytes} !== ${contentLength}); not recording proof`);
  }
  prog.tokenProof[token] = proof;
  return proof;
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
  const unavailable = S2_TOKENS_UNAVAILABLE.map((token) => ({ token, upstream: '404/unavailable per HEAD' }));
  console.log(JSON.stringify({
    requiredTileCount: requiredCount,
    allProven: allTokensProven(prog, requiredCount),
    tokens: rows,
    unavailable,
  }, null, 2));
}

function finalizeBitmap(required, requiredSet, prog) {
  const requiredCount = required.length;
  if (!allTokensProven(prog, requiredCount)) {
    throw new Error('Refusing finalize: not all S2 tokens have byte-matched proofs for current tile list');
  }
  const loadCountsForTile = makeLoader(requiredSet);
  const index = {
    source: 'Google Open Buildings v3 points',
    format: 'bitmap50-dual-layer',
    tileDeg: TILE_DEG,
    cellM: DENSITY_CELL_M,
    densityWindowM: DENSITY_WINDOW_M,
    densityMinBuildings: DENSITY_MIN_BUILDINGS,
    minConfidence: MIN_CONFIDENCE,
    countsPath: '.open-buildings-counts/ (gitignored, local/CI build cache)',
    coverageMarginKm: 2,
    coverage: 'Andhra Pradesh + Telangana mandals (geoBoundaries ADM3)',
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
        bits: bitsClusterB64,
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
  fs.unlinkSync(PROGRESS);
  console.error(`Index: required=${required.length} present=${index.stats.present} empty=${empty}`);
}

async function main() {
  const dry = process.argv.includes('--dry-coverage');
  const finalizeOnly = process.argv.includes('--finalize-only');
  const evidenceOnly = process.argv.includes('--evidence');
  const coverage = loadAptgPolygon(2);
  const required = tilesForCoverage(coverage);
  const requiredSet = new Set(required);
  const requiredCount = required.length;
  console.error(`Coverage tiles: ${requiredCount}, bbox`, coverage.bbox);
  fs.mkdirSync(COUNTS_DIR, { recursive: true });

  for (const f of fs.existsSync(OUT) ? fs.readdirSync(OUT) : []) {
    if (f.endsWith('.counts.gz')) {
      fs.renameSync(path.join(OUT, f), path.join(COUNTS_DIR, f));
    }
  }
  const oldProg = path.join(OUT, '.bitmap-progress.json');
  if (fs.existsSync(oldProg) && !fs.existsSync(PROGRESS)) fs.renameSync(oldProg, PROGRESS);

  if (dry) {
    console.log(JSON.stringify({ tiles: requiredCount, bbox: coverage.bbox, tokens: S2_TOKENS }, null, 2));
    return;
  }

  const prog = loadProgress();
  if (prog.requiredTileCount !== requiredCount) {
    console.error(`Tile list changed (${prog.requiredTileCount} → ${requiredCount}); invalidating token proofs`);
    prog.tokenProof = {};
    prog.requiredTileCount = requiredCount;
    saveProgress(prog);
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
  const bad = [];
  for (const t of S2_TOKENS) {
    const m = await headMeta(t);
    if (!m.ok) bad.push(`${t}(${m.status})`);
  }
  if (bad.length) throw new Error(`Missing S2 tokens: ${bad.join(', ')}`);

  for (const token of S2_TOKENS) {
    if (tokenProven(prog, token, requiredCount)) {
      console.error(`Skip proven token ${token}`);
      continue;
    }
    await streamToken(token, coverage, requiredSet, prog, { mode: 'full' });
    saveProgress(prog);
  }

  if (allTokensProven(prog, requiredCount)) {
    let settledEmpty = 0;
    for (const id of required) {
      if (fs.existsSync(countsPath(id))) continue;
      const shape = gridShapeForBounds(tileBounds(id));
      saveCounts(id, new Uint16Array(shape.nx * shape.ny));
      settledEmpty++;
    }
    if (settledEmpty) console.error(`Settled ${settledEmpty} required tiles as empty counts (byte-proven stream, zero buildings).`);
  }

  printEvidence(prog, requiredCount);
  if (process.argv.includes('--finalize')) {
    finalizeBitmap(required, requiredSet, prog);
  } else {
    console.error('Stream complete; counts cached. Re-run with --finalize-only (after proofs) or --finalize to write bitmap tiles.');
  }

  for (const f of fs.existsSync(OUT) ? fs.readdirSync(OUT) : []) {
    if (f.endsWith('.json') && f !== 'index.json' && !requiredSet.has(f.replace('.json', ''))) {
      fs.unlinkSync(path.join(OUT, f));
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });