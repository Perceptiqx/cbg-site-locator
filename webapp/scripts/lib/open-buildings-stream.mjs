/**
 * S2 CSV → per-tile building counts (one token dir, no seeding from merged counts).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable, Transform } from 'node:stream';
import readline from 'node:readline';
import {
  tileBounds, tileId, TILE_DEG, MIN_CONFIDENCE,
} from './aptg-coverage.mjs';
import { gridShapeForBounds } from '../../shared/open-buildings-density.js';

function cellIndex(bounds, lon, lat, shape) {
  if (lon < bounds.west || lon >= bounds.east || lat < bounds.south || lat >= bounds.north) return -1;
  const ix = Math.min(shape.nx - 1, Math.max(0, Math.floor(((lon - bounds.west) / (bounds.east - bounds.west)) * shape.nx)));
  const iy = Math.min(shape.ny - 1, Math.max(0, Math.floor(((lat - bounds.south) / (bounds.north - bounds.south)) * shape.ny)));
  return iy * shape.nx + ix;
}

export function countsPathInDir(dir, id) {
  return path.join(dir, `${id}.counts.gz`);
}

export function loadCountsFromDir(dir, id, nx, ny) {
  const p = countsPathInDir(dir, id);
  if (!fs.existsSync(p)) return null;
  const raw = zlib.gunzipSync(fs.readFileSync(p));
  const arr = new Uint16Array(nx * ny);
  for (let i = 0; i < Math.min(arr.length, raw.length / 2); i++) arr[i] = raw.readUInt16LE(i * 2);
  return arr;
}

export function saveCountsToDir(dir, id, arr) {
  fs.mkdirSync(dir, { recursive: true });
  const buf = Buffer.alloc(arr.length * 2);
  for (let i = 0; i < arr.length; i++) buf.writeUInt16LE(arr[i], i * 2);
  fs.writeFileSync(countsPathInDir(dir, id), zlib.gzipSync(buf));
}

export function computeByteMatch(compressedBytes, contentLength) {
  return contentLength != null && Number.isFinite(contentLength) && compressedBytes === contentLength;
}

export function emptyTokenDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

/** Test helper + deterministic ingest without HTTP. */
export function ingestLinesToDir(lines, requiredSet, outDir, { bbox } = {}) {
  emptyTokenDir(outDir);
  const [minLon, minLat, maxLon, maxLat] = bbox || [-180, -90, 180, 90];
  let iLat = 0; let iLon = 1; let iConf = 3; let n = 0;
  const tileCache = new Map();
  for (const line of lines) {
    if (!n++) {
      const h = line.split(',').map((s) => s.trim().toLowerCase());
      iLat = h.indexOf('latitude'); iLon = h.indexOf('longitude'); iConf = h.indexOf('confidence');
      continue;
    }
    const cols = line.split(',');
    const lat = +cols[iLat]; const lon = +cols[iLon]; const conf = +cols[iConf];
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(conf) || conf < MIN_CONFIDENCE) continue;
    if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) continue;
    const id = tileId(lon, lat);
    if (!requiredSet.has(id)) continue;
    const bounds = tileBounds(id);
    const shape = gridShapeForBounds(bounds);
    let arr = tileCache.get(id);
    if (!arr) {
      arr = new Uint16Array(shape.nx * shape.ny);
      tileCache.set(id, arr);
    }
    const idx = cellIndex(bounds, lon, lat, shape);
    if (idx < 0) continue;
    if (arr[idx] < 65535) arr[idx] += 1;
  }
  for (const [id, arr] of tileCache) saveCountsToDir(outDir, id, arr);
}

/**
 * Stream one S2 gzip into `outDir` only. Never reads existing counts in outDir or merged dir.
 */
export async function streamTokenToDir(token, url, contentLength, requiredSet, outDir, { bbox, logLabel = token } = {}) {
  emptyTokenDir(outDir);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${token} HTTP ${res.status}`);
  let compressedBytes = 0;
  let lastLog = Date.now();
  const countTransform = new Transform({
    transform(chunk, _enc, cb) {
      compressedBytes += chunk.length;
      const now = Date.now();
      if (now - lastLog >= 60_000) {
        lastLog = now;
        const pct = contentLength != null ? `${((100 * compressedBytes) / contentLength).toFixed(1)}%` : 'n/a';
        console.error(`  ${logLabel}: compressed bytes ${compressedBytes}/${contentLength ?? '?'} (${pct})`);
      }
      cb(null, chunk);
    },
  });
  const nodeStream = Readable.fromWeb(res.body).pipe(countTransform).pipe(zlib.createGunzip());
  const rl = readline.createInterface({ input: nodeStream, crlfDelay: Infinity });
  let iLat = 0; let iLon = 1; let iConf = 3; let n = 0; let kept = 0;
  const tileCache = new Map();
  const [minLon, minLat, maxLon, maxLat] = bbox || [-180, -90, 180, 90];

  for await (const line of rl) {
    if (!n++) {
      const h = line.split(',').map((s) => s.trim().toLowerCase());
      iLat = h.indexOf('latitude'); iLon = h.indexOf('longitude'); iConf = h.indexOf('confidence');
      continue;
    }
    const cols = line.split(',');
    const lat = +cols[iLat]; const lon = +cols[iLon]; const conf = +cols[iConf];
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(conf) || conf < MIN_CONFIDENCE) continue;
    if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) continue;
    const id = tileId(lon, lat);
    if (!requiredSet.has(id)) continue;
    const bounds = tileBounds(id);
    const shape = gridShapeForBounds(bounds);
    let arr = tileCache.get(id);
    if (!arr) {
      arr = new Uint16Array(shape.nx * shape.ny);
      tileCache.set(id, arr);
    }
    const idx = cellIndex(bounds, lon, lat, shape);
    if (idx < 0) continue;
    if (arr[idx] < 65535) arr[idx] += 1;
    kept++;
    if (kept % 500_000 === 0) console.error(`  ${logLabel}: kept ${kept}`);
  }

  for (const [id, arr] of tileCache) saveCountsToDir(outDir, id, arr);

  const rowsRead = Math.max(0, n - 1);
  const byteMatch = computeByteMatch(compressedBytes, contentLength);
  return {
    rowsRead,
    kept,
    compressedBytesRead: compressedBytes,
    contentLength,
    byteMatch,
  };
}

/** Sum non-overlapping S2 shard dirs into merged dir (one count per building total). */
export function mergeTokenDirs(requiredIds, tokenDirs, mergedDir) {
  fs.mkdirSync(mergedDir, { recursive: true });
  for (const id of requiredIds) {
    const bounds = tileBounds(id);
    const { nx, ny } = gridShapeForBounds(bounds);
    const merged = new Uint16Array(nx * ny);
    let any = false;
    for (const dir of tokenDirs) {
      const part = loadCountsFromDir(dir, id, nx, ny);
      if (!part) continue;
      any = true;
      for (let i = 0; i < merged.length; i++) merged[i] += part[i];
    }
    if (any) saveCountsToDir(mergedDir, id, merged);
  }
}

export function compareCountDirs(requiredIds, dirA, dirB) {
  let tilesDiffer = 0;
  let maxDelta = 0;
  let sumAbsDelta = 0;
  const samples = [];
  for (const id of requiredIds) {
    const bounds = tileBounds(id);
    const { nx, ny } = gridShapeForBounds(bounds);
    const a = loadCountsFromDir(dirA, id, nx, ny) || new Uint16Array(nx * ny);
    const b = loadCountsFromDir(dirB, id, nx, ny) || new Uint16Array(nx * ny);
    let delta = 0;
    for (let i = 0; i < a.length; i++) delta += Math.abs(a[i] - b[i]);
    if (delta > 0) {
      tilesDiffer++;
      maxDelta = Math.max(maxDelta, delta);
      sumAbsDelta += delta;
      if (samples.length < 20) samples.push({ id, cellAbsDeltaSum: delta });
    }
  }
  return { tilesDiffer, maxDelta, sumAbsDelta, samples };
}