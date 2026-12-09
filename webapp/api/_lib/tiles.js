/**
 * Model 8.6 — async 0.25° snapshot tile loader with LRU cache.
 * Paths: public/data/snapshots/tiles/{layer}/{x}_{y}.json.gz + index.json
 * Never sync gunzip on the request path.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const gunzip = promisify(zlib.gunzip);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const TILES_ROOT = path.resolve(__dirname, '../../public/data/snapshots/tiles');
export const TILE_DEG = 0.25;
export const LRU_MAX = 64;

/** Integer tile indices: x = floor(lon/0.25), y = floor(lat/0.25). */
export function tileXY(lon, lat, step = TILE_DEG) {
  return [Math.floor(lon / step), Math.floor(lat / step)];
}

export function tileKey(lon, lat, step = TILE_DEG) {
  const [x, y] = tileXY(lon, lat, step);
  return `${x}_${y}`;
}

export function tileBounds(key, step = TILE_DEG) {
  const m = /^(-?\d+)_(-?\d+)$/.exec(String(key || ''));
  if (!m) return null;
  const x = Number(m[1]), y = Number(m[2]);
  return [x * step, y * step, (x + 1) * step, (y + 1) * step];
}

/** Keys covering a lon/lat point plus a radius (km) — typically 1–4 tiles. */
export function tilesForPoint(lon, lat, radiusKm = 12, step = TILE_DEG) {
  const dy = radiusKm / 111.32;
  const dx = radiusKm / (111.32 * Math.max(0.1, Math.cos(lat * Math.PI / 180)));
  const x0 = Math.floor((lon - dx) / step);
  const x1 = Math.floor((lon + dx) / step);
  const y0 = Math.floor((lat - dy) / step);
  const y1 = Math.floor((lat + dy) / step);
  const keys = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) keys.push(`${x}_${y}`);
  }
  return keys;
}

const lru = new Map(); // key → { value, t }
let indexCache = null;
const inflight = new Map();

function lruGet(key) {
  if (!lru.has(key)) return undefined;
  const row = lru.get(key);
  lru.delete(key);
  lru.set(key, row);
  return row.value;
}

function lruSet(key, value) {
  if (lru.has(key)) lru.delete(key);
  lru.set(key, { value, t: Date.now() });
  while (lru.size > LRU_MAX) lru.delete(lru.keys().next().value);
}

export async function loadTileIndex({ force = false } = {}) {
  if (!force && indexCache) return indexCache;
  try {
    let text;
    try {
      text = await fs.readFile(path.join(TILES_ROOT, 'index.json'), 'utf8');
    } catch (e) {
      if (!(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR'))) throw e;
      text = await fetchIndexBuffer();
      if (!text) {
        indexCache = null;
        return null;
      }
    }
    indexCache = JSON.parse(text);
    return indexCache;
  } catch {
    indexCache = null;
    return null;
  }
}

export function tilePath(layer, key) {
  return path.join(TILES_ROOT, layer, `${key}.json.gz`);
}

/** Static CDN/base URL for tiles when not bundled into the function (Vercel). */
function tilesPublicBase() {
  if (process.env.TILES_PUBLIC_BASE) return process.env.TILES_PUBLIC_BASE.replace(/\/$/, '');
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return '';
}

function fetchHeaders() {
  const h = { accept: 'application/octet-stream, application/json, */*' };
  // Preview/prod Deployment Protection: server-side fetch needs the automation bypass.
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (bypass) h['x-vercel-protection-bypass'] = bypass;
  return h;
}

async function fetchTileBuffer(layer, key) {
  const base = tilesPublicBase();
  if (!base) return null;
  const url = `${base}/data/snapshots/tiles/${layer}/${key}.json.gz`;
  const res = await fetch(url, { cache: 'force-cache', headers: fetchHeaders(), redirect: 'manual' });
  if (res.status >= 300 && res.status < 400) return null; // SSO bounce — not a tile
  if (!res.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}

async function fetchIndexBuffer() {
  const base = tilesPublicBase();
  if (!base) return null;
  const res = await fetch(`${base}/data/snapshots/tiles/index.json`, {
    cache: 'force-cache', headers: fetchHeaders(), redirect: 'manual',
  });
  if (res.status >= 300 && res.status < 400) return null;
  if (!res.ok) return null;
  return await res.text();
}

/** Async gunzip + JSON parse one tile. FS first, then static /data fetch (no fat includeFiles). */
export async function loadTile(layer, key) {
  const cacheKey = `${layer}:${key}`;
  const hit = lruGet(cacheKey);
  if (hit !== undefined) return hit; // includes cached null (missing tile)
  if (inflight.has(cacheKey)) return inflight.get(cacheKey);

  const job = (async () => {
    const p = tilePath(layer, key);
    try {
      let buf;
      try {
        buf = await fs.readFile(p);
      } catch (e) {
        if (!(e && (e.code === 'ENOENT' || e.code === 'ENOTDIR'))) throw e;
        buf = await fetchTileBuffer(layer, key);
        if (!buf) {
          lruSet(cacheKey, null);
          return null;
        }
      }
      const text = (await gunzip(buf)).toString('utf8');
      const j = JSON.parse(text);
      lruSet(cacheKey, j);
      return j;
    } catch (e) {
      if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR')) {
        lruSet(cacheKey, null);
        return null;
      }
      throw e;
    } finally {
      inflight.delete(cacheKey);
    }
  })();
  inflight.set(cacheKey, job);
  return job;
}

/**
 * Load 1–4 tiles for a point/radius and merge features.
 * Missing tiles are skipped (widen coverage, never fabricate).
 */
export async function loadTilesNear(layer, lon, lat, radiusKm = 12) {
  const t0 = Date.now();
  const keys = tilesForPoint(lon, lat, radiusKm);
  const index = await loadTileIndex();
  const known = index?.layers?.[layer]?.tiles
    ? new Set(index.layers[layer].tiles)
    : null;
  const wanted = known ? keys.filter(k => known.has(k)) : keys;
  const loaded = await Promise.all(wanted.map(k => loadTile(layer, k)));
  const features = [];
  let asOf = index?.asOf || null;
  let source = index?.source || null;
  let sourceUrl = index?.sourceUrl || null;
  for (const tile of loaded) {
    if (!tile?.features?.length) continue;
    asOf = asOf || tile.asOf;
    source = source || tile.source;
    sourceUrl = sourceUrl || tile.sourceUrl;
    features.push(...tile.features);
  }
  return {
    layer,
    keys: wanted,
    loaded: loaded.filter(Boolean).length,
    features,
    asOf,
    source,
    sourceUrl,
    step: features.length ? 'snapshot' : 'missing',
    ms: Date.now() - t0,
  };
}

export function tilesAvailable(layer) {
  return !!(indexCache?.layers?.[layer]?.tileCount > 0
    || indexCache?.layers?.[layer]?.tiles?.length);
}

export async function ensureTilesIndex() {
  const idx = await loadTileIndex();
  return !!(idx?.layers && Object.keys(idx.layers).length);
}

export const _test = {
  reset() {
    lru.clear();
    indexCache = null;
    inflight.clear();
  },
  lruSize: () => lru.size,
  TILES_ROOT,
};
