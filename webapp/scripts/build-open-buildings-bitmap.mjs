/**
 * Statewide AP+TG Open Buildings v3 → 50 m occupancy bitmap (0.05° tiles).
 * Density: ≥10 buildings in 250 m window (5×5 cells), cross-tile. Counts kept outside repo.
 *
 * Usage: node scripts/build-open-buildings-bitmap.mjs [--dry-coverage] [--finalize-only]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  loadAptgPolygon, tilesForCoverage, tileBounds, tileId, pointInGeometry,
  TILE_DEG, MIN_CONFIDENCE,
} from './lib/aptg-coverage.mjs';
import {
  DENSITY_CELL_M, DENSITY_WINDOW_M, DENSITY_MIN_BUILDINGS,
  densityBitsFromCounts, packBitsArray, gridShapeForBounds,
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

const S2_TOKENS = ['3a3', '3a5', '3b9', '3bb', '3bd', '3a1', '3b1', '3b3', '3bf'];
const S2_TOKENS_UNAVAILABLE = ['3a7', '3bc', '3cb'];

function loadProgress() {
  if (!fs.existsSync(PROGRESS)) return { tokensDone: [], touchedTiles: {} };
  return JSON.parse(fs.readFileSync(PROGRESS, 'utf8'));
}

function saveProgress(prog) {
  fs.mkdirSync(COUNTS_DIR, { recursive: true });
  fs.writeFileSync(PROGRESS, JSON.stringify(prog));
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

async function headOk(token) {
  const res = await fetch(`${PREFIX}${token}_buildings.csv.gz`, { method: 'HEAD' });
  return res.ok;
}

async function streamToken(token, coverage, requiredSet, prog) {
  const url = `${PREFIX}${token}_buildings.csv.gz`;
  console.error(`Streaming ${token}…`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${token} HTTP ${res.status}`);
  const nodeStream = Readable.fromWeb(res.body).pipe(zlib.createGunzip());
  const rl = readline.createInterface({ input: nodeStream, crlfDelay: Infinity });
  let iLat = 0; let iLon = 1; let iConf = 3; let n = 0; let kept = 0;
  const tileCache = new Map();
  for await (const line of rl) {
    if (!n++) {
      const h = line.split(',').map(s => s.trim().toLowerCase());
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
  console.error(`  ${token}: done, kept ${kept}`);
}

function finalizeBitmap(required, requiredSet, prog) {
  const loadCountsForTile = makeLoader(requiredSet);
  const index = {
    source: 'Google Open Buildings v3 points',
    format: 'bitmap50-density',
    tileDeg: TILE_DEG,
    cellM: DENSITY_CELL_M,
    densityWindowM: DENSITY_WINDOW_M,
    densityMinBuildings: DENSITY_MIN_BUILDINGS,
    minConfidence: MIN_CONFIDENCE,
    countsPath: '.open-buildings-counts/ (gitignored, local/CI build cache)',
    coverageMarginKm: 2,
    coverage: 'Andhra Pradesh + Telangana mandals (geoBoundaries ADM3)',
    s2Tokens: S2_TOKENS,
    s2TokensUnavailable: S2_TOKENS_UNAVAILABLE,
    builtAt: new Date().toISOString(),
    tiles: [],
  };

  let habitationCells = 0; let empty = 0; let failed = 0;
  const allTokensDone = prog.tokensDone.length === S2_TOKENS.length;

  for (const id of required) {
    const bounds = tileBounds(id);
    const shape = gridShapeForBounds(bounds);
    const raw = loadCounts(id, shape.nx, shape.ny);
    let rawTotal = 0;
    if (raw) for (let i = 0; i < raw.length; i++) rawTotal += raw[i];

    let status;
    if (!allTokensDone) status = 'failed';
    else status = 'empty';

    let bitsB64 = null;
    let setCells = 0;
    if (allTokensDone) {
      const { nx, ny, bits } = densityBitsFromCounts(id, loadCountsForTile);
      for (let i = 0; i < bits.length; i++) if (bits[i]) setCells++;
      if (setCells > 0) {
        status = 'present';
        bitsB64 = packBitsArray(nx, ny, bits);
        habitationCells += setCells;
      }
      const file = `${id}.json`;
      if (bitsB64) {
        fs.writeFileSync(path.join(OUT, file), JSON.stringify({
          tileId: id, bounds, nx, ny, cellM: DENSITY_CELL_M, status: 'present', bits: bitsB64,
        }));
      } else {
        try { fs.unlinkSync(path.join(OUT, file)); } catch { /* */ }
        empty++;
      }
    } else failed++;

    if (status === 'present') { /* counted */ }
    index.tiles.push({ id, status, nx: shape.nx, ny: shape.ny, rawBuildings: rawTotal, habitationCells: setCells });
  }

  index.stats = {
    required: required.length,
    present: index.tiles.filter((t) => t.status === 'present').length,
    empty,
    failed,
    habitationCells,
  };

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 2));
  if (fs.existsSync(PROGRESS)) fs.unlinkSync(PROGRESS);
  console.error(`Index: required=${required.length} present=${index.stats.present} empty=${empty} failed=${failed}`);
}

async function main() {
  const dry = process.argv.includes('--dry-coverage');
  const finalizeOnly = process.argv.includes('--finalize-only');
  const coverage = loadAptgPolygon(2);
  const required = tilesForCoverage(coverage);
  const requiredSet = new Set(required);
  console.error(`Coverage tiles: ${required.length}, bbox`, coverage.bbox);
  fs.mkdirSync(COUNTS_DIR, { recursive: true });

  // Migrate in-progress counts from public/ if present
  for (const f of fs.existsSync(OUT) ? fs.readdirSync(OUT) : []) {
    if (f.endsWith('.counts.gz')) {
      fs.renameSync(path.join(OUT, f), path.join(COUNTS_DIR, f));
    }
  }
  const oldProg = path.join(OUT, '.bitmap-progress.json');
  if (fs.existsSync(oldProg) && !fs.existsSync(PROGRESS)) fs.renameSync(oldProg, PROGRESS);

  if (dry) {
    console.log(JSON.stringify({ tiles: required.length, bbox: coverage.bbox, tokens: S2_TOKENS }, null, 2));
    return;
  }

  const prog = loadProgress();

  if (finalizeOnly) {
    finalizeBitmap(required, requiredSet, prog);
    return;
  }

  const bad = [];
  for (const t of S2_TOKENS) if (!(await headOk(t))) bad.push(t);
  if (bad.length) throw new Error(`Missing S2 tokens: ${bad.join(', ')}`);

  for (const token of S2_TOKENS) {
    if (prog.tokensDone.includes(token)) {
      console.error(`Skip completed token ${token}`);
      continue;
    }
    await streamToken(token, coverage, requiredSet, prog);
    prog.tokensDone.push(token);
    saveProgress(prog);
  }

  const prevRequired = prog.requiredTileCount;
  if (prevRequired && prevRequired !== required.length) {
    console.error(`Coverage grew ${prevRequired} → ${required.length} tiles; supplementing all S2 tokens…`);
  }
  prog.requiredTileCount = required.length;
  saveProgress(prog);
  if (prog.tokensDone.length === S2_TOKENS.length) {
    console.error('Supplement pass (fills tiles added after earlier tokens)…');
    for (const token of S2_TOKENS) await streamToken(token, coverage, requiredSet, prog);
    saveProgress(prog);
  }

  finalizeBitmap(required, requiredSet, prog);

  for (const f of fs.existsSync(OUT) ? fs.readdirSync(OUT) : []) {
    if (f.endsWith('.json') && f !== 'index.json' && !requiredSet.has(f.replace('.json', ''))) {
      fs.unlinkSync(path.join(OUT, f));
    }
  }
}

main().catch(e => { console.error(e); process.exit(1); });